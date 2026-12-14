# Sidape: instalar el servidor desde un pendrive

Sidape es este proyecto empaquetado como sistema operativo: Arch Linux con la marca Sidape, el repositorio dentro y un instalador con menús. Se graba en un pendrive, se arranca en el PC y en unos minutos queda instalado. Al primer inicio, **Terminar la instalación de Sidape** ejecuta los pasos de [arch/](../arch/README.md): discos de juegos, cuentas, Samba, Docker, Tailscale, RomM, copias y lo demás.

| Archivo | Qué es |
|---|---|
| `construir.sh` | Construye la ISO con archiso (perfil `releng` de Arch, con la marca y el instalador). |
| `perfil/` | Lo que se añade al ISO en vivo: paquetes extra y el instalador `sidape-instalar`. |
| `sistema/` | Lo que el instalador copia al sistema instalado: `sidape-terminar` (primer inicio) y la marca Sidape (`os-release` y pantalla de entrada). |

## Lo que hace falta

- Un pendrive de **4 GB o más**. Se borra entero.
- Un PC con **arranque UEFI** (casi todos los de 2012 en adelante) y **Secure Boot desactivado**.
- Un disco para el sistema (mejor SSD, 120 GB bastan) y, si quieres, discos para los juegos:
  - 2 o más: RAID1, cada juego en dos discos.
  - 1: sin RAID.
  - Ninguno: los juegos van en el disco del sistema.
- **Internet** durante la instalación (cable, o Wi-Fi desde el propio instalador).

## 1. Conseguir la ISO

**Desde GitHub** (lo normal): en la pestaña **Actions** → **ISO de Sidape** → **Run workflow**. Tarda unos 15 minutos y deja la ISO en **Releases** → **Sidape (pruebas)**: descarga `sidape-<fecha>-x86_64.iso`. Para una versión "oficial", sube una etiqueta `sidape-v1.0` y publica el borrador que aparece en Releases.

**Construirla en un PC con Arch**:

```bash
sudo pacman -S --needed archiso git
sudo iso/construir.sh          # deja la ISO en iso/salida/
```

Para comprobar que la descarga no está dañada, compara el `.sha256` que la acompaña:

```powershell
Get-FileHash .\sidape-*.iso -Algorithm SHA256    # Windows (PowerShell)
```
```bash
sha256sum -c sidape-*.iso.sha256                 # Linux
```

## 2. Crear el pendrive

### Desde Windows

**Con Rufus** (lo más sencillo, https://rufus.ie):

1. Abre Rufus y elige el pendrive en **Dispositivo**.
2. **Elegir** → la ISO de Sidape.
3. **Esquema de partición: GPT**. **Sistema destino: UEFI (no CSM)**.
4. Pulsa **Empezar**. Si pregunta el modo, elige **Escribir en modo Imagen DD** (en modo ISO a veces no arranca).
5. Acepta que se borra el pendrive y espera a que ponga **Preparado**.

**Con Ventoy** (para llevar varias ISO en el mismo pendrive, https://www.ventoy.net):

1. Ejecuta `Ventoy2Disk.exe`, elige el pendrive y pulsa **Install**. Solo hace falta una vez.
2. Copia la ISO de Sidape al pendrive, como cualquier archivo.
3. Al arrancar sale el menú de Ventoy: elige la ISO de Sidape y luego **Boot in normal mode**.

**Con balenaEtcher** (https://etcher.balena.io): **Flash from file** → la ISO → **Select target** → el pendrive → **Flash!**

### Desde Linux

**Con `dd`**. Mira bien cuál es el pendrive: `dd` borra sin preguntar.

```bash
lsblk -o NAME,SIZE,MODEL,TRAN          # el pendrive sale con TRAN=usb, por ejemplo sdb
sudo dd if=sidape-*.iso of=/dev/sdX bs=4M status=progress oflag=sync    # sdX = el pendrive, sin número
```

**Con Ventoy**: descarga Ventoy para Linux y ejecuta `sudo ./Ventoy2Disk.sh -i /dev/sdX`. Después copia la ISO al pendrive.

**Con GNOME Discos**: elige el pendrive → menú ⋮ → **Restaurar imagen de disco** → la ISO.

### Desde macOS

Usa balenaEtcher, o `dd` con el disco que diga `diskutil list` (`sudo dd if=sidape.iso of=/dev/rdiskN bs=4m`).

## 3. Arrancar el PC desde el pendrive

1. Conecta el pendrive y enciende el PC pulsando la tecla del **menú de arranque**:

   | Marca | Tecla |
   |---|---|
   | ASUS | F8 (placas) o Esc (portátiles) |
   | Gigabyte, MSI, ASRock | F12 o F11 |
   | Acer, Dell, Lenovo | F12 |
   | HP | F9 (o Esc y luego F9) |

2. Elige el pendrive con la palabra **UEFI** delante.
3. Si no aparece o da un error de firma, entra en la BIOS (Supr o F2 al encender):
   - Desactiva **Secure Boot**.
   - Activa el arranque **UEFI** (o desactiva **CSM/Legacy**).
4. En el menú del pendrive, elige **Sidape - instalar**.

## 4. Instalar

El instalador se abre solo y pregunta, por orden:

1. **Red**: con cable no pregunta nada. Para Wi-Fi, elige la red y escribe su contraseña.
2. **Disco del sistema**: se borra entero.
3. **Discos de juegos**: se marcan con la barra espaciadora. No se tocan hasta el primer inicio, y allí se vuelve a pedir que escribas BORRAR.
4. **Nombre del equipo**, **usuario administrador** y **contraseña**, **personas de casa**, **zona horaria** y **red de casa** (se detecta sola).
5. **Con escritorio** (KDE Plasma con aspecto de Mac, Steam, mandos; el PC sirve también para jugar) o **solo servidor** (gasta menos y se maneja desde otro equipo).
6. Resumen. Para seguir hay que escribir **BORRAR**.

Tarda de 5 a 20 minutos, según la conexión. Al terminar, el equipo se reinicia: **quita el pendrive** cuando se apague la pantalla.

Si algo falla, el registro está en `/tmp/sidape-instalacion.log`. Para volver a empezar, escribe `sidape-instalar`. En otra consola (Alt+F2) hay una terminal de root para mirar.

## 5. Primer inicio: terminar la instalación

Entra con tu usuario de administrador.

- **Con escritorio**: se abre sola la ventana **Terminar la instalación de Sidape**. También está en el menú.
- **Solo servidor**: escribe `sidape-terminar`. También funciona por SSH desde otro PC: `ssh admin@sidape`.

Esto ejecuta `arch/instalar.sh` con el `config.env` que dejó el instalador, en `~/sidape/arch/config.env`. Antes de empezar puedes revisarlo con `nano ~/sidape/arch/config.env`: por ejemplo, para rellenar los avisos al móvil (`AVISOS_NTFY_TEMA`) o la copia fuera de casa (`RESTIC_REPO_FUERA`).

Durante los pasos se te pedirá:

- Escribir BORRAR para preparar los discos de juegos.
- Una contraseña para cada persona.
- Entrar en Tailscale con tu cuenta (sale un enlace).

Después sigue con [Después de instalar](../arch/README.md#después-de-instalar): crear el administrador de RomM, las claves de metadatos y la primera invitación para la app.

## Probarlo en una máquina virtual

**Automático en Hyper-V**: `vm\probar-sidape.ps1` crea la VM `sidape-prueba` (60 GB de sistema y dos discos de 30 GB), baja la ISO de "Sidape (pruebas)", la arranca, instala Sidape sin preguntas, arranca el sistema instalado y comprueba la marca, el arranque, la red y `config.env`. No toca la VM `sidape`.

```powershell
powershell -ExecutionPolicy Bypass -File vm\probar-sidape.ps1             # solo servidor
powershell -ExecutionPolicy Bypass -File vm\probar-sidape.ps1 -Escritorio si -Rehacer
```

Para las pruebas, el instalador tiene un modo sin preguntas: `sidape-instalar --respuestas archivo`. El archivo define `DISCO`, `JUEGOS`, `NOMBRE`, `ADMIN`, `CLAVE`, `PERSONAS`, `ZONA`, `RED` y `ESCRITORIO`, y opcionalmente `CLAVE_SSH` y `REINICIAR=no`. Hay un ejemplo en `probar-sidape.ps1`.

**A mano**: En Hyper-V usa una VM de **generación 2** con **Arranque seguro desactivado** (Configuración → Seguridad), 4 GB de RAM o más y la ISO en la unidad de DVD. En VirtualBox, activa **EFI** en Sistema → Placa base. Añade discos virtuales extra si quieres probar el RAID de juegos.

## Qué tiene de Arch y qué de Sidape

Por dentro es Arch Linux normal: `pacman`, el wiki de Arch y los paquetes de AUR sirven igual. Sidape añade:

- El nombre del sistema: `/usr/lib/os-release` con `NAME="Sidape"`, que un gancho de pacman mantiene tras cada actualización. `ID=arch` no se cambia, para que los programas lo sigan reconociendo como Arch.
- La entrada de arranque **Sidape** y otra **Sidape (modo de rescate)**.
- Este repositorio en `~/sidape` y los pasos de `arch/` ya configurados.

`~/sidape` es un clon de git con `origin` en GitHub. Como el repositorio es privado, para recibir los cambios con `actualizar-servidor` (paso 11) o `git pull` hace falta guardar una vez un token de solo lectura: `git -C ~/sidape config credential.helper store` y, la primera vez que pida usuario y contraseña, el token como contraseña.
