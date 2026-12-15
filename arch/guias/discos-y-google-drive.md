# Varios discos de juegos y Google Drive (pasos 2 y 17)

## Varios discos, cada uno por separado

Además del pool `juegos` (RAID1 en `/srv/juegos`), el servidor puede tener más discos internos y externos. Cada uno es independiente: no se juntan en RAID, así que si uno se rompe o se desconecta solo faltan sus juegos, y un externo se puede llevar a otro PC.

| | Dónde | Qué ve |
|---|---|---|
| Cada disco | `/srv/discos/<nombre>`, con sus juegos en `roms/<consola>/` | Carpeta compartida `\\servidor\disco-<nombre>` |
| Todos juntos | `/srv/biblioteca` (mergerfs) | RomM, la app y la carpeta compartida `\\servidor\biblioteca` |

Si `psx` está en dos discos, en la biblioteca se ve una sola carpeta `psx` con los juegos de los dos.

### Añadir discos

1. Mira los nombres de los discos: `ls -l /dev/disk/by-id/ | grep -v part`
2. En `arch/config.env`, ponles nombre (minúsculas, sin espacios):

   ```bash
   DISCOS_INTERNOS="grande=/dev/disk/by-id/ata-WDC_WD80... nvme2=/dev/disk/by-id/nvme-Samsung..."
   DISCOS_EXTERNOS="usb1=/dev/disk/by-id/usb-Seagate_Expansion..."
   ```

3. Ejecuta `sudo ./instalar.sh 2 5` y después `sudo ./instalar.sh 7` (Samba, Docker y RomM pasan a usar `/srv/biblioteca`).

Para cada disco nuevo, si ya tiene datos (ntfs, exfat, ext4 o btrfs) pregunta si usarlo **como está** (U, no borra nada) o **BORRARLO**. Los internos que se borran se formatean en btrfs; los externos, con `FORMATO_EXTERNOS` (exfat por defecto, para poder leerlos también en Windows y Mac). Si un disco con datos ya tenía juegos, muévelos a `roms/<consola>/` dentro del disco para que RomM los encuentre.

### Internos y externos

- **Internos**: los juegos nuevos (subidos con la app, con RomM o copiados a `\\servidor\biblioteca`) van al disco interno o al pool con más espacio libre. Si un interno no se monta, el aviso diario lo dice.
- **Externos**: se montan solos al enchufarlos y sus juegos aparecen en la biblioteca. No reciben juegos nuevos a través de la biblioteca, para no dejar nada a medias al quitarlos; para llenarlos, copia a `\\servidor\disco-<nombre>`. Antes de desconectar uno: `sudo sidape-discos quitar <nombre>`.

Si escaneas en RomM con un externo desconectado, RomM marca sus juegos como que faltan; vuelven al enchufarlo y escanear otra vez.

`sidape-discos` muestra cada disco, si está montado y cuánto espacio usa. `estado-servidor` también los enseña.

## Google Drive (Google One)

Con `GDRIVE=si` en `config.env`, `sudo ./instalar.sh 17` conecta tu cuenta con [rclone](https://rclone.org/drive/). Lo hace una vez: el asistente explica qué responder, y para iniciar sesión te pide ejecutar una orden `rclone authorize "drive" ...` en un PC con navegador (en Windows, con el `rclone.exe` de https://rclone.org/downloads/). La cuenta queda en `/etc/sidape/rclone.conf`, solo para root.

Con esa cuenta se puede usar Drive de tres formas; elige las que quieras:

| Para qué | Ajuste | Cómo |
|---|---|---|
| Copia fuera de casa de partidas, BIOS y bases de datos | `RESTIC_REPO_FUERA=rclone:gdrive:sidape/copias` y `sudo ./instalar.sh 8` | Cifrada con la misma contraseña que la de casa. Son pocos GB. |
| Copia de los juegos | `GDRIVE_COPIA_JUEGOS=si` | Cada noche a las 5:00 sube a `sidape/juegos` los juegos que aún no están, de todos los discos conectados. Nunca borra nada en Drive. Google deja subir unos 750 GB al día: con una biblioteca grande, la primera copia tarda varios días y sigue sola cada noche. |
| Ver tu Drive como una carpeta | `GDRIVE_MONTAR=si` (por defecto) | Drive aparece en `/srv/nube/google-drive` y en `\\servidor\google-drive` (repite el paso 4 la primera vez). Lo que se abre se guarda en una caché de `GDRIVE_CACHE_GB` en el SSD. |

Los juegos de Drive no entran en la biblioteca de RomM: leerlos desde Internet sería lento y gastaría el límite diario de Google. Si hace falta recuperar uno, cópialo de `\\servidor\google-drive\sidape\juegos` a la biblioteca.

`GDRIVE_LIMITE` limita la velocidad de subida (por ejemplo `"08:00,5M 01:00,off"`: 5 MB/s de día y sin límite de noche) para no llenar la conexión de casa.

### Si deja de funcionar

- `journalctl -u rclone-gdrive` y `journalctl -u copia-juegos-drive` muestran los errores.
- Si Google pide volver a iniciar sesión (token caducado o contraseña cambiada): `sudo rclone config reconnect gdrive: --config /etc/sidape/rclone.conf` y la misma orden `rclone authorize` en el PC.
- rclone usa por defecto un acceso compartido a la API de Google que a veces va más lento. Si pasa a menudo, crea tu propio "client id" siguiendo https://rclone.org/drive/#making-your-own-client-id y ponlo editando la cuenta con `sudo rclone config --config /etc/sidape/rclone.conf`.
