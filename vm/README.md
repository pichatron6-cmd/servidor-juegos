# vm/: probar el servidor en una máquina virtual

Todo lo de esta carpeta se ejecuta desde **Windows con Hyper-V** y sirve para probar los scripts de [arch/](../arch/README.md) y la app sin tocar el servidor real.

| Archivo | Qué es |
|---|---|
| `crear-vm.ps1` | Crea la VM, la arranca con el ISO de Arch e instala el sistema. |
| `comun.ps1` | Variables y funciones comunes (nombre de la VM, carpeta `D:\VMs\servidor-juegos`...). |
| `instalar-arch.sh` | Instala Arch en el disco de sistema de la VM (lo lanza `crear-vm.ps1` dentro del ISO en vivo). |
| `cidata/` | Datos de cloud-init para entrar por SSH al ISO en vivo. |
| `config.env.vm` | `config.env` para la VM (se copia a `arch/config.env` dentro de ella). |
| `probar-srps3.ps1` | Prueba la ISO de SRPS3 en otra VM (`srps3-prueba`): la arranca, instala sin preguntas y comprueba el sistema instalado. Ver [iso/README.md](../iso/README.md#probarlo-en-una-máquina-virtual). |
| `pruebas/` | Pruebas de punta a punta del servidor instalado y de la app. |

## Crear la VM

`crear-vm.ps1` crea una máquina virtual con Arch para probar los pasos sin tocar el servidor real: disco de sistema de 60 GB y dos de 30 GB para el RAID1.

```powershell
# Necesita Hyper-V y el usuario en "Administradores de Hyper-V".
# Deja el ISO de Arch en D:\VMs\servidor-juegos\iso\archlinux-x86_64.iso
powershell -ExecutionPolicy Bypass -File vm\crear-vm.ps1
```

Al terminar, la VM tiene Arch limpio, el usuario `admin` (contraseña en `D:\VMs\servidor-juegos\credenciales.txt`), la clave SSH `~/.ssh/servidor-juegos-vm` y un punto de control `arch-limpio` para volver a empezar. Dentro de la VM se usa `vm/config.env.vm` como `arch/config.env`, después de poner las rutas `by-id` de los discos de 30 GB en `DISCOS_JUEGOS`. El paso 6 (Tailscale) mete la VM en la tailnet como `servidor-vm` (el nombre de `SERVIDOR_NOMBRE` en `vm/config.env.vm`, así que no choca con el servidor real); bórrala en Machines de la consola de Tailscale cuando acabes. Si se copian los `.sh` desde Windows, hay que pasarlos a finales de línea LF.

## Pruebas de punta a punta

`vm/pruebas/` comprueba el servidor ya instalado en la VM (pasos 1 a 7) y la conexión de la app. Los `.py` y `.sh` corren dentro de la VM con `en-vm.ps1`, que les pasa la contraseña de `credenciales.txt`; cada línea sale `OK` o `FALLO`.

```powershell
powershell -ExecutionPolicy Bypass -File vm\pruebas\en-vm.ps1 juego-prueba.sh    # archivo de prueba en la consola NES
powershell -ExecutionPolicy Bypass -File vm\pruebas\en-vm.ps1 cuentas-romm.py    # crea admin y ana; lector, editor y admin
powershell -ExecutionPolicy Bypass -File vm\pruebas\en-vm.ps1 subida.py          # subida por trozos como la app
powershell -ExecutionPolicy Bypass -File vm\pruebas\en-vm.ps1 invitacion.py tskey-auth-...   # código BIBLIO1 (tag:amigos)
powershell -ExecutionPolicy Bypass -File vm\pruebas\app-amigo.ps1 -Conector <biblioteca-conector.exe> -Codigo BIBLIO1...  # o -Directo http://<IP de la VM>
powershell -ExecutionPolicy Bypass -File vm\pruebas\captura.ps1 -Salida C:\ruta\pantalla.png   # pantalla de la VM
```

| Script | Qué comprueba |
|---|---|
| `cuentas-romm.py` | Crea `admin` y `ana` (con la contraseña de la VM) si no existen. El servicio da a ana el nivel lector en el grupo Viewer y editor en el grupo Editor (con `roms.write`), y a admin el de admin; rechaza sin sesión y con contraseña mala. Deja a ana como editora. |
| `subida.py` | Como ana: subida de 12 MiB en trozos de 10 MiB, el archivo llega entero, RomM lo registra solo (un editor no puede lanzar escaneos), el servicio apunta quién lo subió y sale en Novedades. |
| `invitacion.py` | Crea una invitación como admin con una clave hecha a mano en la consola de Tailscale (un solo uso, preaprobada, efímera, `tag:amigos`). |
| `app-amigo.ps1` | Desde Windows, con el conector de la app: entra en Tailscale con la invitación (o directo), protección del conector (clave local y CORS), token OAuth2 de RomM y su renovación, descarga de un juego, reanudación con `Range` y cierre del conector con la app. Explica arriba cómo sacar el conector del instalador que compila GitHub. |
| `captura.ps1` | Guarda en PNG la pantalla de la VM (útil con el escritorio del paso 9). |
