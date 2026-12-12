#!/usr/bin/env bash
# Paso 16: que las copias se puedan restaurar, que los contenedores estén al
# día y compartir partidas guardadas con Syncthing.
#  - probar-copia: cada mes restaura una parte de la copia y comprueba que sirve
#  - contenedores-al-dia: cada domingo baja las imágenes nuevas de las mismas
#    etiquetas (RomM sigue en su versión fijada) y comprueba que todo arranca
#  - Syncthing: sincroniza las carpetas de partidas de cada persona con sus PCs
# Ajustes opcionales en config.env: COMPROBAR_COPIAS, CONTENEDORES_AL_DIA, SYNCTHING.
# Ver arch/guias/copias-y-sincronizacion.md
source "$(dirname "$0")/../lib.sh"
requiere_root
cargar_config

# Avisa con el programa del paso 10 si está; si no, al registro
cat > /usr/local/bin/aviso-o-registro <<'SCRIPT'
#!/usr/bin/env bash
if command -v aviso-servidor >/dev/null; then exec aviso-servidor "$@"; fi
logger -t servidor-juegos "$1 - ${2:-}"
SCRIPT
chmod 755 /usr/local/bin/aviso-o-registro

paso "Comprobación mensual de las copias"
if [[ "${COMPROBAR_COPIAS:-si}" == "si" ]]; then
  cat > /usr/local/bin/probar-copia <<SCRIPT
#!/usr/bin/env bash
# Comprueba que la copia de restic se puede restaurar: revisa una parte de los
# datos, restaura la base de datos de RomM y la del servicio en una carpeta
# temporal, mira que no estén vacías y que la copia tenga partidas. Uso: sudo probar-copia
set -uo pipefail
[[ -f /etc/servidor-juegos/restic.env ]] || { echo "No hay copias configuradas (RESTIC_REPO en el paso 8)."; exit 0; }
source /etc/servidor-juegos/restic.env
fallos=()
dir=\$(mktemp -d /var/tmp/prueba-copia.XXXXXX)
trap 'rm -rf "\$dir"' EXIT

echo "== Copias disponibles"
restic snapshots --latest 3 || fallos+=("no se puede leer el repositorio")
ultima=\$(restic snapshots --latest 1 --json 2>/dev/null | grep -oP '"time":"\K[^"]+' | head -1)
if [[ -n "\$ultima" ]]; then
  horas=\$(( (\$(date +%s) - \$(date -d "\$ultima" +%s)) / 3600 ))
  (( horas > 48 )) && fallos+=("la última copia es de hace \$horas horas")
else
  fallos+=("no hay ninguna copia")
fi

echo "== Integridad (estructura y un 5 % de los datos)"
restic check --read-data-subset=5% || fallos+=("restic check ha encontrado errores")

echo "== Restaurar las bases de datos en \$dir"
if restic restore latest --target "\$dir" --include "${DATOS_DIR}/romm.sql" --include "${DATOS_DIR}/servicio"; then
  sql="\$dir${DATOS_DIR}/romm.sql"
  if [[ -s "\$sql" ]] && grep -q 'CREATE TABLE' "\$sql"; then
    echo "Base de datos de RomM: \$(du -h "\$sql" | cut -f1), \$(grep -c 'CREATE TABLE' "\$sql") tablas"
  else
    fallos+=("la copia de la base de datos de RomM está vacía o rota")
  fi
  db=\$(find "\$dir${DATOS_DIR}/servicio" -name '*.db' -size +0 2>/dev/null | head -1)
  if [[ -n "\$db" ]] && [[ "\$(head -c 15 "\$db")" == "SQLite format 3" ]]; then
    echo "Base de datos del servicio: correcta"
  else
    fallos+=("falta la base de datos del servicio en la copia")
  fi
else
  fallos+=("no se ha podido restaurar")
fi

# Las partidas no se restauran (pueden ocupar mucho): se cuenta lo que hay en la copia
n=\$(restic ls latest "${JUEGOS_DIR}/partidas" 2>/dev/null | wc -l)
echo "Partidas en la copia: \$n archivos y carpetas"
(( n > 1 )) || fallos+=("la copia no tiene partidas")

# Copia de fuera de casa, si existe (paso 8 con RESTIC_REPO_FUERA)
if [[ -n "\${RESTIC_REPO_FUERA:-}" ]]; then
  echo "== Copia de fuera de casa"
  restic -r "\$RESTIC_REPO_FUERA" snapshots --latest 1 && restic -r "\$RESTIC_REPO_FUERA" check --read-data-subset=1% ||
    fallos+=("la copia de fuera de casa no se puede leer o tiene errores")
fi

if (( \${#fallos[@]} )); then
  printf '\nFALLO:\n'; printf -- '- %s\n' "\${fallos[@]}"
  aviso-o-registro "La copia NO se puede restaurar bien" "\$(printf -- '- %s\n' "\${fallos[@]}")" 5
  exit 1
fi
echo; echo "La copia se puede restaurar."
aviso-o-registro "Copia comprobada" "Se ha restaurado una parte de la copia y está bien." 2
SCRIPT
  chmod 750 /usr/local/bin/probar-copia
  cat > /etc/systemd/system/probar-copia.service <<'UNIT'
[Unit]
Description=Comprobar que la copia de seguridad se puede restaurar
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
Nice=15
IOSchedulingClass=idle
CacheDirectory=restic
Environment=RESTIC_CACHE_DIR=/var/cache/restic
ExecStart=/usr/local/bin/probar-copia
UNIT
  cat > /etc/systemd/system/probar-copia.timer <<'UNIT'
[Unit]
Description=Comprobar la copia de seguridad cada mes

[Timer]
OnCalendar=*-*-08 05:30
Persistent=true

[Install]
WantedBy=timers.target
UNIT
  systemctl daemon-reload
  systemctl enable --now probar-copia.timer
  echo "Cada día 8 del mes a las 5:30 (o al encender, si estaba apagado). A mano: sudo probar-copia"
else
  systemctl disable --now probar-copia.timer 2>/dev/null || true
fi

paso "Contenedores al día"
if [[ "${CONTENEDORES_AL_DIA:-si}" == "si" ]]; then
  cat > /usr/local/bin/contenedores-al-dia <<SCRIPT
#!/usr/bin/env bash
# Baja las imágenes nuevas de las mismas etiquetas (rommapp/romm:5.5.2 no cambia
# de versión; mariadb:11 y caddy:2 reciben arreglos) y comprueba que todo arranca.
set -uo pipefail
cd "${CODIGO_DIR}/stack" || exit 1
antes=\$(docker compose images -q 2>/dev/null | sort | tr '\n' ' ')
docker compose pull --ignore-buildable -q || { aviso-o-registro "No se pudieron bajar las imágenes" "docker compose pull ha fallado" 3; exit 1; }
if [[ -f "${DATOS_DIR}/beszel/beszel.env" ]]; then
  docker compose -f monitor.yml --env-file "${DATOS_DIR}/beszel/beszel.env" pull -q &&
    docker compose -f monitor.yml --env-file "${DATOS_DIR}/beszel/beszel.env" up -d
fi
# Volcado de la base de datos antes de cambiar nada (por si MariaDB se actualiza)
docker compose exec -T romm-db sh -c 'mariadb-dump -u root -p"\$MARIADB_ROOT_PASSWORD" --single-transaction romm' > "${DATOS_DIR}/romm-antes-de-actualizar.sql" 2>/dev/null
chmod 600 "${DATOS_DIR}/romm-antes-de-actualizar.sql"
docker compose up -d --remove-orphans
despues=\$(docker compose images -q 2>/dev/null | sort | tr '\n' ' ')
for _ in \$(seq 1 60); do
  if curl -fsS http://127.0.0.1/api/heartbeat >/dev/null 2>&1 && curl -fsS http://127.0.0.1/extra/salud >/dev/null 2>&1; then
    docker image prune -f >/dev/null
    [[ "\$antes" != "\$despues" ]] && aviso-o-registro "Contenedores actualizados" "\$(docker compose images 2>/dev/null | awk 'NR>1{print \$2":"\$3}' | sort -u | tr '\n' ' ')" 2
    exit 0
  fi
  sleep 10
done
aviso-o-registro "Tras actualizar los contenedores, RomM o el servicio no responden" "Mira: cd ${CODIGO_DIR}/stack && docker compose logs --tail 50. Copia de la base de antes: ${DATOS_DIR}/romm-antes-de-actualizar.sql" 5
exit 1
SCRIPT
  chmod 750 /usr/local/bin/contenedores-al-dia
  cat > /etc/systemd/system/contenedores-al-dia.service <<'UNIT'
[Unit]
Description=Actualizar las imágenes de los contenedores (mismas etiquetas)
After=docker.service network-online.target
Requires=docker.service
Wants=network-online.target

[Service]
Type=oneshot
Nice=10
ExecStart=/usr/local/bin/contenedores-al-dia
UNIT
  cat > /etc/systemd/system/contenedores-al-dia.timer <<'UNIT'
[Unit]
Description=Actualizar los contenedores cada domingo

[Timer]
OnCalendar=Sun 05:30
Persistent=true
RandomizedDelaySec=20min

[Install]
WantedBy=timers.target
UNIT
  systemctl daemon-reload
  systemctl enable --now contenedores-al-dia.timer
  echo "Cada domingo a las 5:30. A mano: sudo contenedores-al-dia"
else
  systemctl disable --now contenedores-al-dia.timer 2>/dev/null || true
fi

paso "Syncthing (partidas guardadas)"
if [[ "${SYNCTHING:-si}" == "si" ]]; then
  instalar syncthing
  CASA=$(getent passwd "$ADMIN_USUARIO" | cut -d: -f6)
  CONF_ST="$CASA/.local/state/syncthing"
  # Escribe con permisos de grupo, para que las partidas sigan siendo de "jugadores"
  mkdir -p /etc/systemd/system/syncthing@.service.d
  cat > /etc/systemd/system/syncthing@.service.d/servidor-juegos.conf <<'UNIT'
[Service]
UMask=0002
# Interfaz web accesible desde casa y Tailscale (con contraseña)
Environment=STGUIADDRESS=0.0.0.0:8384
UNIT
  if [[ ! -f "$CONF_ST/config.xml" && ! -f "$CASA/.config/syncthing/config.xml" ]]; then
    clave=$(openssl rand -base64 18)
    sudo -u "$ADMIN_USUARIO" syncthing generate --home="$CONF_ST" --gui-user="$ADMIN_USUARIO" --gui-password="$clave" >/dev/null
    install -d -m 755 /etc/servidor-juegos
    echo "$clave" > /etc/servidor-juegos/syncthing.pass; chmod 600 /etc/servidor-juegos/syncthing.pass
    rojo "Contraseña de Syncthing para $ADMIN_USUARIO: $clave (guardada en /etc/servidor-juegos/syncthing.pass)"
  fi
  systemctl daemon-reload
  systemctl enable --now "syncthing@$ADMIN_USUARIO.service"
  if command -v ufw >/dev/null; then
    ufw allow from "$RED_LOCAL" to any port 8384 proto tcp comment 'Syncthing web casa' >/dev/null
    ufw allow from "$RED_LOCAL" to any port 22000 comment 'Syncthing casa' >/dev/null
    ufw allow from "$RED_LOCAL" to any port 21027 proto udp comment 'Syncthing descubrimiento casa' >/dev/null
  fi
  echo "Syncthing: http://$SERVIDOR_NOMBRE:8384 (usuario $ADMIN_USUARIO). Comparte desde ahí las carpetas de $JUEGOS_DIR/partidas/<persona>."
  amarillo "No compartas $JUEGOS_DIR/partidas/app: es de la app La Estantería."
else
  systemctl disable --now "syncthing@$ADMIN_USUARIO.service" 2>/dev/null || true
fi

verde "Paso 16 terminado."
