# arch/: configurar el servidor

Scripts que dejan listo un Arch Linux recién instalado con `archinstall` como servidor de la biblioteca. Vuelve al [README principal](../README.md) para ver cómo encaja todo.

## Antes de empezar

> Con el pendrive de Sidape ([iso/README.md](../iso/README.md)) no hace falta nada de esto: el instalador deja Arch y `config.env` listos, y `sidape-terminar` ejecuta estos pasos.

- Arch instalado con `archinstall` en el SSD del sistema: KDE Plasma, `linux-lts`, un usuario administrador con sudo (por ejemplo `admin`) y, si quieres snapshots, **Snapper**. No toques los discos de juegos en `archinstall`.
- Discos para los juegos: con dos o más, RAID1; con uno, sin RAID; sin ninguno (`DISCOS_JUEGOS` vacío), en el disco del sistema. **El paso 2 los borra.**
- La política de `tailscale-acl.hujson` pegada y guardada en https://login.tailscale.com/admin/acls (para el paso 6).

## Configurar el servidor con los scripts

```bash
sudo pacman -S --needed git
git clone https://github.com/pichatron6-cmd/sidape ~/sidape
cd ~/sidape/arch
cp config.env.ejemplo config.env
nano config.env                                      # personas, discos, red...
ls -l /dev/disk/by-id/ | grep -v part                # para rellenar DISCOS_JUEGOS
sudo ./instalar.sh                                   # todos los pasos
```

Se puede ejecutar un paso suelto (`sudo ./instalar.sh 4`) o un rango (`sudo ./instalar.sh 3 7`). Todos se pueden repetir sin romper nada.

| Archivo | Qué es |
|---|---|
| `instalar.sh` | Ejecuta los pasos de `pasos/` en orden. |
| `lib.sh` | Funciones comunes y lectura de `config.env`. |
| `config.env.ejemplo` | Plantilla de `config.env` (que no se sube al repositorio). |
| `tailscale-acl.hujson` | Política de acceso de Tailscale: `tag:servidor` y `tag:amigos`. |
| `escritorio/` | Lo que instala el paso 9 (`escritorio-mac` y `disposicion.js`). |
| `guias/` | Guías de los pasos opcionales: PC de uso diario, panel y gráficas, copias comprobadas y Syncthing, varios discos y Google Drive. |

| Paso | Qué hace |
|---|---|
| 01-base | Actualiza, instala paquetes, SSH, nombre y hora, desactiva la suspensión, TRIM y SMART. Opcional: paru, Steam y mandos. |
| 02-discos | Crea el pool btrfs (RAID1 con dos discos o más, sin RAID con uno, o un subvolumen del disco del sistema si `DISCOS_JUEGOS` está vacío) con la etiqueta `juegos` en `/srv/juegos` (pide escribir BORRAR) y los subvolúmenes `biblioteca`, `bios`, `partidas` y `personal`. Si el pool ya existe, no formatea. Además, los discos extra de `DISCOS_INTERNOS` y `DISCOS_EXTERNOS`, cada uno por separado en `/srv/discos/<nombre>` y todos juntos en `/srv/biblioteca` (los externos se montan solos al enchufarlos). Ver [la guía](guias/discos-y-google-drive.md). |
| 03-usuarios | Grupo `jugadores`, una cuenta por persona, carpetas de consolas y permisos (lo común para el grupo, lo personal solo para su dueño, y escritura para RomM). |
| 04-samba | Comparte `biblioteca`, `bios` (solo lectura), `partidas` y `personal`; contraseñas de red; cortafuegos (solo casa y Tailscale). |
| 05-docker | Docker con registros limitados. Docker (y Samba, en el paso 4) no arrancan si el pool de juegos no está montado, para no escribir en el SSD del sistema. |
| 06-tailscale | Conecta el servidor a Tailscale con la etiqueta `tag:servidor`. Antes pega `tailscale-acl.hujson` en la consola de Tailscale. Si la etiqueta falla, explica por qué y conecta sin ella. |
| 07-servidor-app | Copia el código a `/opt/sidape`, genera `stack/.env` con claves nuevas y arranca RomM, el servicio y Caddy. |
| 08-copias | Scrub mensual, fotos instantáneas diarias con btrbk (14 días) y copia diaria con restic de partidas, BIOS y bases de datos (si `RESTIC_REPO` está relleno). |
| 09-escritorio-mac | Opcional (`ESCRITORIO_MAC=si`). Escritorio de Plasma con aspecto de Mac moderno y widgets del estado del equipo. Ver [Escritorio estilo Mac](#escritorio-estilo-mac). |
| 10-vigilancia | `estado-servidor`, revisión diaria (RAID, errores de disco, espacio, contenedores) y avisos al móvil con ntfy si algo va mal, si falla la copia o el scrub, o si SMART ve un disco con problemas. Limpieza semanal de la caché de pacman. Ver [Vigilancia y avisos](#vigilancia-y-avisos). |
| 11-actualizaciones | Busca cada 6 horas actualizaciones del sistema y librerías (pacman), AUR, Flatpak, contenedores, versión nueva de RomM, cambios del repositorio y noticias de Arch. Ventana **Actualizaciones** en el menú y el dock, aviso en la bandeja y `sudo actualizar-servidor` para actualizarlo todo. Ver [Actualizaciones](#actualizaciones). |
| 12-energia | zram, perfil de energía, ahorro en SATA, PCI y audio, discos en reposo, Wake-on-LAN, apagado y encendido programados y SAI. Ver [Bajo consumo](#bajo-consumo-paso-12). |
| 13-seguridad | SSH solo con clave, ajustes del núcleo y bloqueo tras intentos fallidos. Ver [Seguridad](#seguridad-paso-13). |
| 14-pc-diario | Se salta con `PC_DIARIO=no` o sin Plasma. Que el servidor sirva también de PC de casa: Discover, aplicaciones, modo consola con mando y mandos por Bluetooth. Ver [la guía](guias/pc-de-uso-diario.md). |
| 15-panel-graficas | Cockpit (`https://servidor:9090`) para gestionar el servidor desde el navegador o el móvil, y Beszel (`http://servidor:8090`) con gráficas históricas y alertas. Ver [la guía](guias/panel-y-graficas.md). |
| 16-copias-y-sincronizacion | Cada mes comprueba que la copia se puede restaurar, cada domingo pone los contenedores al día, y Syncthing para las partidas guardadas. Ver [la guía](guias/copias-y-sincronizacion.md). |
| 17-google-drive | Opcional (`GDRIVE=si`). Conecta Google Drive con rclone: lo monta como carpeta compartida, sube cada noche los juegos nuevos y puede guardar la copia fuera de casa del paso 8. Ver [la guía](guias/discos-y-google-drive.md). |

**¿Servidor instalado antes del cambio de nombre a Sidape?** Ejecuta una vez `sudo arch/migrar-a-sidape.sh` después de `git pull`: ver [Cambio de nombre a Sidape](../README.md#cambio-de-nombre-a-sidape).

## Después de instalar

1. Abre `http://servidor` (o la IP del servidor) y crea la cuenta de administrador de RomM. RomM está en el puerto 80 detrás de Caddy (no en el 8080 de su instalación normal). **Hazlo en cuanto termine el paso 7**: mientras RomM no tiene administrador, cualquiera que llegue a la web (red de casa o Tailscale) puede crear cuentas sin iniciar sesión.
2. Crea una cuenta de RomM por persona. En RomM 5.5 las cuentas son "user" y los permisos van por grupos: mete en el grupo **Editor** a quien vaya a subir juegos. El servicio propio lee esos permisos de RomM, no tiene cuentas propias.
3. Añade las claves de metadatos en `/opt/sidape/stack/.env` (IGDB, ScreenScraper, SteamGridDB, RetroAchievements) y reinicia: `cd /opt/sidape/stack && docker compose up -d`.
4. Copia los juegos a `/srv/juegos/biblioteca/roms/<consola>/` (por Samba o en el propio servidor; con discos extra, a `\\servidor\biblioteca` o al de cada disco) y pulsa Escanear en RomM.
5. Para crear invitaciones desde la app sin entrar a la consola de Tailscale, crea un cliente OAuth en https://login.tailscale.com/admin/settings/oauth con el ámbito **Auth Keys (write)** y la etiqueta `tag:amigos`, y pon su id y secreto en `TS_OAUTH_CLIENT_ID` y `TS_OAUTH_CLIENT_SECRET`. Sin él, las invitaciones se crean pegando una clave hecha a mano en la consola (de un solo uso, preaprobada, con `tag:amigos`).

Para actualizar RomM o el código, y si RomM no arranca, mira [stack/README.md](../stack/README.md).

## Vigilancia y avisos

El paso 10 deja el servidor vigilándose solo:

- **`sudo estado-servidor`**: resumen del pool y el RAID1, errores de disco, espacio, salud SMART y temperatura de cada disco, contenedores, temporizadores de copias y actualizaciones pendientes. Termina con "Todo en orden" o la lista de problemas.
- **Revisión diaria a las 9:00**: lo mismo, sin imprimir nada; si encuentra algo (falta un disco del RAID, errores de lectura, un disco o el SSD por encima del 85 %, un contenedor caído o con mala salud, la última copia fallida), avisa.
- **Avisos inmediatos** si falla la copia diaria o el scrub mensual, y cuando `smartd` ve un disco con problemas o demasiado caliente. `smartd` hace además una prueba corta cada domingo y una larga el día 1 de cada mes.

Para recibir los avisos en el móvil:

1. Instala la app **ntfy** (Android o iOS, gratuita).
2. Suscríbete a un tema con un nombre largo y difícil de adivinar, por ejemplo `sidape-7f3k9q2x`: quien sepa el nombre puede leer los avisos.
3. Ponlo en `AVISOS_NTFY_TEMA` en `config.env` y ejecuta `sudo ./instalar.sh 10`. Llega un aviso de prueba.

Sin tema, los avisos se quedan en el registro: `journalctl -t sidape`.

## Recuperar algo de una copia

Las copias de restic (paso 8) guardan partidas, BIOS, las bases de datos de RomM y del servicio y `stack/.env`.

```bash
sudo -i
source /etc/sidape/restic.env
restic snapshots                                         # copias disponibles
restic restore latest --target /tmp/recuperado --include /srv/juegos/partidas/ana
```

Lo recuperado queda en `/tmp/recuperado` con su ruta completa; cópialo a su sitio. Para una foto instantánea reciente (menos de 14 días) no hace falta restic: están en `/srv/juegos/.snapshots`.

## Actualizaciones

El paso 11 busca actualizaciones cada 6 horas, con prioridad baja y unos segundos de red, y deja el informe en `/var/lib/sidape/actualizaciones.txt`:

| Qué mira | Cómo |
|---|---|
| Noticias de Arch publicadas desde la última actualización | https://archlinux.org/feeds/news/. Algunas piden pasos a mano antes de actualizar: salen las primeras, marcadas con `!`. |
| Sistema y librerías | `checkupdates` (no toca la base de datos de pacman). Avisa si hace falta reiniciar (núcleo, systemd, glibc, gráficos). |
| AUR | `paru -Qua`, si paru está instalado. |
| Aplicaciones Flatpak | `flatpak remote-ls --updates`, si hay alguna instalada. |
| Contenedores | Si RomM, MariaDB o Caddy tienen una imagen nueva con la misma etiqueta. Además, si hay una versión de RomM más nueva que la fijada en `ROMM_VERSION`. |
| Este repositorio | Cambios nuevos en GitHub sobre la copia desde la que ejecutaste `instalar.sh`. |

Dónde se ve:

- **Ventana Actualizaciones** (menú de aplicaciones y dock del paso 9): enseña el informe y, para quien tiene sudo, ofrece **Actualizar ahora** o **Buscar otra vez**.
- **Aviso en la bandeja de Plasma** cuando aparece algo nuevo; pulsando **Ver** se abre la ventana.
- **Terminal**: `actualizaciones --ver` (último informe) o `sudo actualizaciones` (buscar ahora).
- **Móvil**: si está el paso 10 con ntfy, solo cuando hay noticias de Arch que leer antes de actualizar.

`sudo actualizar-servidor` lo actualiza todo en orden, preguntando en cada parte: enseña antes las noticias, después `pacman -Syu`, AUR, Flatpak, el código del repositorio (`git pull` y paso 7) y los contenedores (`docker compose pull` y `up -d`). Al acabar avisa si hay que reiniciar. RomM no cambia de versión solo: para pasar a una nueva, pruébala en la VM y cambia `ROMM_VERSION` en `stack/.env`.

## Escritorio estilo Mac

El paso 9 deja KDE Plasma con aspecto de Mac moderno y muestra el estado del equipo sin programas pesados.

- **Tema**: [MacTahoe](https://github.com/vinceliuice/MacTahoe-kde) (libre, sin recursos de Apple) para Plasma, colores, Kvantum, decoraciones de ventana, [iconos y cursores](https://github.com/vinceliuice/MacTahoe-icon-theme). Se descarga en un commit fijo (variables `TEMA_KDE_COMMIT` y `TEMA_ICONOS_COMMIT` del script) y se instala en `/usr/share` para todas las cuentas.
- **Barra superior**: menú de aplicaciones, menú global de la ventana activa, uso y temperatura de la CPU, bandeja y reloj. **Dock** abajo, flotante y centrado, que se aparta cuando una ventana lo tapa. Botones de ventana a la izquierda, transparencias con el desenfoque de KWin y fuente Inter.
- **Widgets en el escritorio** (arriba a la derecha): uso de CPU, memoria y gráfica; temperatura y frecuencia de CPU y gráfica; ventiladores y consumo. Usan `ksystemstats`, el servicio de sensores que Plasma ya trae, con `lm_sensors` para leer la placa. Se refrescan cada 2 segundos. Para verlo todo en detalle, abre **Monitor del sistema** desde el dock.
- **Consumo bajo**: no añade ningún servicio nuevo, desactiva el indexador de archivos Baloo (recorrería los discos de juegos) y acorta las animaciones.

Se aplica a cada cuenta la primera vez que entra en Plasma después del paso 9. Mientras se aplica (hasta un par de minutos en un equipo lento), la barra, el dock y los widgets desaparecen y vuelven una o dos veces: es Plasma recargándose. Para repetirlo o cambiar de color, con tu usuario (sin sudo):

```sh
escritorio-mac --forzar     # vuelve a poner paneles y widgets
escritorio-mac --claro      # o --oscuro
```

Lo que se ve depende del hardware:

- **Consumo**: sale el de la gráfica (AMD y NVIDIA) y el de la placa o CPU solo si su chip de sensores lo publica. Muchas placas no dan el consumo total del equipo; para eso hace falta un enchufe medidor.
- **Ventiladores**: se ven si `sensors` los muestra. Si no aparecen, ejecuta `sudo sensors-detect` y reinicia. El paso no toca el control de ventiladores; si quieres curvas propias, `sudo pwmconfig` y luego `sudo systemctl enable --now fancontrol`.
- **En una máquina virtual** no hay temperaturas, ventiladores ni consumo: los widgets solo muestran uso y frecuencia. Activa la aceleración 3D de la máquina virtual o las transparencias irán lentas.

Si algo falla al aplicarse, el registro está en `~/.local/state/escritorio-mac/registro.txt`.

## Bajo consumo (paso 12)

`sudo ./instalar.sh 12` aplica lo que se ajusta en la sección "Bajo consumo" de `config.env`:

| Qué | Cómo | Ajuste |
|---|---|---|
| Intercambio en memoria comprimida | zram con zstd (hasta la mitad de la RAM, máximo 8 GB) y los valores de `sysctl` recomendados para zram. Más rápido que usar el disco y sin desgastar el SSD. | Siempre |
| Perfil de energía | `power-profiles-daemon`, el mismo que enseña Plasma en la bandeja (se puede cambiar ahí). | `PERFIL_ENERGIA` |
| SATA, PCI y audio sin uso | El enlace SATA pasa a bajo consumo sin actividad, los dispositivos PCI sin uso se duermen y la tarjeta de sonido se apaga a los 10 s. No toca el USB, así que teclados y mandos no se cortan. | `AHORRO_PCI` |
| Discos de juegos en reposo | `hdparm` para los discos mecánicos tras N minutos sin uso. Los SSD no se tocan. Al pedir un juego tardan unos segundos en arrancar. | `DISCOS_REPOSO_MIN` |
| Wake-on-LAN | Activado en la conexión por cable de NetworkManager. El paso dice la MAC; enciéndelo con `wakeonlan <MAC>` desde otro equipo de casa o con una app de Wake-on-LAN del móvil en la wifi de casa. Actívalo también en la BIOS. Desde fuera de casa no llega: hace falta otro equipo encendido en casa. | `WAKE_ON_LAN` |
| Apagado programado | A la hora indicada se apaga, salvo que alguien tenga archivos abiertos por Samba, haya una sesión SSH, una copia o pacman en marcha, o más de 200 KB/s de tráfico (descargas de la app). Si está ocupado, lo reintenta cada hora hasta tres veces. | `APAGADO_HORA` |
| Encendido automático | Antes de apagarse programa el reloj de la placa (`rtcwake`) para encenderse a la hora indicada. Si no se enciende, activa "RTC wake" o "Power on by RTC" en la BIOS. | `ENCENDIDO_HORA` |
| SAI | NUT con el controlador `usbhid-ups` (sirve para la mayoría de SAI por USB). Avisa cuando se va o vuelve la luz y apaga el servidor ordenadamente cuando el SAI dice que queda poca batería. Comprueba el estado con `upsc sai@localhost`. | `SAI` |

Para ver el consumo real del equipo hace falta un enchufe medidor; los widgets del paso 9 solo enseñan el de la gráfica y, en algunas placas, el de la CPU.

## Copia fuera de casa

La copia del paso 8 protege de un disco roto o de borrar algo sin querer, pero si está en casa no protege de un robo, un incendio o una subida de tensión que se lleve todo. Con `RESTIC_REPO_FUERA` se hace cada día una segunda copia, cifrada, en otro sitio. Solo se suben partidas, BIOS y bases de datos (unos pocos GB), no los juegos.

Con Google Drive (paso 17), basta con `RESTIC_REPO_FUERA=rclone:gdrive:sidape/copias` después de conectar la cuenta: ver [Varios discos y Google Drive](guias/discos-y-google-drive.md).

Con [Backblaze B2](https://www.backblaze.com/cloud-storage) (unos céntimos al mes para ese tamaño):

1. Crea un bucket privado y una clave de aplicación con acceso solo a ese bucket.
2. Pon `RESTIC_REPO_FUERA=b2:<bucket>:servidor` en `config.env` y ejecuta `sudo ./instalar.sh 8`.
3. Quita el `#` de `B2_ACCOUNT_ID` y `B2_ACCOUNT_KEY` en `/etc/sidape/restic.env`, rellénalos y vuelve a ejecutar `sudo ./instalar.sh 8`.

Usa la misma contraseña que la copia de casa (`/etc/sidape/restic.pass`): **guárdala fuera del servidor**. Sin ella no se puede recuperar ninguna de las dos. Para recuperar desde la de fuera: `restic -r "$RESTIC_REPO_FUERA" snapshots` después de `source /etc/sidape/restic.env`.

## Seguridad (paso 13)

- **SSH solo con clave**: sin contraseñas, sin entrar como root y solo para cuentas con sudo. Solo se aplica cuando el administrador ya tiene su clave en `~/.ssh/authorized_keys`; si no, el paso explica cómo ponerla desde Windows y no cambia nada. Antes de cerrar la sesión, comprueba en otra ventana que entras. SSH sigue abierto solo a la red de casa y a Tailscale (paso 4). El SSH de Tailscale no cambia.
- **Núcleo**: oculta direcciones del núcleo y `dmesg` a usuarios normales, ignora redirecciones ICMP y protege enlaces en carpetas compartidas.
- **Intentos fallidos**: 5 seguidos bloquean la cuenta 10 minutos (`sudo faillock --user <cuenta> --reset` para desbloquearla).
