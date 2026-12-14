# Valores y funciones que comparten los scripts de la VM.
$NombreVM = 'sidape'
$Carpeta  = 'D:\VMs\sidape'
$ClaveSSH = "$env:USERPROFILE\.ssh\sidape-vm"
# Antes del cambio de nombre a Sidape todo se llamaba servidor-juegos: si ya existe, se sigue usando.
if (-not (Test-Path $Carpeta) -and (Test-Path 'D:\VMs\servidor-juegos')) { $Carpeta = 'D:\VMs\servidor-juegos' }
if (-not (Test-Path $ClaveSSH) -and (Test-Path "$env:USERPROFILE\.ssh\servidor-juegos-vm")) { $ClaveSSH = "$env:USERPROFILE\.ssh\servidor-juegos-vm" }
try {
    if (-not (Get-VM -Name $NombreVM -ErrorAction SilentlyContinue) -and (Get-VM -Name 'servidor-juegos' -ErrorAction SilentlyContinue)) { $NombreVM = 'servidor-juegos' }
} catch {}
$OpcSSH   = @('-i', $ClaveSSH, '-o', 'StrictHostKeyChecking=no', '-o', 'UserKnownHostsFile=NUL',
              '-o', 'LogLevel=ERROR', '-o', 'ConnectTimeout=5')

function Write-Paso($texto) { Write-Host "`n==> $texto" -ForegroundColor Cyan }

# IPv4 de la VM: la da Hyper-V (servicios de integración) o, si no, la tabla ARP por la MAC.
function Get-IPVM {
    $nic = Get-VMNetworkAdapter -VMName $NombreVM
    $ip = $nic.IPAddresses | Where-Object { $_ -match '^\d+\.\d+\.\d+\.\d+$' } | Select-Object -First 1
    if ($ip) { return $ip }
    $mac = ($nic.MacAddress -split '(..)' | Where-Object { $_ }) -join '-'
    (Get-NetNeighbor -AddressFamily IPv4 -ErrorAction SilentlyContinue |
        Where-Object { $_.LinkLayerAddress -eq $mac -and $_.State -ne 'Unreachable' } |
        Select-Object -First 1).IPAddress
}

function Esperar-SSH([int]$Maximo = 300) {
    $fin = (Get-Date).AddSeconds($Maximo)
    while ((Get-Date) -lt $fin) {
        $ip = Get-IPVM
        if ($ip) {
            $tcp = New-Object Net.Sockets.TcpClient
            try { if ($tcp.ConnectAsync($ip, 22).Wait(2000)) { return $ip } } catch {} finally { $tcp.Dispose() }
        }
        Start-Sleep -Seconds 5
    }
    throw "La VM no responde por SSH tras $Maximo s"
}
