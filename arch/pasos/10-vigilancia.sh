#!/usr/bin/env bash
# Paso 10: vigilancia y avisos al móvil.
#  - estado-servidor: resumen de discos, RAID, espacio, contenedores, copias y actualizaciones
#  - revisión diaria (RAID, errores de disco, espacio, contenedores) que avisa si algo va mal
#  - avisos si falla la copia diaria o el scrub, y si SMART ve un disco con problemas
# Los avisos llegan por ntfy (app gratuita para Android e iOS) si AVISOS_NTFY_TEMA
# está relleno en config.env; si no, solo quedan en el registro (journalctl -t sidape).
source "$(dirname "$0")/../lib.sh"
requiere_root
cargar_config

instalar jq curl smartmontools pacman-contrib

paso "Configuración de avisos"
install -m 700 -d /etc/sidape
cat > /etc/sidape/avisos.env <<CONF
# Generado por sidape/arch/pasos/10-vigilancia.sh desde config.env
AVISOS_NTFY_SERVIDOR='${AVISOS_NTFY_SERVIDOR:-https://ntfy.sh}'
AVISOS_NTFY_TEMA='${AVISOS_NTFY_TEMA:-}'
SERVIDOR_NOMBRE='${SERVIDOR_NOMBRE}'
JUEGOS_DIR='${JUEGOS_DIR}'
CODIGO_DIR='${CODIGO_DIR}'
DISCOS_DIR='${DISCOS_DIR}'
DISCOS_CONF='${DISCOS_CONF}'
UNION_DIR='${UNION_DIR}'
GDRIVE_DIR='${GDRIVE_DIR}'
CONF
chmod 600 /etc/sidape/avisos.env

paso "Programa de avisos (aviso-servidor)"
cat > /usr/local/bin/aviso-servidor <<'SCRIPT'
#!/usr/bin/env bash
# Envía un aviso: aviso-servidor "título" "mensaje" [prioridad 1-5]
# Siempre queda en el registro; si hay tema de ntfy, llega también al móvil.
set -uo pipefail
source /etc/sidape/avisos.env
titulo="$SERVIDOR_NOMBRE: $1"
mensaje="${2:-}"
prioridad="${3:-4}"
logger -t sidape -p user.warning "$titulo - $mensaje"
[[ -n "$AVISOS_NTFY_TEMA" ]] || exit 0
jq -n --arg t "$AVISOS_NTFY_TEMA" --arg ti "$titulo" --arg m "$mensaje" --argjson p "$prioridad" \
  '{topic: $t, title: $ti, message: $m, priority: $p, tags: ["warning"]}' |
  curl -fsS --max-time 20 --retry 6 --retry-delay 10 --retry-all-errors -o /dev/null -d @- "$AVISOS_NTFY_SERVIDOR" ||
  logger -t sidape -p user.err "No se pudo enviar el aviso a $AVISOS_NTFY_SERVIDOR"
SCRIPT
chmod 755 /usr/local/bin/aviso-servidor

# Servicio que avisa cuando falla otro (se engancha con OnFailure=).
# Manda solo el registro de la ejecución que ha fallado, no el de ejecuciones anteriores.
cat > /usr/local/bin/aviso-fallo <<'SCRIPT'
#!/usr/bin/env bash
# aviso-fallo NOMBRE: NOMBRE es la unidad sin instancia (btrfs-scrub, copia-sidape)
patron="$1"
unidad=$(systemctl list-units --failed --all --plain --no-legend "$patron*" | awk 'NR==1{print $1}')
id=""
[[ -n "$unidad" ]] && id=$(systemctl show -p InvocationID --value "$unidad")
if [[ -n "$id" ]]; then
  registro=$(journalctl _SYSTEMD_INVOCATION_ID="$id" + INVOCATION_ID="$id" -n 15 --no-pager -o cat)
else
  registro=$(journalctl -u "$patron*" -n 15 --no-pager -o cat)
fi
unidad=${unidad:-$patron}
exec aviso-servidor "Ha fallado ${unidad%.service}" "$registro" 5
SCRIPT
chmod 755 /usr/local/bin/aviso-fallo
cat > /etc/systemd/system/aviso-fallo@.service <<'UNIT'
[Unit]
Description=Aviso de fallo de %i

[Service]
Type=oneshot
ExecStart=/usr/local/bin/aviso-fallo %i
UNIT

paso "Avisos si fallan la copia diaria o el scrub"
for unidad in copia-sidape.service btrfs-scrub@.service; do
  mkdir -p "/etc/systemd/system/$unidad.d"
  cat > "/etc/systemd/system/$unidad.d/aviso.conf" <<'UNIT'
[Unit]
# %p: nombre sin la instancia (btrfs-scrub, copia-sidape)
OnFailure=aviso-fallo@%p.service
UNIT
done

paso "SMART: revisar los discos y avisar si alguno empieza a fallar"
cat > /usr/local/bin/aviso-smartd <<'SCRIPT'
#!/usr/bin/env bash
# smartd lo llama con -M exec; el mensaje llega en variables de entorno.
exec aviso-servidor "Disco con problemas (${SMARTD_DEVICESTRING:-?})" "${SMARTD_MESSAGE:-SMART ha detectado un problema}" 5
SCRIPT
chmod 755 /usr/local/bin/aviso-smartd
[[ -f /etc/smartd.conf && ! -f /etc/smartd.conf.original ]] && cp /etc/smartd.conf /etc/smartd.conf.original
cat > /etc/smartd.conf <<'CONF'
# Generado por sidape/arch/pasos/10-vigilancia.sh
# Todos los discos: salud, atributos y registro de errores; prueba corta cada
# domingo a las 3 y larga el día 1 de cada mes a las 4. Sin despertar discos dormidos.
DEVICESCAN -a -o on -S on -n standby,q -s (S/../../7/03|L/../01/./04) -W 4,45,55 -m <nomailer> -M exec /usr/local/bin/aviso-smartd
CONF
systemctl enable smartd
systemctl restart smartd

paso "Resumen del estado (estado-servidor)"
cat > /usr/local/bin/estado-servidor <<'SCRIPT'
#!/usr/bin/env bash
# Resumen del servidor de juegos. Con --revisar no imprime nada: avisa si algo va mal
# y termina con error (lo usa la revisión diaria).
set -uo pipefail
source /etc/sidape/avisos.env
revisar=no; [[ "${1:-}" == "--revisar" ]] && revisar=si
problemas=()
titulo() { [[ $revisar == si ]] || printf '\n\033[1m== %s\033[0m\n' "$*"; }
mostrar() { [[ $revisar == si ]] || cat; }

titulo "Pool de juegos ($JUEGOS_DIR)"
if ! mountpoint -q "$JUEGOS_DIR"; then
  problemas+=("El pool de juegos no está montado en $JUEGOS_DIR")
else
  btrfs filesystem show "$JUEGOS_DIR" 2>&1 | mostrar
  grep -qi missing <<< "$(btrfs filesystem show "$JUEGOS_DIR" 2>&1)" && problemas+=("Falta un disco del RAID1: el pool funciona con una sola copia")
  if ! btrfs device stats --check "$JUEGOS_DIR" >/dev/null 2>&1; then
    problemas+=("Hay errores de lectura o escritura en el pool (btrfs device stats $JUEGOS_DIR)")
  fi
  btrfs device stats "$JUEGOS_DIR" 2>&1 | grep -v ' 0$' | mostrar
fi

# Discos extra (paso 2): un interno que falta es un problema; un externo, no
puntos=(/ "$JUEGOS_DIR")
if [[ -s "${DISCOS_CONF:-}" ]]; then
  titulo "Discos extra"
  while read -r nombre tipo _ _; do
    [[ -z "$nombre" || "$nombre" == \#* ]] && continue
    if mountpoint -q "$DISCOS_DIR/$nombre"; then
      echo "$nombre ($tipo): montado" | mostrar
      puntos+=("$DISCOS_DIR/$nombre")
    else
      echo "$nombre ($tipo): no está" | mostrar
      [[ $tipo == interno ]] && problemas+=("El disco interno $nombre no está montado en $DISCOS_DIR/$nombre")
    fi
  done < "$DISCOS_CONF"
  mountpoint -q "$UNION_DIR" || problemas+=("La biblioteca conjunta no está montada en $UNION_DIR (systemctl status biblioteca-mergerfs)")
fi
if systemctl is-enabled -q rclone-gdrive.service 2>/dev/null; then
  titulo "Google Drive"
  if mountpoint -q "$GDRIVE_DIR"; then echo "Montado en $GDRIVE_DIR" | mostrar
  else problemas+=("Google Drive no está montado (journalctl -u rclone-gdrive)"); fi
fi

titulo "Espacio"
df -h "${puntos[@]}" 2>/dev/null | mostrar
for punto in "${puntos[@]}"; do
  uso=$(df --output=pcent "$punto" 2>/dev/null | tail -1 | tr -dc '0-9')
  [[ -n "$uso" && "$uso" -ge 85 ]] && problemas+=("$punto está al $uso %")
done

titulo "Discos (SMART)"
for d in $(lsblk -dno NAME,TYPE | awk '$2=="disk"{print $1}'); do
  salud=$(smartctl -H -n standby "/dev/$d" 2>/dev/null | grep -iE 'overall-health|SMART Health Status' | awk -F: '{gsub(/^ +/,"",$2); print $2}')
  temp=$(smartctl -A -n standby "/dev/$d" 2>/dev/null | awk '/Temperature_Celsius/{print $10; exit} /^Temperature:/{print $2; exit}')
  echo "/dev/$d: ${salud:-sin datos o en reposo}${temp:+, ${temp} °C}" | mostrar
  [[ -n "$salud" && ! "$salud" =~ PASSED|OK ]] && problemas+=("SMART de /dev/$d: $salud")
done

titulo "Contenedores"
if command -v docker >/dev/null && [[ -d "$CODIGO_DIR/stack" ]]; then
  (cd "$CODIGO_DIR/stack" && docker compose ps --format 'table {{.Name}}\t{{.Status}}') 2>&1 | mostrar
  for c in romm romm-db biblioteca-servicio biblioteca-caddy; do
    estado=$(docker inspect -f '{{.State.Status}}{{if .State.Health}} {{.State.Health.Status}}{{end}}' "$c" 2>/dev/null || echo "no existe")
    [[ "$estado" == running* && "$estado" != *unhealthy* ]] || problemas+=("Contenedor $c: $estado")
  done
fi

titulo "Copias y mantenimiento"
systemctl list-timers --no-pager 'copia-sidape.timer' 'btrbk.timer' 'btrfs-scrub@*.timer' 'copia-juegos-drive.timer' 2>/dev/null | mostrar
for u in copia-sidape.service btrbk.service copia-juegos-drive.service; do
  systemctl is-failed -q "$u" && problemas+=("La última ejecución de $u falló (journalctl -u $u)")
done

if [[ $revisar == no ]]; then
  titulo "Actualizaciones pendientes"
  n=$(checkupdates 2>/dev/null | wc -l)
  echo "$n paquetes (sudo pacman -Syu para instalarlos)"
fi

if (( ${#problemas[@]} )); then
  if [[ $revisar == si ]]; then
    aviso-servidor "${#problemas[@]} problema(s)" "$(printf -- '- %s\n' "${problemas[@]}")"
  else
    printf '\n\033[1;31m== Problemas\033[0m\n'; printf -- '- %s\n' "${problemas[@]}"
  fi
  exit 1
fi
[[ $revisar == si ]] || printf '\n\033[1;32mTodo en orden.\033[0m\n'
SCRIPT
chmod 755 /usr/local/bin/estado-servidor

cat > /etc/systemd/system/revisar-servidor.service <<'UNIT'
[Unit]
Description=Revisión diaria del servidor de juegos (avisa si algo va mal)
After=docker.service

[Service]
Type=oneshot
# Sale con error cuando encuentra problemas, pero el aviso ya lo ha mandado él
SuccessExitStatus=1
ExecStart=/usr/local/bin/estado-servidor --revisar
UNIT
cat > /etc/systemd/system/revisar-servidor.timer <<'UNIT'
[Unit]
Description=Revisión diaria del servidor de juegos

[Timer]
OnCalendar=*-*-* 09:00
Persistent=true

[Install]
WantedBy=timers.target
UNIT

paso "Limpieza semanal de la caché de pacman (deja las 3 últimas versiones)"
systemctl enable --now paccache.timer

systemctl daemon-reload
systemctl enable --now revisar-servidor.timer

if [[ -n "${AVISOS_NTFY_TEMA:-}" ]]; then
  aviso-servidor "Avisos activados" "Si ves esto en el móvil, los avisos del servidor funcionan." 3
  verde "Enviado un aviso de prueba al tema $AVISOS_NTFY_TEMA."
else
  amarillo "AVISOS_NTFY_TEMA está vacío: los avisos solo quedan en el registro (journalctl -t sidape)."
  amarillo "Para recibirlos en el móvil, rellénalo en config.env y vuelve a ejecutar este paso."
fi
estado-servidor || true
verde "Paso 10 terminado. Para ver el estado cuando quieras: sudo estado-servidor"
