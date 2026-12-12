# Crea la VM de pruebas del servidor de juegos en Hyper-V e instala Arch en ella.
#   powershell -ExecutionPolicy Bypass -File vm\crear-vm.ps1
# Al terminar deja la VM encendida con Arch limpio y un punto de control "arch-limpio".
# Necesita Hyper-V activo y el usuario en el grupo "Administradores de Hyper-V".
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\comun.ps1"

$Iso    = "$Carpeta\iso\archlinux-x86_64.iso"
$Seed   = "$Carpeta\iso\cidata.iso"
$Claves = "$Carpeta\credenciales.txt"

if (Get-VM -Name $NombreVM -ErrorAction SilentlyContinue) {
    throw "Ya existe la VM '$NombreVM'. Para rehacerla: Remove-VM $NombreVM -Force y borra $Carpeta\discos"
}
if (-not (Test-Path $Iso)) { throw "Falta el ISO de Arch en $Iso" }

# --- ISO de cloud-init (etiqueta cidata) con la clave SSH para el ISO en vivo ---
Write-Paso "Creando el ISO de cloud-init"
if (-not ('IsoEscritor' -as [type])) {
    Add-Type -TypeDefinition @'
using System; using System.IO; using System.Runtime.InteropServices.ComTypes;
public static class IsoEscritor {
  public static void Guardar(object flujo, string ruta) {
    var s = (IStream)flujo; var buf = new byte[65536];
    var leido = System.Runtime.InteropServices.Marshal.AllocHGlobal(4);
    try { using (var f = File.Create(ruta)) {
      while (true) { s.Read(buf, buf.Length, leido);
        int n = System.Runtime.InteropServices.Marshal.ReadInt32(leido);
        if (n <= 0) break; f.Write(buf, 0, n); } } }
    finally { System.Runtime.InteropServices.Marshal.FreeHGlobal(leido); }
  }
}
'@
}
if (-not (Test-Path "$ClaveSSH.pub")) {
    ssh-keygen -t ed25519 -N '""' -C vm-servidor-juegos -f $ClaveSSH | Out-Null
}
$cidata = "$Carpeta\cidata"
New-Item -ItemType Directory -Force $cidata | Out-Null
$pubSeed = (Get-Content "$ClaveSSH.pub" -Raw).Trim()
$utf8 = New-Object Text.UTF8Encoding $false   # cloud-init no quiere BOM ni CRLF
[IO.File]::WriteAllText("$cidata\meta-data", ((Get-Content -Raw "$PSScriptRoot\cidata\meta-data") -replace "`r", ''), $utf8)
[IO.File]::WriteAllText("$cidata\user-data",
    ((Get-Content -Raw "$PSScriptRoot\cidata\user-data") -replace "`r", '' -replace '@CLAVE_SSH@', $pubSeed), $utf8)
$fsi = New-Object -ComObject IMAPI2FS.MsftFileSystemImage
$fsi.FileSystemsToCreate = 3   # ISO9660 + Joliet
$fsi.VolumeName = 'cidata'
$fsi.Root.AddTree($cidata, $false)
[IsoEscritor]::Guardar($fsi.CreateResultImage().ImageStream, $Seed)

# --- VM ---
Write-Paso "Creando la VM $NombreVM"
New-Item -ItemType Directory -Force "$Carpeta\discos" | Out-Null
New-VHD -Path "$Carpeta\discos\sistema.vhdx" -SizeBytes 60GB -Dynamic | Out-Null
New-VHD -Path "$Carpeta\discos\juegos1.vhdx" -SizeBytes 30GB -Dynamic | Out-Null
New-VHD -Path "$Carpeta\discos\juegos2.vhdx" -SizeBytes 30GB -Dynamic | Out-Null

New-VM -Name $NombreVM -Generation 2 -MemoryStartupBytes 6GB -Path $Carpeta `
       -VHDPath "$Carpeta\discos\sistema.vhdx" -SwitchName 'Default Switch' | Out-Null
Set-VM -Name $NombreVM -ProcessorCount 4 -StaticMemory -AutomaticCheckpointsEnabled $false `
       -AutomaticStopAction ShutDown -CheckpointType Standard
Set-VMFirmware -VMName $NombreVM -EnableSecureBoot Off
Add-VMHardDiskDrive -VMName $NombreVM -Path "$Carpeta\discos\juegos1.vhdx"
Add-VMHardDiskDrive -VMName $NombreVM -Path "$Carpeta\discos\juegos2.vhdx"
$dvd = Add-VMDvdDrive -VMName $NombreVM -Path $Iso -Passthru
Add-VMDvdDrive -VMName $NombreVM -Path $Seed
Set-VMFirmware -VMName $NombreVM -FirstBootDevice $dvd
# "Guest Service Interface" por su Id: el nombre cambia con el idioma de Windows
Get-VMIntegrationService -VMName $NombreVM | Where-Object Id -like '*\6C09BB55-D683-4DA0-8931-C9BF705F6480' |
    Enable-VMIntegrationService

# --- Instalar Arch desde el ISO en vivo ---
Write-Paso "Arrancando el ISO de Arch"
Start-VM -Name $NombreVM
$ip = Esperar-SSH -Maximo 600
Write-Host "ISO en vivo en $ip"

$clave = -join ((48..57) + (97..122) | Get-Random -Count 12 | ForEach-Object { [char]$_ })
"Usuario: admin`nContraseña: $clave`n(la misma sirve para las personas y Samba en la VM)" |
    Set-Content -Encoding utf8 $Claves
$pub = (Get-Content "$ClaveSSH.pub" -Raw).Trim()

Write-Paso "Instalando Arch (tarda unos minutos)"
& scp @OpcSSH "$PSScriptRoot\instalar-arch.sh" "root@${ip}:/root/instalar-arch.sh"
& ssh @OpcSSH "root@$ip" "tr -d '\r' < /root/instalar-arch.sh > /root/i.sh && bash /root/i.sh '$clave' '$pub'"
if ($LASTEXITCODE -ne 0) { throw "La instalación de Arch falló (código $LASTEXITCODE)" }

# --- Primer arranque del sistema instalado ---
Write-Paso "Quitando los ISOs y arrancando el Arch instalado"
Stop-VM -Name $NombreVM -Force
Get-VMDvdDrive -VMName $NombreVM | Remove-VMDvdDrive
Set-VMFirmware -VMName $NombreVM -FirstBootDevice (Get-VMHardDiskDrive -VMName $NombreVM | Where-Object Path -like '*sistema.vhdx')
Start-VM -Name $NombreVM
$ip = Esperar-SSH -Maximo 300
& ssh @OpcSSH "admin@$ip" 'uname -r && lsblk -o NAME,SIZE,FSTYPE,MOUNTPOINTS && ls -l /dev/disk/by-id/ | grep -v part'
if ($LASTEXITCODE -ne 0) { throw "No se puede entrar por SSH como admin" }

Write-Paso "Punto de control 'arch-limpio'"
Checkpoint-VM -Name $NombreVM -SnapshotName 'arch-limpio'

Write-Host "`nVM lista en $ip. Credenciales en $Claves" -ForegroundColor Green
