#!/usr/bin/env bash
# Paso 12: bajo consumo.
#  - zram: memoria de intercambio comprimida en RAM (más rápida que en disco)
#  - perfil de energía (power-profiles-daemon, el que usa Plasma)
#  - ahorro en SATA, PCI y audio cuando no se usan
#  - discos de juegos en reposo tras un rato sin uso (hdparm)
#  - Wake-on-LAN: encender el servidor desde otro equipo de casa
#  - apagado programado si nadie lo usa y encendido automático (rtcwake)
#  - SAI con NUT: apagado ordenado cuando se va la luz
# Todo se ajusta en config.env (ver la sección "Bajo consumo" de config.env.ejemplo).
source "$(dirname "$0")/../lib.sh"
requiere_root
cargar_config

PERFIL=${PERFIL_ENERGIA:-equilibrado}
REPOSO=${DISCOS_REPOSO_MIN:-30}

paso "zram: intercambio comprimido en memoria"
instalar zram-generator
cat > /etc/systemd/zram-generator.conf <<'CONF'
# Generado por servidor-juegos/arch/pasos/12-energia.sh
[zram0]
zram-size = min(ram / 2, 8192)
compression-algorithm = zstd
CONF
# Valores recomendados para zram (wiki de Arch)
cat > /etc/sysctl.d/90-zram.conf <<'CONF'
vm.swappiness = 180
vm.watermark_boost_factor = 0
vm.watermark_scale_factor = 125
vm.page-cluster = 0
CONF
sysctl -q --system
systemctl daemon-reload
systemctl start systemd-zram-setup@zram0.service || amarillo "zram se activará al reiniciar."
swapon --show

paso "Perfil de energía: $PERFIL"
instalar power-profiles-daemon
systemctl enable --now power-profiles-daemon
case $PERFIL in
  ahorro) perfil_ppd=power-saver ;;
  rendimiento) perfil_ppd=performance ;;
  *) perfil_ppd=balanced ;;
esac
powerprofilesctl set "$perfil_ppd" 2>/dev/null || amarillo "Este equipo no admite el perfil $perfil_ppd; se queda en el que tenga."
powerprofilesctl get 2>/dev/null || true

paso "Ahorro en SATA, PCI y audio sin uso"
cat > /etc/udev/rules.d/60-ahorro.rules <<'REGLAS'
# Generado por servidor-juegos/arch/pasos/12-energia.sh
# SATA: enlace en bajo consumo cuando no hay actividad (sin perder rendimiento)
ACTION=="add", SUBSYSTEM=="scsi_host", KERNEL=="host*", ATTR{link_power_management_policy}=="*", ATTR{link_power_management_policy}="med_power_with_dipm"
REGLAS
if [[ "${AHORRO_PCI:-si}" == "si" ]]; then
  cat >> /etc/udev/rules.d/60-ahorro.rules <<'REGLAS'
# Dispositivos PCI: que se duerman solos cuando no se usan (los USB no se tocan: teclados y mandos)
ACTION=="add", SUBSYSTEM=="pci", ATTR{power/control}=="on", ATTR{power/control}="auto"
REGLAS
fi
cat > /etc/modprobe.d/60-audio-ahorro.conf <<'CONF'
# Tarjeta de sonido apagada tras 10 s sin sonido
options snd_hda_intel power_save=10
CONF
udevadm control --reload
udevadm trigger --subsystem-match=scsi_host --subsystem-match=pci --action=add

paso "Discos de juegos en reposo"
instalar hdparm
if [[ "$REPOSO" =~ ^[0-9]+$ ]] && (( REPOSO > 0 )); then
  # hdparm -S: hasta 20 min en pasos de 5 s (valor = min*12); más allá, en medias horas (241 = 30 min)
  if (( REPOSO <= 20 )); then s=$((REPOSO * 12)); else s=$((240 + (REPOSO + 29) / 30)); (( s > 251 )) && s=251; fi
  cat > /etc/udev/rules.d/61-discos-reposo.rules <<REGLAS
# Generado por servidor-juegos/arch/pasos/12-energia.sh: discos mecánicos en reposo tras ${REPOSO} min sin uso
ACTION=="add|change", KERNEL=="sd[a-z]", ATTR{queue/rotational}=="1", RUN+="/usr/bin/hdparm -B 127 -S ${s} /dev/%k"
REGLAS
  udevadm control --reload
  udevadm trigger --subsystem-match=block --action=change
  echo "Los discos mecánicos se pararán tras ${REPOSO} min sin uso (los SSD no se tocan)."
else
  rm -f /etc/udev/rules.d/61-discos-reposo.rules
  echo "DISCOS_REPOSO_MIN=0: los discos no se paran."
fi

paso "Wake-on-LAN"
if [[ "${WAKE_ON_LAN:-si}" == "si" ]]; then
  instalar ethtool
  conexion=""
  if command -v nmcli >/dev/null; then
    conexion=$(nmcli -t -f NAME,TYPE connection show --active | awk -F: '$2=="802-3-ethernet"{print $1; exit}')
  fi
  if [[ -n "$conexion" ]]; then
    nmcli connection modify "$conexion" 802-3-ethernet.wake-on-lan magic
    iface=$(nmcli -t -f GENERAL.DEVICES connection show "$conexion" | cut -d: -f2)
    mac=$(cat "/sys/class/net/$iface/address" 2>/dev/null)
    echo "Wake-on-LAN activado en $iface (conexión \"$conexion\")."
    echo "Para encenderlo: desde un equipo de casa, wakeonlan $mac (o una app de Wake-on-LAN en el móvil)."
    amarillo "Activa también Wake-on-LAN (o \"Power on by PCI-E\") en la BIOS del servidor."
  else
    amarillo "No hay una conexión por cable activa en NetworkManager: Wake-on-LAN solo funciona por cable."
  fi
fi

paso "Apagado y encendido programados"
if [[ -n "${APAGADO_HORA:-}" ]]; then
  [[ "$APAGADO_HORA" =~ ^[0-9]{1,2}:[0-9]{2}$ ]] || fallo "APAGADO_HORA debe ser HH:MM (por ejemplo 01:30)"
  [[ -z "${ENCENDIDO_HORA:-}" || "$ENCENDIDO_HORA" =~ ^[0-9]{1,2}:[0-9]{2}$ ]] || fallo "ENCENDIDO_HORA debe ser HH:MM (por ejemplo 08:00)"
  cat > /usr/local/bin/apagado-servidor <<SCRIPT
#!/usr/bin/env bash
# Apaga el servidor si nadie lo está usando. Si ENCENDIDO_HORA está puesta,
# programa antes el encendido automático con el reloj de la placa (rtcwake).
set -uo pipefail
ocupado() {
  # Alguien conectado por Samba con archivos abiertos
  # (grep -q sobre una variable, no detrás de una tubería: con pipefail el
  # programa de delante podía morir por SIGPIPE y la comprobación salir falsa)
  grep -q '^[0-9]' <<< "\$(smbstatus -L 2>/dev/null)" && { echo "archivos abiertos por Samba"; return 0; }
  # Sesiones SSH
  # (las terminales abiertas en el escritorio también salen en who, con origen
  # "(:0)" o "(:1)": esas no cuentan, de eso se encarga la comprobación de abajo)
  grep -qE 'pts/[0-9]+ .*\([^:]' <<< "\$(who)" && { echo "sesión SSH abierta"; return 0; }
  # Alguien usando el escritorio (el paso 14 lo convierte en PC de uso diario):
  # una sesión gráfica activa que no lleve un rato sin tocarse
  for s in \$(loginctl list-sessions --no-legend | awk '{print \$1}'); do
    [[ "\$(loginctl show-session "\$s" -p Type --value)" =~ ^(x11|wayland)\$ ]] || continue
    [[ "\$(loginctl show-session "\$s" -p Active --value)" == yes ]] || continue
    [[ "\$(loginctl show-session "\$s" -p IdleHint --value)" == no ]] && { echo "alguien usando el escritorio"; return 0; }
  done
  # Copia o actualización en marcha
  systemctl is-active -q copia-servidor-juegos.service btrbk.service 2>/dev/null && { echo "copia en marcha"; return 0; }
  pgrep -x pacman >/dev/null && { echo "pacman en marcha"; return 0; }
  # Tráfico de red: más de 200 KB/s durante un minuto (descargas o subidas de la app)
  local a b
  a=\$(awk 'NR>2 && \$1 !~ /^lo:/ {s+=\$2+\$10} END{print s}' /proc/net/dev)
  sleep 60
  b=\$(awk 'NR>2 && \$1 !~ /^lo:/ {s+=\$2+\$10} END{print s}' /proc/net/dev)
  (( (b - a) / 60 > 200000 )) && { echo "transfiriendo datos"; return 0; }
  return 1
}
if motivo=\$(ocupado); then
  logger -t servidor-juegos "Apagado programado aplazado: \$motivo"
  exit 0
fi
ENCENDIDO='${ENCENDIDO_HORA:-}'
if [[ -n "\$ENCENDIDO" ]]; then
  cuando=\$(date -d "tomorrow \$ENCENDIDO" +%s)
  (( cuando - \$(date +%s) > 86400 )) && cuando=\$(date -d "today \$ENCENDIDO" +%s)
  rtcwake -m no -t "\$cuando" && logger -t servidor-juegos "Encendido programado: \$(date -d @"\$cuando")"
fi
logger -t servidor-juegos "Apagado programado"
systemctl poweroff
SCRIPT
  chmod 755 /usr/local/bin/apagado-servidor
  cat > /etc/systemd/system/apagado-servidor.service <<'UNIT'
[Unit]
Description=Apagado programado del servidor si nadie lo usa

[Service]
Type=oneshot
ExecStart=/usr/local/bin/apagado-servidor
UNIT
  # Lo intenta a la hora indicada y, si está ocupado, cada hora hasta 3 veces más
  h=${APAGADO_HORA%%:*}; m=${APAGADO_HORA##*:}
  cat > /etc/systemd/system/apagado-servidor.timer <<UNIT
[Unit]
Description=Apagado programado del servidor

[Timer]
OnCalendar=*-*-* $(printf '%02d' "$((10#$h))"):$(printf '%02d' "$((10#$m))"):00
OnCalendar=*-*-* $(printf '%02d' "$(((10#$h + 1) % 24))"):$(printf '%02d' "$((10#$m))"):00
OnCalendar=*-*-* $(printf '%02d' "$(((10#$h + 2) % 24))"):$(printf '%02d' "$((10#$m))"):00
OnCalendar=*-*-* $(printf '%02d' "$(((10#$h + 3) % 24))"):$(printf '%02d' "$((10#$m))"):00

[Install]
WantedBy=timers.target
UNIT
  systemctl daemon-reload
  systemctl enable --now apagado-servidor.timer
  echo "Se apagará a las $APAGADO_HORA si nadie lo usa (si está ocupado, lo reintenta cada hora hasta 3 veces)."
  [[ -n "${ENCENDIDO_HORA:-}" ]] && echo "Se encenderá solo a las $ENCENDIDO_HORA (activa el encendido por RTC en la BIOS si no lo hace)."
  amarillo "Ojo: la copia diaria (paso 8) es a las 4:30. Si se apaga antes, la hace al volver a encenderse."
else
  systemctl disable --now apagado-servidor.timer 2>/dev/null || true
  echo "APAGADO_HORA vacía: el servidor está siempre encendido."
fi

paso "SAI (NUT)"
if [[ "${SAI:-no}" == "si" ]]; then
  instalar nut
  clave=$(cat /etc/nut/.clave-upsmon 2>/dev/null || openssl rand -hex 16)
  echo "$clave" > /etc/nut/.clave-upsmon; chmod 600 /etc/nut/.clave-upsmon
  cat > /etc/nut/nut.conf <<'CONF'
MODE=standalone
CONF
  cat > /etc/nut/ups.conf <<'CONF'
# La mayoría de los SAI por USB (APC, Eaton, Salicru, CyberPower...) usan este controlador
[sai]
  driver = usbhid-ups
  port = auto
  desc = "SAI del servidor"
CONF
  cat > /etc/nut/upsd.conf <<'CONF'
LISTEN 127.0.0.1 3493
CONF
  cat > /etc/nut/upsd.users <<CONF
[upsmon]
  password = $clave
  upsmon primary
CONF
  aviso='/usr/bin/logger -t servidor-juegos'
  command -v aviso-servidor >/dev/null && aviso='/usr/local/bin/aviso-servidor SAI'
  cat > /etc/nut/upsmon.conf <<CONF
MONITOR sai@localhost 1 upsmon $clave primary
MINSUPPLIES 1
# Los avisos (NOTIFYCMD) necesitan leer la configuración de avisos, que solo puede
# leer root: sin esto upsmon los lanza como usuario nut y no llegan al móvil.
RUN_AS_USER root
SHUTDOWNCMD "/usr/bin/systemctl poweroff"
NOTIFYCMD "$aviso"
NOTIFYFLAG ONBATT SYSLOG+EXEC
NOTIFYFLAG ONLINE SYSLOG+EXEC
NOTIFYFLAG LOWBATT SYSLOG+EXEC
NOTIFYFLAG COMMBAD SYSLOG+EXEC
# Apagado ordenado cuando la batería está baja (lo decide el SAI)
FINALDELAY 5
CONF
  chown root:nut /etc/nut/*.conf /etc/nut/upsd.users 2>/dev/null || true
  chmod 640 /etc/nut/upsd.users /etc/nut/upsmon.conf
  systemctl enable --now nut-driver-enumerator.service nut-server.service nut-monitor.service nut.target 2>/dev/null || true
  sleep 3
  if upsc sai@localhost ups.status 2>/dev/null; then
    verde "SAI detectado. Estado: $(upsc sai@localhost ups.status 2>/dev/null) (OL = enchufado, OB = con batería)."
  else
    amarillo "No se encuentra el SAI. ¿Está conectado por USB? Prueba: sudo nut-scanner -U"
  fi
else
  # Si antes estaba en "si", apaga NUT: sin SAI el controlador falla en cada arranque
  if systemctl is-enabled -q nut-monitor.service 2>/dev/null; then
    systemctl disable --now nut-monitor.service nut-server.service nut-driver-enumerator.service nut.target 2>/dev/null || true
    systemctl stop 'nut-driver@*.service' 2>/dev/null || true
    echo "SAI=no en config.env: NUT desactivado."
  else
    echo "SAI=no en config.env: se salta."
  fi
fi

verde "Paso 12 terminado."
