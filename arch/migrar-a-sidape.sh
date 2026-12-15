#!/usr/bin/env bash
# Pasa a Sidape un servidor instalado antes del cambio de nombre (cuando el
# proyecto era «servidor-juegos» y el sistema «SRPS3»). No borra nada: mueve
# carpetas, cambia nombres de archivos y servicios, y vuelve a arrancar todo.
#
#   cd ~/servidor-juegos && git pull
#   sudo arch/migrar-a-sidape.sh
#
# Se puede repetir sin miedo: lo que ya está cambiado se salta. No toca el
# nombre del equipo (hostname), ni Tailscale, ni los discos, ni los datos de
# RomM: las apps de los amigos siguen conectando igual.
source "$(dirname "$0")/lib.sh"
requiere_root
cargar_config

CONFIG="$RAIZ/config.env"
PROTEGER='pichatron6-cmd/servidor-juegos'   # la URL del repo en GitHub no se toca aquí

# --- Qué se mueve ---
CODIGO_VIEJO="$CODIGO_DIR"
CODIGO_NUEVO="$CODIGO_DIR"
[[ "$CODIGO_DIR" == /opt/servidor-juegos ]] && CODIGO_NUEVO=/opt/sidape
REPO_VIEJO="$REPO"
REPO_NUEVO="$REPO"
[[ "$(basename "$REPO")" == servidor-juegos && ! -e "$(dirname "$REPO")/sidape" ]] && REPO_NUEVO="$(dirname "$REPO")/sidape"

paso "Paso a Sidape"
echo "Código del servidor: $CODIGO_VIEJO -> $CODIGO_NUEVO"
echo "Repositorio:         $REPO_VIEJO -> $REPO_NUEVO"

# Mueve una carpeta; si la nueva ya existe, junta dentro lo que falte.
mover_dir() {
  local viejo=$1 nuevo=$2
  [[ -d "$viejo" && "$viejo" != "$nuevo" ]] || return 0
  if [[ ! -e "$nuevo" ]]; then
    mv "$viejo" "$nuevo"
  else
    local f
    for f in "$viejo"/* "$viejo"/.[!.]*; do
      [[ -e "$f" ]] || continue
      [[ -e "$nuevo/$(basename "$f")" ]] || mv "$f" "$nuevo/"
    done
    rmdir "$viejo" 2>/dev/null || amarillo "Queda $viejo con cosas que ya estaban en $nuevo; revísalo y bórralo a mano."
  fi
  echo "  $viejo -> $nuevo"
}

mover_archivo() {
  local viejo=$1 nuevo=$2
  [[ -e "$viejo" || -L "$viejo" ]] || return 0
  if [[ -e "$nuevo" ]]; then
    rm -rf "$viejo"
  else
    mkdir -p "$(dirname "$nuevo")"
    mv "$viejo" "$nuevo"
  fi
  echo "  $viejo -> $nuevo"
}

# --- 1. Parar lo que usa los nombres viejos ---
paso "Parando servicios con el nombre viejo"
copia_activa=no
if systemctl is-enabled -q copia-servidor-juegos.timer 2>/dev/null; then
  copia_activa=si
  systemctl disable --now copia-servidor-juegos.timer
fi
monitor=no
if [[ "$CODIGO_VIEJO" != "$CODIGO_NUEVO" && -d "$CODIGO_VIEJO/stack" ]] && command -v docker >/dev/null; then
  if [[ -f "$CODIGO_VIEJO/stack/monitor.yml" ]] && [[ -n "$(cd "$CODIGO_VIEJO/stack" && docker compose -f monitor.yml ps -q 2>/dev/null)" ]]; then
    monitor=si
    (cd "$CODIGO_VIEJO/stack" && docker compose -f monitor.yml down)
  fi
  # Los volúmenes (base de datos de RomM...) son del proyecto «biblioteca», no de la carpeta: no se pierden
  (cd "$CODIGO_VIEJO/stack" && docker compose down)
fi

# --- 2. Carpetas ---
paso "Moviendo carpetas"
mover_dir "$CODIGO_VIEJO" "$CODIGO_NUEVO"
mover_dir /etc/servidor-juegos /etc/sidape
mover_dir /var/lib/servidor-juegos /var/lib/sidape
mover_dir /var/lib/srps3 /var/lib/sidape
if [[ "$CODIGO_VIEJO" != "$CODIGO_NUEVO" ]]; then
  sed -i "s#^CODIGO_DIR=.*#CODIGO_DIR=$CODIGO_NUEVO#" "$CONFIG"
fi

# --- 3. Archivos con el nombre viejo ---
paso "Cambiando nombres de archivos"
mover_archivo /usr/local/bin/copia-servidor-juegos /usr/local/bin/copia-sidape
while IFS= read -r -d '' f; do
  mover_archivo "$f" "$(dirname "$f")/$(basename "$f" | sed 's/servidor-juegos/sidape/g')"
done < <(find /etc/systemd/system -maxdepth 2 -name '*servidor-juegos*' -not -type l -print0 2>/dev/null | sort -rz)
mover_archivo /etc/ssh/sshd_config.d/10-servidor-juegos.conf /etc/ssh/sshd_config.d/10-sidape.conf
# Lo que puso el pendrive de SRPS3 (si se instaló con él)
mover_archivo /etc/srps3-version /etc/sidape-version
mover_archivo /etc/profile.d/srps3.sh /etc/profile.d/sidape.sh
mover_archivo /usr/local/share/applications/srps3-terminar.desktop /usr/local/share/applications/sidape-terminar.desktop
mover_archivo /etc/xdg/autostart/srps3-terminar.desktop /etc/xdg/autostart/sidape-terminar.desktop
mover_archivo /etc/sddm.conf.d/10-srps3.conf /etc/sddm.conf.d/10-sidape.conf
mover_archivo /var/log/srps3-instalacion.log /var/log/sidape-instalacion.log
mover_archivo /boot/loader/entries/srps3.conf /boot/loader/entries/sidape.conf
mover_archivo /boot/loader/entries/srps3-rescate.conf /boot/loader/entries/sidape-rescate.conf
marca=no
if [[ -e /usr/local/bin/srps3-marca || -e /usr/local/bin/sidape-marca ]]; then
  marca=si
  install -Dm755 "$REPO_VIEJO/iso/sistema/sidape-marca" /usr/local/bin/sidape-marca
  install -Dm755 "$REPO_VIEJO/iso/sistema/sidape-terminar" /usr/local/bin/sidape-terminar
  install -Dm644 "$REPO_VIEJO/iso/sistema/sidape-marca.hook" /etc/pacman.d/hooks/sidape-marca.hook
  rm -f /usr/local/bin/srps3-marca /usr/local/bin/srps3-terminar /etc/pacman.d/hooks/srps3-marca.hook
fi

# --- 4. Lo que hay dentro de los archivos que generaron los pasos ---
# Solo nombres concretos: el nombre del equipo (que puede ser «srps3») no se toca.
paso "Cambiando rutas y nombres dentro de la configuración"
expresiones=(
  -e "s#$PROTEGER#@@REPO_GITHUB@@#g"
  -e "s#$REPO_VIEJO\\b#$REPO_NUEVO#g"
  -e "s#$CODIGO_VIEJO\\b#$CODIGO_NUEVO#g"
  -e 's#servidor-juegos#sidape#g'
  -e 's#/var/lib/srps3#/var/lib/sidape#g'
  -e 's#srps3-\(terminar\|marca\|rescate\|version\|instalacion\)#sidape-\1#g'
  -e 's#srps3\.conf#sidape.conf#g'
  -e 's#10-srps3#10-sidape#g'
  -e 's#profile\.d/srps3\.sh#profile.d/sidape.sh#g'
  -e 's#SRPS3#Sidape#g'
  -e "s#@@REPO_GITHUB@@#$PROTEGER#g"
)
cambiados=0
sshd_cambiado=no
while IFS= read -r -d '' f; do
  if [[ -L "$f" ]]; then continue; fi
  antes=$(md5sum < "$f")
  sed -i "${expresiones[@]}" "$f"
  if [[ "$(md5sum < "$f")" == "$antes" ]]; then continue; fi
  echo "  $f"
  cambiados=$((cambiados + 1))
  if [[ "$f" == /etc/ssh/* ]]; then sshd_cambiado=si; fi
done < <(grep -rlIZE 'servidor-juegos|srps3|SRPS3' \
  /usr/local/bin /usr/local/share /etc/systemd /etc/ssh/sshd_config.d /etc/sidape /etc/samba \
  /etc/profile.d /etc/xdg/autostart /etc/pacman.d/hooks /etc/sddm.conf.d /etc/udev/rules.d \
  /etc/btrbk /etc/nut /etc/docker /etc/smartd.conf /boot/loader "$CONFIG" 2>/dev/null || true)
echo "$cambiados archivos cambiados."

# --- 5. Volver a arrancar ---
paso "Arrancando de nuevo"
systemctl daemon-reload
[[ $copia_activa == si ]] && systemctl enable --now copia-sidape.timer
if [[ $sshd_cambiado == si || -f /etc/ssh/sshd_config.d/10-sidape.conf ]]; then
  if sshd -t; then systemctl reload sshd 2>/dev/null || true; else rojo "La configuración de SSH no es válida: revisa /etc/ssh/sshd_config.d/10-sidape.conf"; fi
fi
[[ $marca == si ]] && /usr/local/bin/sidape-marca
command -v udevadm >/dev/null && udevadm control --reload 2>/dev/null || true

# El repositorio de GitHub también se llama sidape (la dirección vieja redirige)
if [[ -d "$REPO_VIEJO/.git" ]]; then
  dueno=$(stat -c %U "$REPO_VIEJO")
  origen=$(sudo -u "$dueno" git -C "$REPO_VIEJO" remote get-url origin 2>/dev/null || true)
  if [[ "$origen" == *"$PROTEGER"* ]]; then
    sudo -u "$dueno" git -C "$REPO_VIEJO" remote set-url origin "${origen//$PROTEGER/pichatron6-cmd/sidape}"
    echo "  origin -> ${origen//$PROTEGER/pichatron6-cmd/sidape}"
  fi
fi
if [[ -f "$CODIGO_NUEVO/stack/.env" ]] && grep -q "^APP_REPO=$PROTEGER\$" "$CODIGO_NUEVO/stack/.env"; then
  sed -i "s#^APP_REPO=$PROTEGER\$#APP_REPO=pichatron6-cmd/sidape#" "$CODIGO_NUEVO/stack/.env"
  echo "  APP_REPO -> pichatron6-cmd/sidape"
fi

# El repositorio, lo último: este script se está ejecutando desde él
if [[ "$REPO_VIEJO" != "$REPO_NUEVO" ]]; then
  mv "$REPO_VIEJO" "$REPO_NUEVO"
  echo "  $REPO_VIEJO -> $REPO_NUEVO"
fi

# Paso 7: copia el código a $CODIGO_NUEVO y arranca RomM, el servicio y Caddy
bash "$REPO_NUEVO/arch/instalar.sh" 7
if [[ $monitor == si ]]; then
  # Con el paso 15, que le pasa a Beszel su clave y su token (beszel.env); con un
  # "docker compose up" a secas el agente arranca sin ellos y se reinicia sin parar
  bash "$REPO_NUEVO/arch/instalar.sh" 15
fi

echo
verde "Listo: el servidor ya es Sidape."
[[ "$REPO_VIEJO" != "$REPO_NUEVO" ]] && amarillo "El repositorio está ahora en $REPO_NUEVO: entra con  cd $REPO_NUEVO"
exit 0
