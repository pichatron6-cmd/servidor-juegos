# Prueba la ISO de Sidape en una VM nueva de Hyper-V, sin tocar la VM sidape:
# arranca el pendrive virtual, instala Sidape sin preguntas (sidape-instalar --respuestas),
# arranca el sistema instalado y comprueba que todo está en su sitio.
#   powershell -ExecutionPolicy Bypass -File vm\probar-sidape.ps1 [-Iso ruta.iso] [-Escritorio si|no] [-Rehacer] [-MemoriaGB 2]
# -MemoriaGB: RAM de la VM (6 por defecto; con 2 basta si la otra VM está encendida y no queda más).
# Sin -Iso, baja la última "Sidape (pruebas)" de Releases con gh (gh auth login antes).
# Necesita Hyper-V activo y el usuario en el grupo "Administradores de Hyper-V".
param(
    [string]$Iso,
    [ValidateSet('si', 'no')][string]$Escritorio = 'no',
    [switch]$Rehacer,
    [ValidateRange(2, 64)][int]$MemoriaGB = 6
)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\comun.ps1"
# Otra VM y otra carpeta: la del servidor de pruebas no se toca
$NombreVM = 'sidape-prueba'
$Carpeta  = 'D:\VMs\sidape-prueba'
$Seed     = "$Carpeta\cidata.iso"
New-Item -ItemType Directory -Force $Carpeta | Out-Null

if (Get-VM -Name $NombreVM -ErrorAction SilentlyContinue) {
    if (-not $Rehacer) { throw "Ya existe la VM '$NombreVM'. Usa -Rehacer para borrarla y empezar de cero." }
    Stop-VM -Name $NombreVM -TurnOff -Force -ErrorAction SilentlyContinue
    # Sin puntos de control y con sus discos ya fusionados: si no, New-VM falla luego
    # con "Acceso denegado" en la carpeta Snapshots
    Get-VMSnapshot -VMName $NombreVM | Remove-VMSnapshot -IncludeAllChildSnapshots
    while ((Get-VM -Name $NombreVM).OperationalStatus -contains 'MergingDisks') { Start-Sleep -Seconds 2 }
    Remove-VM -Name $NombreVM -Force
}
# Restos de una VM borrada o de un intento que falló (discos vacíos, carpeta de la VM)
foreach ($resto in "$Carpeta\discos", "$Carpeta\$NombreVM") {
    if (Test-Path $resto) { Remove-Item -Recurse -Force $resto }
}

# --- ISO de Sidape ---
if (-not $Iso) {
    Write-Paso "Bajando la ISO de Sidape (pruebas) de GitHub"
    Remove-Item "$Carpeta\sidape-*.iso*" -ErrorAction SilentlyContinue
    & gh release download sidape-pruebas --repo pichatron6-cmd/servidor-juegos --pattern 'sidape-*' --dir $Carpeta
    if ($LASTEXITCODE -ne 0) { throw "No se pudo bajar la ISO. ¿gh auth login? O pasa -Iso <ruta>" }
    $Iso = (Get-ChildItem "$Carpeta\sidape-*.iso" | Select-Object -First 1).FullName
    $esperado = ((Get-Content "$Iso.sha256" -Raw) -split '\s+')[0]
    $real = (Get-FileHash $Iso -Algorithm SHA256).Hash.ToLower()
    if ($esperado -ne $real) { throw "La ISO bajada está dañada (sha256 no coincide)" }
}
Write-Host "ISO: $Iso"

# --- cloud-init: entrar por SSH al ISO en vivo con la clave de las VMs ---
Write-Paso "ISO de cloud-init"
if (-not (Test-Path "$ClaveSSH.pub")) { ssh-keygen -t ed25519 -N '""' -C vm-sidape -f $ClaveSSH | Out-Null }
$pub = (Get-Content "$ClaveSSH.pub" -Raw).Trim()
$cidata = "$Carpeta\cidata"
New-Item -ItemType Directory -Force $cidata | Out-Null
$utf8 = New-Object Text.UTF8Encoding $false
[IO.File]::WriteAllText("$cidata\meta-data", ((Get-Content -Raw "$PSScriptRoot\cidata\meta-data") -replace "`r", ''), $utf8)
[IO.File]::WriteAllText("$cidata\user-data", ((Get-Content -Raw "$PSScriptRoot\cidata\user-data") -replace "`r", '' -replace '@CLAVE_SSH@', $pub), $utf8)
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
$fsi = New-Object -ComObject IMAPI2FS.MsftFileSystemImage
$fsi.FileSystemsToCreate = 3
$fsi.VolumeName = 'cidata'
$fsi.Root.AddTree($cidata, $false)
[IsoEscritor]::Guardar($fsi.CreateResultImage().ImageStream, $Seed)

# --- VM: sistema de 60 GB y dos discos de juegos de 30 GB, como un PC con RAID1 ---
Write-Paso "Creando la VM $NombreVM"
New-Item -ItemType Directory -Force "$Carpeta\discos" | Out-Null
New-VHD -Path "$Carpeta\discos\sistema.vhdx" -SizeBytes 60GB -Dynamic | Out-Null
New-VHD -Path "$Carpeta\discos\juegos1.vhdx" -SizeBytes 30GB -Dynamic | Out-Null
New-VHD -Path "$Carpeta\discos\juegos2.vhdx" -SizeBytes 30GB -Dynamic | Out-Null
New-VM -Name $NombreVM -Generation 2 -MemoryStartupBytes ($MemoriaGB * 1GB) -Path $Carpeta `
       -VHDPath "$Carpeta\discos\sistema.vhdx" -SwitchName 'Default Switch' | Out-Null
Set-VM -Name $NombreVM -ProcessorCount 4 -StaticMemory -AutomaticCheckpointsEnabled $false -AutomaticStopAction ShutDown
Set-VMFirmware -VMName $NombreVM -EnableSecureBoot Off
Add-VMHardDiskDrive -VMName $NombreVM -Path "$Carpeta\discos\juegos1.vhdx"
Add-VMHardDiskDrive -VMName $NombreVM -Path "$Carpeta\discos\juegos2.vhdx"
$dvd = Add-VMDvdDrive -VMName $NombreVM -Path $Iso -Passthru
Add-VMDvdDrive -VMName $NombreVM -Path $Seed
Set-VMFirmware -VMName $NombreVM -FirstBootDevice $dvd

# --- Arrancar el pendrive virtual ---
Write-Paso "Arrancando la ISO de Sidape"
Start-VM -Name $NombreVM
$ip = Esperar-SSH -Maximo 900
Write-Host "ISO en vivo en $ip"
$marca = & ssh @OpcSSH "root@$ip" 'test -x /usr/local/bin/sidape-instalar && cat /opt/sidape/version && grep -c . /opt/sidape/sidape/arch/instalar.sh'
if ($LASTEXITCODE -ne 0) { throw "El ISO en vivo no tiene el instalador de Sidape" }
Write-Host "ISO en vivo correcto (versión $($marca[0]))"

# Discos: el de 60 GB es el del sistema; los de 30 GB, de juegos
$discos = & ssh @OpcSSH "root@$ip" 'lsblk -dbno NAME,SIZE,TYPE' | ForEach-Object { ,($_.Trim() -split '\s+') } |
    Where-Object { $_[2] -eq 'disk' }
$sistema = $discos | Where-Object { $_[1] -eq '64424509440' } | ForEach-Object { '/dev/' + $_[0] } | Select-Object -First 1
$juegos  = ($discos | Where-Object { $_[1] -eq '32212254720' } | ForEach-Object { '/dev/' + $_[0] }) -join ' '
if (-not $sistema) { throw "No encuentro el disco de 60 GB: $discos" }

$clave = -join ((48..57) + (97..122) | Get-Random -Count 12 | ForEach-Object { [char]$_ })
"Sidape prueba`nUsuario: admin`nContraseña: $clave" | Set-Content -Encoding utf8 "$Carpeta\credenciales.txt"
$respuestas = @"
DISCO=$sistema
JUEGOS="$juegos"
NOMBRE=sidape-prueba
ADMIN=admin
CLAVE='$clave'
PERSONAS="ana luis"
ZONA=Europe/Madrid
RED=172.16.0.0/12
ESCRITORIO=$Escritorio
CLAVE_SSH='$pub'
REINICIAR=no
"@
[IO.File]::WriteAllText("$Carpeta\respuestas.env", ($respuestas -replace "`r", ''), $utf8)

Write-Paso "Instalando Sidape sin preguntas (varios minutos)"
& scp @OpcSSH "$Carpeta\respuestas.env" "root@${ip}:/root/respuestas.env"
& ssh @OpcSSH "root@$ip" 'sidape-instalar --respuestas /root/respuestas.env'
if ($LASTEXITCODE -ne 0) {
    & scp @OpcSSH "root@${ip}:/tmp/sidape-instalacion.log" "$Carpeta\sidape-instalacion.log"
    throw "La instalación falló (código $LASTEXITCODE). Registro: $Carpeta\sidape-instalacion.log"
}

# --- Primer arranque del sistema instalado ---
Write-Paso "Quitando la ISO y arrancando Sidape instalado"
Stop-VM -Name $NombreVM -Force
Get-VMDvdDrive -VMName $NombreVM | Remove-VMDvdDrive
Set-VMFirmware -VMName $NombreVM -FirstBootDevice (Get-VMHardDiskDrive -VMName $NombreVM | Where-Object Path -like '*sistema.vhdx')
Start-VM -Name $NombreVM
$ip = Esperar-SSH -Maximo 300

Write-Paso "Comprobaciones"
$fallos = 0
function Comprobar($nombre, $orden) {
    # ssh escribe avisos en stderr (sudo la primera vez): que no paren el script
    $ErrorActionPreference = 'Continue'
    $salida = & ssh @OpcSSH "admin@$ip" $orden 2>&1
    if ($LASTEXITCODE -eq 0) { Write-Host "OK     $nombre" -ForegroundColor Green }
    else { Write-Host "FALLO  $nombre`n$salida" -ForegroundColor Red; $script:fallos++ }
}
Comprobar 'Se llama Sidape'                      'grep -q "^NAME=.Sidape.$" /etc/os-release && grep -q "^ID=arch" /etc/os-release'
Comprobar 'Nombre del equipo'                   'test "$(cat /etc/hostname)" = sidape-prueba'
Comprobar 'Arranque Sidape (systemd-boot)'       "echo '$clave' | sudo -S -p '' grep -q '^title *Sidape$' /boot/loader/entries/sidape.conf"
Comprobar 'linux-lts en marcha'                 'uname -r | grep -q lts'
Comprobar 'btrfs con subvolumen @'              'findmnt -no FSTYPE,OPTIONS / | grep -q "btrfs.*subvol=/@"'
Comprobar 'Red (NetworkManager)'                'systemctl is-active -q NetworkManager && curl -fsS --max-time 10 -o /dev/null https://archlinux.org'
Comprobar 'Repositorio y config.env'            'test -x ~/sidape/arch/instalar.sh && test -x ~/sidape/arch/pasos/02-discos.sh && test -f ~/sidape/arch/config.env'
Comprobar 'Repositorio git con origin en GitHub' 'git -C ~/sidape remote get-url origin | grep -q github.com/pichatron6-cmd/servidor-juegos'
Comprobar 'config.env con las respuestas'       'grep -q "^SERVIDOR_NOMBRE=sidape-prueba" ~/sidape/arch/config.env && grep -q "^ADMIN_USUARIO=admin" ~/sidape/arch/config.env && grep -q "^DISCOS_JUEGOS=./dev/" ~/sidape/arch/config.env'
Comprobar 'sidape-terminar instalado'            'command -v sidape-terminar'
Comprobar 'Gancho de pacman de la marca'        'test -f /etc/pacman.d/hooks/sidape-marca.hook'
Comprobar 'Administrador en wheel'              'id -nG | grep -qw wheel'
if ($Escritorio -eq 'si') {
    Comprobar 'Escritorio (sddm)'               'systemctl is-enabled -q sddm'
    Comprobar 'Ventana del primer inicio'       'test -f /etc/xdg/autostart/sidape-terminar.desktop'
}

if ($fallos) { Write-Host "`n$fallos comprobaciones han fallado." -ForegroundColor Red; exit 1 }
Checkpoint-VM -Name $NombreVM -SnapshotName 'sidape-recien-instalado'
Write-Host "`nSidape instalado y comprobado en $ip (punto de control 'sidape-recien-instalado')." -ForegroundColor Green
Write-Host "Para seguir con los pasos de arch/: ssh admin@$ip y después sidape-terminar (contraseña en $Carpeta\credenciales.txt)."
