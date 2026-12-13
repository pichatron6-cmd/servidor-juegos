#!/usr/bin/env bash
# Paso 8: mantenimiento y copias de seguridad.
#  - scrub mensual del pool (detecta y repara errores con la otra copia)
#  - fotos instantáneas diarias con btrbk (14 días)
#  - copia diaria con restic de partidas, BIOS y datos de RomM y del servicio
source "$(dirname "$0")/../lib.sh"
requiere_root
cargar_config

paso "Scrub mensual"
UNIDAD="btrfs-scrub@$(systemd-escape -p "$JUEGOS_DIR").timer"
systemctl enable --now "$UNIDAD"

paso "Fotos instantáneas diarias (btrbk)"
instalar btrbk
cat > /etc/btrbk/btrbk.conf <<CONF
# Generado por servidor-juegos/arch/pasos/08-copias.sh
timestamp_format        long
snapshot_preserve_min   2d
snapshot_preserve       14d

volume ${JUEGOS_DIR}
  snapshot_dir .snapshots
  subvolume biblioteca
  subvolume bios
  subvolume partidas
  subvolume personal
CONF
btrbk -n run >/dev/null && echo "Configuración de btrbk correcta"
# Las fotos a las 4:15, justo antes de la copia de las 4:30: así los discos de
# juegos se despiertan una sola vez de madrugada (btrbk trae las 0:00)
mkdir -p /etc/systemd/system/btrbk.timer.d
cat > /etc/systemd/system/btrbk.timer.d/hora.conf <<'UNIT'
[Timer]
OnCalendar=
OnCalendar=*-*-* 04:15
RandomizedDelaySec=0
UNIT
systemctl daemon-reload
systemctl enable --now btrbk.timer
systemctl restart btrbk.timer

paso "Copia diaria con restic"
install -m 700 -d /etc/servidor-juegos
cat > /usr/local/bin/copia-servidor-juegos <<SCRIPT
#!/usr/bin/env bash
# Copia de lo que no se puede volver a descargar: partidas, BIOS y bases de datos.
set -euo pipefail
umask 077   # el volcado de la base lleva los hashes de las contraseñas
source /etc/servidor-juegos/restic.env
cd "${CODIGO_DIR}/stack"
# Volcado de la base de datos de RomM
docker compose exec -T romm-db sh -c 'mariadb-dump -u root -p"\$MARIADB_ROOT_PASSWORD" --single-transaction romm' > "${DATOS_DIR}/romm.sql"
# Copia consistente de la base SQLite del servicio
docker compose exec -T servicio node -e "const {DatabaseSync}=require('node:sqlite');new DatabaseSync('/datos/servicio.db').exec(\"VACUUM INTO '/datos/copia.db'\")" 2>/dev/null || true
restic backup --tag diaria "${JUEGOS_DIR}/partidas" "${JUEGOS_DIR}/bios" "${DATOS_DIR}" "${CODIGO_DIR}/stack/.env"
restic forget --prune --keep-daily 14 --keep-weekly 8 --keep-monthly 12
rm -f "${DATOS_DIR}/servicio/copia.db"
# Segunda copia fuera de casa (RESTIC_REPO_FUERA): copia las fotos nuevas
if [[ -n "\${RESTIC_REPO_FUERA:-}" ]]; then
  restic -r "\$RESTIC_REPO_FUERA" copy --from-repo "\$RESTIC_REPOSITORY" --from-password-file "\$RESTIC_PASSWORD_FILE"
  restic -r "\$RESTIC_REPO_FUERA" forget --prune --keep-daily 7 --keep-weekly 8 --keep-monthly 12
fi
SCRIPT
chmod 750 /usr/local/bin/copia-servidor-juegos

cat > /etc/systemd/system/copia-servidor-juegos.service <<'UNIT'
[Unit]
Description=Copia de partidas, BIOS y datos de la biblioteca
After=docker.service network-online.target
Wants=network-online.target

[Service]
Type=oneshot
# systemd no define $HOME y restic lo necesita para su caché
CacheDirectory=restic
Environment=RESTIC_CACHE_DIR=/var/cache/restic
ExecStart=/usr/local/bin/copia-servidor-juegos
UNIT
cat > /etc/systemd/system/copia-servidor-juegos.timer <<'UNIT'
[Unit]
Description=Copia diaria de la biblioteca

[Timer]
OnCalendar=*-*-* 04:30
Persistent=true
RandomizedDelaySec=15m

[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload

if [[ -n "${RESTIC_REPO:-}" ]]; then
  if [[ ! -f /etc/servidor-juegos/restic.env ]]; then
    openssl rand -base64 32 > /etc/servidor-juegos/restic.pass
    chmod 600 /etc/servidor-juegos/restic.pass
    cat > /etc/servidor-juegos/restic.env <<CONF
export RESTIC_REPOSITORY='${RESTIC_REPO}'
export RESTIC_PASSWORD_FILE=/etc/servidor-juegos/restic.pass
# Para Backblaze B2 añade también:
# export B2_ACCOUNT_ID=...
# export B2_ACCOUNT_KEY=...
CONF
    chmod 600 /etc/servidor-juegos/restic.env
  fi
  # shellcheck source=/dev/null
  source /etc/servidor-juegos/restic.env
  restic cat config >/dev/null 2>&1 || restic init
  # Copia fuera de casa: mismo contenido, en otro sitio (por ejemplo Backblaze B2)
  sed -i '/^export RESTIC_REPO_FUERA=/d' /etc/servidor-juegos/restic.env
  if [[ -n "${RESTIC_REPO_FUERA:-}" ]]; then
    echo "export RESTIC_REPO_FUERA='${RESTIC_REPO_FUERA}'" >> /etc/servidor-juegos/restic.env
    # shellcheck source=/dev/null
    source /etc/servidor-juegos/restic.env
    if ! restic -r "$RESTIC_REPO_FUERA" cat config >/dev/null 2>&1; then
      paso "Creando el repositorio de fuera de casa ($RESTIC_REPO_FUERA)"
      restic -r "$RESTIC_REPO_FUERA" init --from-repo "$RESTIC_REPOSITORY" \
        --from-password-file "$RESTIC_PASSWORD_FILE" --copy-chunker-params ||
        amarillo "No se pudo crear. Si es B2, revisa B2_ACCOUNT_ID y B2_ACCOUNT_KEY en /etc/servidor-juegos/restic.env y repite el paso 8."
    fi
  fi
  systemctl enable --now copia-servidor-juegos.timer
  rojo "GUARDA la contraseña de las copias fuera del servidor: /etc/servidor-juegos/restic.pass"
  rojo "Sin ella las copias no se pueden recuperar."
else
  amarillo "RESTIC_REPO está vacío: el temporizador de copias queda instalado pero apagado."
  amarillo "Rellénalo en config.env y vuelve a ejecutar este paso."
fi

systemctl list-timers --no-pager | grep -E 'scrub|btrbk|copia' || true
verde "Paso 8 terminado."
