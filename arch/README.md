# arch/: configurar el servidor

Scripts que dejan listo un Arch Linux recién instalado con `archinstall` como servidor de la biblioteca. Vuelve al [README principal](../README.md) para ver cómo encaja todo.

## Antes de empezar

- Arch instalado con `archinstall` en el SSD del sistema: KDE Plasma, `linux-lts`, un usuario administrador con sudo (por ejemplo `admin`) y, si quieres snapshots, **Snapper**. No toques los discos de juegos en `archinstall`.
- Dos discos (o más) para los juegos. **El paso 2 los borra.**
- La política de `tailscale-acl.hujson` pegada y guardada en https://login.tailscale.com/admin/acls (para el paso 6).

## Configurar el servidor con los scripts

```bash
sudo pacman -S --needed git
git clone https://github.com/pichatron6-cmd/servidor-juegos ~/servidor-juegos   # repo privado: pide usuario y token
cd ~/servidor-juegos/arch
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

| Paso | Qué hace |
|---|---|
| 01-base | Actualiza, instala paquetes, SSH, nombre y hora, desactiva la suspensión, TRIM y SMART. Opcional: paru, Steam y mandos. |
| 02-discos | Crea el pool btrfs RAID1 con la etiqueta `juegos` en `/srv/juegos` (pide escribir BORRAR) y los subvolúmenes `biblioteca`, `bios`, `partidas` y `personal`. Si el pool ya existe, no formatea. |
| 03-usuarios | Grupo `jugadores`, una cuenta por persona, carpetas de consolas y permisos (lo común para el grupo, lo personal solo para su dueño, y escritura para RomM). |
| 04-samba | Comparte `biblioteca`, `bios` (solo lectura), `partidas` y `personal`; contraseñas de red; cortafuegos (solo casa y Tailscale). |
| 05-docker | Docker con registros limitados. |
| 06-tailscale | Conecta el servidor a Tailscale con la etiqueta `tag:servidor`. Antes pega `tailscale-acl.hujson` en la consola de Tailscale. Si la etiqueta falla, explica por qué y conecta sin ella. |
| 07-servidor-app | Copia el código a `/opt/servidor-juegos`, genera `stack/.env` con claves nuevas y arranca RomM, el servicio y Caddy. |
| 08-copias | Scrub mensual, fotos instantáneas diarias con btrbk (14 días) y copia diaria con restic de partidas, BIOS y bases de datos (si `RESTIC_REPO` está relleno). |
| 09-escritorio-mac | Opcional (`ESCRITORIO_MAC=si`). Escritorio de Plasma con aspecto de Mac moderno y widgets del estado del equipo. Ver [Escritorio estilo Mac](#escritorio-estilo-mac). |

## Después de instalar

1. Abre `http://servidor` (o la IP del servidor) y crea la cuenta de administrador de RomM. RomM está en el puerto 80 detrás de Caddy (no en el 8080 de su instalación normal). **Hazlo en cuanto termine el paso 7**: mientras RomM no tiene administrador, cualquiera que llegue a la web (red de casa o Tailscale) puede crear cuentas sin iniciar sesión.
2. Crea una cuenta de RomM por persona. En RomM 5.5 las cuentas son "user" y los permisos van por grupos: mete en el grupo **Editor** a quien vaya a subir juegos. El servicio propio lee esos permisos de RomM, no tiene cuentas propias.
3. Añade las claves de metadatos en `/opt/servidor-juegos/stack/.env` (IGDB, ScreenScraper, SteamGridDB, RetroAchievements) y reinicia: `cd /opt/servidor-juegos/stack && docker compose up -d`.
4. Copia los juegos a `/srv/juegos/biblioteca/roms/<consola>/` (por Samba o en el propio servidor) y pulsa Escanear en RomM.
5. Para crear invitaciones desde la app sin entrar a la consola de Tailscale, crea un cliente OAuth en https://login.tailscale.com/admin/settings/oauth con el ámbito **Auth Keys (write)** y la etiqueta `tag:amigos`, y pon su id y secreto en `TS_OAUTH_CLIENT_ID` y `TS_OAUTH_CLIENT_SECRET`. Sin él, las invitaciones se crean pegando una clave hecha a mano en la consola (de un solo uso, preaprobada, con `tag:amigos`).

Para actualizar RomM o el código, y si RomM no arranca, mira [stack/README.md](../stack/README.md).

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

## Copia fuera de casa

La copia del paso 8 protege de un disco roto o de borrar algo sin querer, pero si está en casa no protege de un robo, un incendio o una subida de tensión que se lleve todo. Con `RESTIC_REPO_FUERA` se hace cada día una segunda copia, cifrada, en otro sitio. Solo se suben partidas, BIOS y bases de datos (unos pocos GB), no los juegos.

Con [Backblaze B2](https://www.backblaze.com/cloud-storage) (unos céntimos al mes para ese tamaño):

1. Crea un bucket privado y una clave de aplicación con acceso solo a ese bucket.
2. Pon `RESTIC_REPO_FUERA=b2:<bucket>:servidor` en `config.env` y ejecuta `sudo ./instalar.sh 8`.
3. Quita el `#` de `B2_ACCOUNT_ID` y `B2_ACCOUNT_KEY` en `/etc/servidor-juegos/restic.env`, rellénalos y vuelve a ejecutar `sudo ./instalar.sh 8`.

Usa la misma contraseña que la copia de casa (`/etc/servidor-juegos/restic.pass`): **guárdala fuera del servidor**. Sin ella no se puede recuperar ninguna de las dos. Para recuperar desde la de fuera: `restic -r "$RESTIC_REPO_FUERA" snapshots` después de `source /etc/servidor-juegos/restic.env`.

## Seguridad (paso 13)

- **SSH solo con clave**: sin contraseñas, sin entrar como root y solo para cuentas con sudo. Solo se aplica cuando el administrador ya tiene su clave en `~/.ssh/authorized_keys`; si no, el paso explica cómo ponerla desde Windows y no cambia nada. Antes de cerrar la sesión, comprueba en otra ventana que entras. SSH sigue abierto solo a la red de casa y a Tailscale (paso 4). El SSH de Tailscale no cambia.
- **Núcleo**: oculta direcciones del núcleo y `dmesg` a usuarios normales, ignora redirecciones ICMP y protege enlaces en carpetas compartidas.
- **Intentos fallidos**: 5 seguidos bloquean la cuenta 10 minutos (`sudo faillock --user <cuenta> --reset` para desbloquearla).
