# Guarda en PNG lo que se ve en la pantalla de la VM, sin abrir su consola.
# Usa la miniatura de Hyper-V; 1024x768 es el tamaño mayor que acepta.
#   powershell -ExecutionPolicy Bypass -File vm\pruebas\captura.ps1 -Salida C:\ruta\captura.png
param([Parameter(Mandatory)][string]$Salida, [int]$Ancho = 1024, [int]$Alto = 768)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\..\comun.ps1"
Add-Type -AssemblyName System.Drawing

$ns = 'root\virtualization\v2'
$vm = Get-CimInstance -Namespace $ns -ClassName Msvm_ComputerSystem -Filter "ElementName='$NombreVM'"
$ajustes = Get-CimAssociatedInstance -InputObject $vm -ResultClassName Msvm_VirtualSystemSettingData |
    Where-Object VirtualSystemType -eq 'Microsoft:Hyper-V:System:Realized'
$servicio = Get-CimInstance -Namespace $ns -ClassName Msvm_VirtualSystemManagementService
$r = Invoke-CimMethod -InputObject $servicio -MethodName GetVirtualSystemThumbnailImage -Arguments @{
    TargetSystem = $ajustes; WidthPixels = [uint16]$Ancho; HeightPixels = [uint16]$Alto }
if ($r.ReturnValue -ne 0) { throw "Hyper-V devolvió $($r.ReturnValue) (¿VM apagada o tamaño demasiado grande?)" }

# La imagen llega en RGB565 sin cabecera
$bytes = [byte[]]$r.ImageData
$bmp = New-Object System.Drawing.Bitmap $Ancho, $Alto, ([System.Drawing.Imaging.PixelFormat]::Format16bppRgb565)
$datos = $bmp.LockBits((New-Object System.Drawing.Rectangle 0, 0, $Ancho, $Alto),
    [System.Drawing.Imaging.ImageLockMode]::WriteOnly, $bmp.PixelFormat)
[Runtime.InteropServices.Marshal]::Copy($bytes, 0, $datos.Scan0, [Math]::Min($bytes.Length, $datos.Stride * $Alto))
$bmp.UnlockBits($datos)
$bmp.Save($Salida, [System.Drawing.Imaging.ImageFormat]::Png)
$bmp.Dispose()
"Captura en $Salida"
