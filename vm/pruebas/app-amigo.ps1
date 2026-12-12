# Prueba la conexión de la app desde este PC como lo haría un amigo, con el conector real de la app:
# entra en Tailscale con el código de invitación (o va directo a la VM), inicia sesión en RomM como la
# app (token OAuth2), descarga un juego, reanuda una descarga con Range y cierra el conector.
#
# El conector va dentro del instalador que compila GitHub (workflow "App de escritorio"):
#   gh run download <id> -n la-estanteria-windows -D C:\tmp\app
#   msiexec /a "C:\tmp\app\msi\<archivo>.msi" /qn TARGETDIR=C:\tmp\app\extraida
#   -> C:\tmp\app\extraida\PFiles\La Estantería\biblioteca-conector.exe
#
#   powershell -ExecutionPolicy Bypass -File vm\pruebas\app-amigo.ps1 -Conector <ruta> -Codigo BIBLIO1....
#   powershell -ExecutionPolicy Bypass -File vm\pruebas\app-amigo.ps1 -Conector <ruta> -Directo http://<IP de la VM>
# Antes, en la VM: cuentas-romm.py y juego-prueba.sh (con en-vm.ps1).
param(
    [Parameter(Mandatory)][string]$Conector,
    [string]$Codigo,
    [string]$Directo,
    [string]$Usuario = 'ana',
    [string]$Clave
)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\..\comun.ps1"
if (-not $Clave) { $Clave = ((Get-Content "$Carpeta\credenciales.txt" -Encoding utf8)[1] -split ':\s*', 2)[1].Trim() }
if (-not $Codigo -and -not $Directo) { throw 'Da -Codigo (invitación) o -Directo (URL de la VM)' }

# Identidad de Tailscale de este "amigo" de prueba, en una carpeta temporal que se borra al final
$estado = Join-Path $env:TEMP "estanteria-prueba-$PID"
$claveLocal = -join ((48..57) + (97..122) | Get-Random -Count 32 | ForEach-Object { [char]$_ })
if ($Codigo) {
    $b64 = $Codigo.Trim().Substring(8).Replace('-', '+').Replace('_', '/')
    $inv = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($b64.PadRight([Math]::Ceiling($b64.Length / 4) * 4, '='))) | ConvertFrom-Json
    $argumentos = "--estado `"$estado`" --servidor $($inv.h):$($inv.p) --clave-ts $($inv.k) --nombre estanteria-$($inv.para)"
} else {
    $argumentos = "--directo $Directo"
}

$fallos = 0
function Comprobar($nombre, $ok, $detalle = '') {
    if ($ok) { Write-Host "OK    $nombre $detalle" } else { Write-Host "FALLO $nombre $detalle"; $script:fallos++ }
    return [bool]$ok
}

$psi = New-Object Diagnostics.ProcessStartInfo $Conector
$psi.Arguments = $argumentos
$psi.UseShellExecute = $false; $psi.RedirectStandardInput = $true; $psi.RedirectStandardOutput = $true; $psi.RedirectStandardError = $true
$psi.EnvironmentVariables['BIBLIO_CLAVE_LOCAL'] = $claveLocal
$t0 = Get-Date
$p = [Diagnostics.Process]::Start($psi)
$registro = $p.StandardError.ReadToEndAsync()
$puerto = $null
while (-not $puerto) {
    $linea = $p.StandardOutput.ReadLine(); if ($null -eq $linea) { break }
    $e = $linea | ConvertFrom-Json
    if ($e.mensaje) { "conector: $($e.mensaje)$(if ($e.ip) { " ($($e.ip))" })" } elseif ($e.evento -eq 'listo') { "conector: listo, hacia $($e.destino)" }
    if ($e.evento -eq 'listo') { $puerto = $e.puerto } elseif ($e.evento -eq 'error') { break }
}
try {
    if (-not (Comprobar 'el conector arranca' ([bool]$puerto) ("({0:N0} s)" -f ((Get-Date) - $t0).TotalSeconds))) { return }
    $base = "http://127.0.0.1:$puerto"

    # Con curl.exe: Invoke-WebRequest de PowerShell 5.1 no deja poner Range
    function Http([string[]]$extra, [string]$ruta, [string]$salida = 'NUL') {
        $r = & curl.exe -s -o $salida -w '%{http_code} %{size_download}' -H "X-Conector-Clave: $claveLocal" @extra "$base$ruta"
        $c, $b = $r -split ' '; @{ codigo = [int]$c; bytes = [long]$b }
    }
    function Json([string[]]$extra, [string]$ruta) {
        & curl.exe -s -H "X-Conector-Clave: $claveLocal" @extra "$base$ruta" | ConvertFrom-Json
    }

    $r = & curl.exe -s -o NUL -w '%{http_code}' "$base/extra/salud"
    $null = Comprobar 'sin la clave local el conector no deja pasar' ($r -eq '401') "($r)"
    $r = & curl.exe -s -o NUL -w '%{http_code}' -H "X-Conector-Clave: $claveLocal" -H 'Origin: https://malo.example' "$base/extra/salud"
    $null = Comprobar 'una web de fuera no puede usarlo (CORS)' ($r -eq '403') "($r)"
    $null = Comprobar 'llega al servicio propio' ((Http @() '/extra/salud').codigo -eq 200)

    # Inicio de sesión como la app
    $yo = Json @('-u', "${Usuario}:$Clave") '/api/users/me'
    $tok = Json @('-d', 'grant_type=password', '--data-urlencode', "username=$Usuario", '--data-urlencode', "password=$Clave",
                  '--data-urlencode', "scope=$($yo.oauth_scopes -join ' ')") '/api/token'
    if (-not (Comprobar "token OAuth2 de RomM para $Usuario" ([bool]$tok.access_token))) { return }
    $bearer = @('-H', "Authorization: Bearer $($tok.access_token)")
    $quien = Json $bearer '/extra/yo'
    $null = Comprobar 'el servicio reconoce el token' ($quien.nombre -eq $Usuario) "(nivel $($quien.nivel))"
    $nuevo = Json @('-d', 'grant_type=refresh_token', '--data-urlencode', "refresh_token=$($tok.refresh_token)") '/api/token'
    $null = Comprobar 'el token se renueva' ([bool]$nuevo.access_token)

    # Descarga del primer juego de la biblioteca y reanudación
    $rom = (Json $bearer '/api/roms?limit=1').items | Select-Object -First 1
    if (-not (Comprobar 'hay algún juego en la biblioteca' ([bool]$rom) '(si no: juego-prueba.sh)')) { return }
    $url = "/api/roms/$($rom.id)/content/$([uri]::EscapeDataString($rom.fs_name))"
    $destino = Join-Path $env:TEMP "estanteria-descarga-$PID"
    $t1 = Get-Date
    $d = Http $bearer $url $destino
    $null = Comprobar "descarga de '$($rom.fs_name)'" ($d.codigo -eq 200 -and $d.bytes -eq $rom.fs_size_bytes) ("({0:N0} bytes en {1:N1} s)" -f $d.bytes, ((Get-Date) - $t1).TotalSeconds)
    Remove-Item $destino -ErrorAction SilentlyContinue
    $mitad = [long]($rom.fs_size_bytes / 2)
    $d = Http ($bearer + @('-H', "Range: bytes=$mitad-")) $url
    $null = Comprobar 'reanudar una descarga cortada (Range)' ($d.codigo -eq 206 -and $d.bytes -eq $rom.fs_size_bytes - $mitad) "($($d.codigo), $($d.bytes) bytes)"
} finally {
    $p.StandardInput.Close()   # como al cerrar la app
    $null = Comprobar 'el conector se cierra con la app' $p.WaitForExit(10000)
    if (-not $p.HasExited) { $p.Kill() }
    Remove-Item -Recurse -Force $estado -ErrorAction SilentlyContinue
    if ($fallos) { "`n$fallos comprobaciones fallidas. Registro del conector:"; $registro.Result -split "`n" | Select-Object -Last 15 }
    exit [int]($fallos -gt 0)
}
