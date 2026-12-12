# Ejecuta dentro de la VM un script de prueba de esta carpeta (.py o .sh).
# Le pasa como primer argumento la contraseña de la VM y después los que se den aquí.
#   powershell -ExecutionPolicy Bypass -File vm\pruebas\en-vm.ps1 cuentas-romm.py
#   powershell -ExecutionPolicy Bypass -File vm\pruebas\en-vm.ps1 invitacion.py tskey-auth-...
param(
    [Parameter(Mandatory)][string]$Script,
    [Parameter(ValueFromRemainingArguments)][string[]]$Argumentos
)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\..\comun.ps1"

$clave = ((Get-Content "$Carpeta\credenciales.txt" -Encoding utf8)[1] -split ':\s*', 2)[1].Trim()
$ip = Get-IPVM
if (-not $ip) { throw "La VM no tiene IP: enciéndela antes (Start-VM $NombreVM)" }

$local = Join-Path $PSScriptRoot $Script
if (-not (Test-Path $local)) { throw "No existe $local" }
$nombre = Split-Path $Script -Leaf
$interprete = if ($nombre -like '*.py') { 'python3' } else { 'bash' }
$extra = ($Argumentos | ForEach-Object { "'$_'" }) -join ' '

$dir = '/tmp/pruebas-vm'
& ssh @OpcSSH "admin@$ip" "rm -rf $dir && mkdir -p $dir"
& scp @OpcSSH $local "$PSScriptRoot\romm.py" "admin@${ip}:$dir/"
# Sin CR: la copia de Windows puede tenerlos y bash/python fallarían
& ssh @OpcSSH "admin@$ip" "cd $dir && sed -i 's/\r`$//' * && $interprete $nombre '$clave' $extra; r=`$?; rm -rf $dir; exit `$r"
exit $LASTEXITCODE
