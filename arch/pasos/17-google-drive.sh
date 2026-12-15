#!/usr/bin/env bash
# Paso 17: Google Drive (por ejemplo Google One de 5 TB) con rclone.
#  - conecta la cuenta de Google una sola vez (guardada en /etc/sidape/rclone.conf)
#  - GDRIVE_MONTAR=si: monta el Drive en /srv/nube/google-drive y lo comparte por
#    Samba como "google-drive" (lo que se abre se guarda en una caché del SSD)
#  - GDRIVE_COPIA_JUEGOS=si: cada noche sube a Drive los juegos que aún no estén
#    (solo añade: borrar un juego en el servidor no lo borra de Drive)
#  - las copias de restic del paso 8 también pueden ir a Drive:
#    RESTIC_REPO_FUERA=rclone:gdrive:sidape/copias
# Ver arch/guias/discos-y-google-drive.md
source "$(dirname "$0")/../lib.sh"
requiere_root
cargar_config

if [[ "${GDRIVE:-no}" != si ]]; then
  echo "GDRIVE=no en config.env: no se configura Google Drive."
  exit 0
fi
REMOTO=${GDRIVE_REMOTO:-gdrive}
CARPETA=${GDRIVE_CARPETA:-sidape}

instalar rclone fuse3
install -m 700 -d /etc/sidape
export RCLONE_CONFIG=$RCLONE_CONF

paso "Cuenta de Google Drive"
if rclone listremotes 2>/dev/null | grep -qx "$REMOTO:"; then
  echo "La cuenta ya está conectada ($REMOTO:)."
else
  cat <<TEXTO
Antes necesitas tu propio acceso a Google (gratis, 10 minutos): el que trae rclone
lo comparte todo el mundo y Google lo corta a menudo con "rate_limit_exceeded".
Cómo crearlo: arch/guias/discos-y-google-drive.md, apartado "Tu propio acceso a Google".

Ahora se abre el asistente de rclone. Responde así:
  n                     (nuevo remoto)
  name> $REMOTO
  Storage> drive        (Google Drive)
  client_id y client_secret: los de tu acceso a Google
  scope> 1              (acceso completo: hace falta para ver lo que ya tienes en Drive)
  service_account_file: vacío; Edit advanced config? n
  Use web browser to automatically authenticate? n
Te dará una orden rclone authorize "drive" ... para ejecutarla en un PC con
navegador (en Windows: descarga rclone de https://rclone.org/downloads/, abre una
terminal en su carpeta y pega la orden con .\\rclone.exe delante). Inicia sesión
con tu cuenta de Google, copia el texto que sale y pégalo aquí en config_token.
  Configure this as a Shared Drive? n
  Keep this remote? y   y luego q para salir
TEXTO
  confirmar "¿Empezamos?" || fallo "Cancelado. Repite el paso 17 cuando quieras."
  rclone config
  rclone listremotes | grep -qx "$REMOTO:" || fallo "No hay un remoto llamado $REMOTO. Repite el paso 17."
fi
chmod 600 "$RCLONE_CONF"
rclone about "$REMOTO:" || fallo "No se puede entrar en Google Drive. Vuelve a conectar la cuenta: sudo rclone config --config $RCLONE_CONF (opción e, editar $REMOTO)"
rclone mkdir "$REMOTO:$CARPETA"

paso "Google Drive como carpeta en $GDRIVE_DIR"
GID_JUGADORES=$(getent group jugadores | cut -d: -f3)
[[ -n "$GID_JUGADORES" ]] || fallo "Falta el grupo jugadores: ejecuta antes el paso 3"
if [[ "${GDRIVE_MONTAR:-si}" == si ]]; then
  if [[ ! -d "$GDRIVE_DIR" ]]; then
    mkdir -p "$GDRIVE_DIR"
    chattr +i "$GDRIVE_DIR" 2>/dev/null || true   # sin montar, no se escribe en el SSD
  fi
  cat > /etc/systemd/system/rclone-gdrive.service <<UNIT
[Unit]
Description=Google Drive en $GDRIVE_DIR (rclone)
Wants=network-online.target
After=network-online.target

[Service]
Type=notify
Environment=RCLONE_CONFIG=$RCLONE_CONF
CacheDirectory=rclone-gdrive
# Caché en el SSD: lo que se abre o se sube pasa por ella; sube a Drive en segundo plano
ExecStart=/usr/bin/rclone mount $REMOTO: $GDRIVE_DIR \\
  --allow-other --uid 0 --gid $GID_JUGADORES --umask 002 \\
  --vfs-cache-mode full --vfs-cache-max-size ${GDRIVE_CACHE_GB:-20}G --vfs-cache-max-age 72h \\
  --cache-dir /var/cache/rclone-gdrive --dir-cache-time 1h --poll-interval 1m \\
  --drive-skip-gdocs --log-level NOTICE
ExecStop=/usr/bin/fusermount3 -uz $GDRIVE_DIR
Restart=on-failure
RestartSec=30

[Install]
WantedBy=multi-user.target
UNIT
  systemctl daemon-reload
  systemctl enable rclone-gdrive.service
  systemctl restart rclone-gdrive.service
  mountpoint -q "$GDRIVE_DIR" && verde "Google Drive montado en $GDRIVE_DIR" ||
    amarillo "No se montó (journalctl -u rclone-gdrive)."
  grep -q '^\[google-drive\]' /etc/samba/smb.conf 2>/dev/null ||
    amarillo "Repite el paso 4 para compartir Google Drive por Samba (\\\\$SERVIDOR_NOMBRE\\google-drive)."
else
  systemctl disable --now rclone-gdrive.service 2>/dev/null || true
fi

paso "Copia de los juegos en Google Drive"
cat > /usr/local/bin/copia-juegos-drive <<SCRIPT
#!/usr/bin/env bash
# Sube a Google Drive los juegos que aún no están (de todos los discos conectados).
# Google deja subir unos 750 GB al día: si se llega al límite, para y sigue la
# noche siguiente. Nunca borra nada de Drive.
set -uo pipefail
export RCLONE_CONFIG=$RCLONE_CONF
origen="$JUEGOS_DIR/biblioteca/roms"
mountpoint -q "$UNION_DIR" && origen="$UNION_DIR/roms"
rclone copy "\$origen" "$REMOTO:$CARPETA/juegos" \\
  --exclude '.sidape-subidas/**' --drive-stop-on-upload-limit \\
  --transfers 4 --checkers 8 --fast-list ${GDRIVE_LIMITE:+--bwlimit "$GDRIVE_LIMITE"} \\
  --log-level NOTICE --stats 0
r=\$?
# 7 = límite diario de subida de Google: no es un fallo, sigue mañana
if (( r == 7 )); then echo "Límite diario de Google alcanzado: sigue mañana."; exit 0; fi
if (( r != 0 )); then
  if command -v aviso-servidor >/dev/null; then aviso-servidor "Falló la copia de juegos a Google Drive" "journalctl -u copia-juegos-drive"
  else logger -t sidape "Falló la copia de juegos a Google Drive"; fi
fi
exit \$r
SCRIPT
chmod 750 /usr/local/bin/copia-juegos-drive
cat > /etc/systemd/system/copia-juegos-drive.service <<UNIT
[Unit]
Description=Copia de los juegos en Google Drive
After=network-online.target biblioteca-mergerfs.service
Wants=network-online.target

[Service]
Type=oneshot
Nice=10
IOSchedulingClass=idle
ExecStart=/usr/local/bin/copia-juegos-drive
UNIT
cat > /etc/systemd/system/copia-juegos-drive.timer <<'UNIT'
[Unit]
Description=Copia nocturna de los juegos en Google Drive

[Timer]
# Después de las fotos (4:15) y la copia de restic (4:30): los discos ya están despiertos
OnCalendar=*-*-* 05:00
Persistent=true

[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload
if [[ "${GDRIVE_COPIA_JUEGOS:-no}" == si ]]; then
  systemctl enable --now copia-juegos-drive.timer
  echo "Cada noche a las 5:00 se suben los juegos nuevos a $REMOTO:$CARPETA/juegos."
  echo "La primera vez tarda varios días si hay muchos (Google deja subir unos 750 GB al día)."
  echo "Para lanzarla ya: sudo systemctl start --no-block copia-juegos-drive"
else
  systemctl disable --now copia-juegos-drive.timer 2>/dev/null || true
  echo "GDRIVE_COPIA_JUEGOS=no: los juegos no se suben a Drive."
fi

if [[ "${RESTIC_REPO_FUERA:-}" != rclone:* ]]; then
  amarillo "Consejo: para que la copia fuera de casa del paso 8 vaya a Drive, pon en config.env"
  amarillo "  RESTIC_REPO_FUERA=rclone:$REMOTO:$CARPETA/copias   y ejecuta sudo ./instalar.sh 8"
fi
verde "Paso 17 terminado."
