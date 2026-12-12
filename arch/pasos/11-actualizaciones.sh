#!/usr/bin/env bash
# Paso 11: buscar actualizaciones y enseñarlas en una ventana.
#  - actualizaciones: busca cada 6 horas (y cuando se pide) en el sistema (pacman),
#    AUR (paru), Flatpak, contenedores (RomM, MariaDB, Caddy), versión nueva de RomM,
#    cambios en el repositorio y noticias de Arch que piden pasos a mano.
#  - Ventana "Actualizaciones" en el menú y el dock, y aviso en la bandeja de Plasma
#    cuando hay algo nuevo.
#  - actualizar-servidor: lo actualiza todo en orden, enseñando antes las noticias.
# Gasta muy poco: un temporizador de systemd y unos segundos de red cada 6 horas.
source "$(dirname "$0")/../lib.sh"
requiere_root
cargar_config

instalar pacman-contrib curl git flatpak
command -v plasmashell >/dev/null && instalar kdialog libnotify

paso "Configuración"
install -m 755 -d /etc/servidor-juegos /var/lib/servidor-juegos
cat > /etc/servidor-juegos/actualizaciones.env <<CONF
# Generado por servidor-juegos/arch/pasos/11-actualizaciones.sh
ADMIN_USUARIO='${ADMIN_USUARIO}'
CODIGO_DIR='${CODIGO_DIR}'
# Copia del repositorio desde la que se ejecuta instalar.sh
REPO_LOCAL='${REPO}'
CONF
chmod 644 /etc/servidor-juegos/actualizaciones.env

paso "Buscador (actualizaciones)"
cat > /usr/local/bin/actualizaciones <<'SCRIPT'
#!/usr/bin/env bash
# Busca actualizaciones y deja el informe en /var/lib/servidor-juegos/actualizaciones.txt
#   sudo actualizaciones          busca y enseña el informe
#   actualizaciones --ver         enseña el último informe sin buscar
set -uo pipefail
source /etc/servidor-juegos/actualizaciones.env
INFORME=/var/lib/servidor-juegos/actualizaciones.txt
RESUMEN=/var/lib/servidor-juegos/actualizaciones.resumen

if [[ "${1:-}" == "--ver" ]]; then
  cat "$INFORME" 2>/dev/null || echo "Aún no hay informe: ejecuta sudo actualizaciones"
  exit 0
fi
[[ $EUID -eq 0 ]] || { echo "Ejecuta con sudo: sudo actualizaciones (o --ver para el último informe)"; exit 1; }

total=0; noticias=0; reinicio=no
tmp=$(mktemp)
trap 'rm -f "$tmp"' EXIT
seccion() { printf '\n== %s ==\n' "$1" >> "$tmp"; }
linea() { printf '%s\n' "$*" >> "$tmp"; }

{
  echo "Actualizaciones de $(uname -n)"
  echo "Buscado el $(date '+%d/%m/%Y a las %H:%M')"
} > "$tmp"

# --- Noticias de Arch posteriores a la última actualización completa ---
seccion "Noticias de Arch Linux"
ultima=$(grep -a 'starting full system upgrade' /var/log/pacman.log 2>/dev/null | tail -1 | grep -oE '^\[[^]]+\]' | tr -d '[]')
desde=$(date -d "${ultima:-30 days ago}" +%s 2>/dev/null || date -d '30 days ago' +%s)
if rss=$(curl -fsS --max-time 20 https://archlinux.org/feeds/news/); then
  while IFS=$'\t' read -r titulo fecha enlace; do
    [[ -n "$fecha" ]] || continue
    (( $(date -d "$fecha" +%s 2>/dev/null || echo 0) > desde )) || continue
    linea "! LEER ANTES DE ACTUALIZAR: $titulo"
    linea "  $enlace"
    noticias=$((noticias + 1))
  done < <(printf '%s' "$rss" | tr -d '\n' | sed 's/<item>/\n/g' | tail -n +2 |
           sed -E 's|.*<title>([^<]*)</title>.*<link>([^<]*)</link>.*<pubDate>([^<]*)</pubDate>.*|\1\t\3\t\2|' |
           sed -e 's/&amp;/\&/g' -e 's/&lt;/</g' -e 's/&gt;/>/g' -e 's/&quot;/"/g' -e "s/&#39;/'/g")
  (( noticias )) || linea "Nada nuevo desde la última actualización."
else
  linea "(no se pudo leer https://archlinux.org/news/)"
fi

# --- Sistema (repositorios oficiales) ---
seccion "Sistema y librerías (pacman)"
if lista=$(checkupdates 2>/dev/null) && [[ -n "$lista" ]]; then
  n=$(wc -l <<< "$lista"); total=$((total + n))
  linea "$n paquetes:"
  while read -r l; do linea "  $l"; done <<< "$lista"
  grep -qE '^(linux|linux-lts|systemd|glibc|nvidia[^ ]*|mesa|plasma-workspace) ' <<< "$lista" && reinicio=si
else
  linea "Al día."
fi

# --- AUR ---
if command -v paru >/dev/null; then
  seccion "AUR (paru)"
  if lista=$(sudo -u "$ADMIN_USUARIO" paru -Qua 2>/dev/null) && [[ -n "$lista" ]]; then
    n=$(wc -l <<< "$lista"); total=$((total + n))
    while read -r l; do linea "  $l"; done <<< "$lista"
  else
    linea "Al día."
  fi
fi

# --- Flatpak ---
if command -v flatpak >/dev/null && [[ -n "$(flatpak list --app --columns=application 2>/dev/null)" ]]; then
  seccion "Aplicaciones Flatpak"
  lista=$(flatpak remote-ls --updates --app --columns=name,version 2>/dev/null)
  if [[ -n "$lista" ]]; then
    n=$(wc -l <<< "$lista"); total=$((total + n))
    while read -r l; do linea "  $l"; done <<< "$lista"
  else
    linea "Al día."
  fi
fi

# --- Contenedores: misma etiqueta con imagen nueva en el registro ---
if command -v docker >/dev/null && [[ -f "$CODIGO_DIR/stack/docker-compose.yml" ]]; then
  seccion "Contenedores (Docker)"
  hay=0
  while read -r imagen; do
    [[ -n "$imagen" && "$imagen" != *:local ]] || continue
    local_d=$(docker image inspect -f '{{join .RepoDigests " "}}' "$imagen" 2>/dev/null | grep -oE 'sha256:[0-9a-f]+' | head -1)
    remoto_d=$(timeout 60 docker buildx imagetools inspect --raw "$imagen" 2>/dev/null | sha256sum | cut -d' ' -f1)
    [[ -n "$local_d" && -n "$remoto_d" && "$remoto_d" != "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855" ]] || continue
    if [[ "$local_d" != "sha256:$remoto_d" ]]; then
      linea "  $imagen: hay una imagen nueva"; hay=$((hay + 1))
    fi
  done < <(cd "$CODIGO_DIR/stack" && docker compose config --images 2>/dev/null | sort -u)
  total=$((total + hay))
  (( hay )) || linea "Al día."

  # Versión de RomM: está fijada en .env; avisa si hay una más nueva
  actual=$(grep -oP '^ROMM_VERSION=\K.*' "$CODIGO_DIR/stack/.env" 2>/dev/null)
  ultima_romm=$(curl -fsS --max-time 20 https://api.github.com/repos/rommapp/romm/releases/latest 2>/dev/null | grep -oP '"tag_name":\s*"\K[^"]+')
  if [[ -n "$ultima_romm" && -n "$actual" && "$actual" != "latest" && "${ultima_romm#v}" != "${actual#v}" ]]; then
    linea "  RomM ${ultima_romm#v} publicada (usáis $actual). Pruébala en la VM antes de cambiar ROMM_VERSION."
  fi
fi

# --- Repositorio servidor-juegos ---
if [[ -d "$REPO_LOCAL/.git" ]]; then
  seccion "Repositorio servidor-juegos"
  dueno=$(stat -c %U "$REPO_LOCAL")
  if sudo -u "$dueno" timeout 30 git -C "$REPO_LOCAL" fetch -q 2>/dev/null; then
    detras=$(sudo -u "$dueno" git -C "$REPO_LOCAL" rev-list --count 'HEAD..@{u}' 2>/dev/null || echo 0)
    if (( detras > 0 )); then
      total=$((total + 1))
      linea "  $detras cambios nuevos en GitHub. Se aplican al actualizar (git pull y paso 7)."
    else
      linea "Al día."
    fi
  else
    linea "(no se pudo consultar GitHub; ¿token caducado?)"
  fi
fi

seccion "Resumen"
if (( total == 0 )); then
  linea "Todo al día."
else
  linea "$total actualizaciones pendientes. Para instalarlas: sudo actualizar-servidor"
  [[ $reinicio == si ]] && linea "Incluye núcleo, systemd o gráficos: reinicia después."
fi
(( noticias )) && linea "Lee antes las $noticias noticias de Arch de arriba."

install -m 644 "$tmp" "$INFORME"
printf 'total=%s\nnoticias=%s\nreinicio=%s\nfecha=%s\n' "$total" "$noticias" "$reinicio" "$(date +%s)" > "$RESUMEN"
chmod 644 "$RESUMEN"
# Aviso al móvil (paso 10) solo cuando hay noticias que piden pasos a mano
# (una vez por cada lista de noticias distinta)
if (( noticias )) && command -v aviso-servidor >/dev/null; then
  firma=$(grep '^! ' "$INFORME" | sha1sum | cut -c1-12)
  if [[ "$(cat /var/lib/servidor-juegos/noticias-avisadas 2>/dev/null)" != "$firma" ]]; then
    aviso-servidor "Noticias de Arch antes de actualizar" "$(grep -A1 '^! ' "$INFORME" | head -10)" 3
    echo "$firma" > /var/lib/servidor-juegos/noticias-avisadas
  fi
fi
[[ -t 1 ]] && cat "$INFORME"
exit 0
SCRIPT
chmod 755 /usr/local/bin/actualizaciones

paso "Actualizar todo (actualizar-servidor)"
cat > /usr/local/bin/actualizar-servidor <<'SCRIPT'
#!/usr/bin/env bash
# Actualiza en orden: sistema, AUR, Flatpak, código del repositorio y contenedores.
# Pregunta antes de cada parte. Uso: sudo actualizar-servidor
set -uo pipefail
source /etc/servidor-juegos/actualizaciones.env
[[ $EUID -eq 0 ]] || exec sudo "$0" "$@"
negrita() { printf '\n\033[1m==> %s\033[0m\n' "$*"; }
si() { local r; read -r -p "$1 [S/n] " r; [[ ! "$r" =~ ^[nN]$ ]]; }

actualizaciones >/dev/null
if grep -q '^! ' /var/lib/servidor-juegos/actualizaciones.txt; then
  negrita "Noticias de Arch que pueden pedir pasos a mano"
  grep -A1 '^! ' /var/lib/servidor-juegos/actualizaciones.txt
  si "¿Las has leído y sigues?" || exit 0
fi

negrita "Sistema (pacman)"
pacman -Syu
if command -v paru >/dev/null && si "¿Actualizar también lo instalado desde AUR?"; then
  sudo -u "$ADMIN_USUARIO" paru -Sua
fi
if command -v flatpak >/dev/null && [[ -n "$(flatpak list --app --columns=application 2>/dev/null)" ]]; then
  negrita "Flatpak"
  flatpak update
fi

if [[ -d "$REPO_LOCAL/.git" ]]; then
  dueno=$(stat -c %U "$REPO_LOCAL")
  sudo -u "$dueno" git -C "$REPO_LOCAL" fetch -q 2>/dev/null
  if (( $(sudo -u "$dueno" git -C "$REPO_LOCAL" rev-list --count 'HEAD..@{u}' 2>/dev/null || echo 0) > 0 )); then
    negrita "Código del repositorio"
    sudo -u "$dueno" git -C "$REPO_LOCAL" log --oneline 'HEAD..@{u}'
    if si "¿Traer estos cambios y aplicarlos al servidor (paso 7)?"; then
      sudo -u "$dueno" git -C "$REPO_LOCAL" pull --ff-only && "$REPO_LOCAL/arch/instalar.sh" 7
    fi
  fi
fi

if [[ -f "$CODIGO_DIR/stack/docker-compose.yml" ]]; then
  negrita "Contenedores"
  (cd "$CODIGO_DIR/stack" && docker compose pull --ignore-buildable && docker compose up -d && docker image prune -f >/dev/null)
fi

actualizaciones >/dev/null
negrita "Hecho"
grep -A3 '^== Resumen' /var/lib/servidor-juegos/actualizaciones.txt | tail -n +2
if [[ -f /run/reboot-required ]] || ! uname -r | xargs -I{} test -d /usr/lib/modules/{}; then
  echo "Se ha actualizado el núcleo: reinicia cuando puedas (sudo reboot)."
fi
SCRIPT
chmod 755 /usr/local/bin/actualizar-servidor

paso "Búsqueda cada 6 horas"
cat > /etc/systemd/system/actualizaciones.service <<'UNIT'
[Unit]
Description=Buscar actualizaciones del servidor de juegos
After=network-online.target docker.service
Wants=network-online.target

[Service]
Type=oneshot
Nice=10
IOSchedulingClass=idle
ExecStart=/usr/local/bin/actualizaciones
UNIT
cat > /etc/systemd/system/actualizaciones.timer <<'UNIT'
[Unit]
Description=Buscar actualizaciones cada 6 horas

[Timer]
OnBootSec=10min
OnUnitActiveSec=6h
RandomizedDelaySec=10min

[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload
systemctl enable --now actualizaciones.timer

if command -v plasmashell >/dev/null; then
  paso "Ventana y aviso en el escritorio"
  cat > /usr/local/bin/ventana-actualizaciones <<'SCRIPT'
#!/usr/bin/env bash
# Ventana "Actualizaciones": enseña el último informe y deja actualizar o buscar otra vez.
RESUMEN=/var/lib/servidor-juegos/actualizaciones.resumen
[[ -f /var/lib/servidor-juegos/actualizaciones.txt ]] || echo "Aún no se ha buscado. Pulsa Buscar otra vez." > "${XDG_RUNTIME_DIR:-/tmp}/actualizaciones.txt"
total=0; [[ -f $RESUMEN ]] && total=$(grep -oP '^total=\K\d+' "$RESUMEN")
noticias=0; [[ -f $RESUMEN ]] && noticias=$(grep -oP '^noticias=\K\d+' "$RESUMEN")
mensaje="Todo al día."
(( noticias > 0 )) && mensaje="No hay actualizaciones, pero sí $noticias noticias de Arch que conviene leer."
puede_sudo=no; id -nG | grep -qwE 'wheel|sudo' && puede_sudo=si
terminal() { konsole --hold -e bash -c "$1" 2>/dev/null || xterm -hold -e bash -c "$1"; }

kdialog --title "Actualizaciones" --icon system-software-update \
  --textbox "$( [[ -f /var/lib/servidor-juegos/actualizaciones.txt ]] && echo /var/lib/servidor-juegos/actualizaciones.txt || echo "${XDG_RUNTIME_DIR:-/tmp}/actualizaciones.txt")" 860 640
[[ $puede_sudo == si ]] || exit 0
if (( total > 0 )); then
  kdialog --title "Actualizaciones" --icon system-software-update \
    --yes-label "Actualizar ahora" --no-label "Buscar otra vez" --cancel-label "Cerrar" \
    --yesnocancel "Hay $total actualizaciones pendientes."
  r=$?
else
  kdialog --title "Actualizaciones" --icon system-software-update \
    --yes-label "Buscar otra vez" --no-label "Cerrar" --yesno "$mensaje"
  r=$(( $? == 0 ? 1 : 2 ))
fi
case $r in
  0) terminal "sudo actualizar-servidor" ;;
  1) terminal "sudo actualizaciones >/dev/null && echo 'Listo. Cierra esta ventana.'"; exec "$0" ;;
esac
SCRIPT
  chmod 755 /usr/local/bin/ventana-actualizaciones

  cat > /usr/local/bin/avisar-actualizaciones <<'SCRIPT'
#!/usr/bin/env bash
# Aviso en la bandeja de Plasma cuando el informe cambia y hay algo pendiente.
RESUMEN=/var/lib/servidor-juegos/actualizaciones.resumen
VISTO="${XDG_STATE_HOME:-$HOME/.local/state}/actualizaciones-visto"
[[ -f $RESUMEN ]] || exit 0
total=0; noticias=0
source "$RESUMEN"
(( total > 0 || noticias > 0 )) || exit 0
firma="$total-$noticias-$(sha1sum /var/lib/servidor-juegos/actualizaciones.txt | cut -c1-12)"
[[ "$(cat "$VISTO" 2>/dev/null)" == "$firma" ]] && exit 0
mkdir -p "$(dirname "$VISTO")"; echo "$firma" > "$VISTO"
texto="$total pendientes."; (( total == 0 )) && texto=""
(( noticias > 0 )) && texto="${texto:+$texto }Hay noticias de Arch que leer antes de actualizar."
accion=$(timeout 3600 notify-send -a Actualizaciones -i system-software-update \
  --action=ver=Ver "Actualizaciones disponibles" "$texto")
[[ "$accion" == ver ]] && ventana-actualizaciones
exit 0
SCRIPT
  chmod 755 /usr/local/bin/avisar-actualizaciones

  mkdir -p /usr/local/share/applications
  cat > /usr/local/share/applications/actualizaciones.desktop <<'DESKTOP'
[Desktop Entry]
Type=Application
Name=Actualizaciones
Comment=Qué hay nuevo para el sistema, las aplicaciones y el servidor
Exec=ventana-actualizaciones
Icon=system-software-update
Categories=System;
DESKTOP

  # Comprueba el informe cada hora en la sesión de cada cuenta (no busca: solo lee)
  mkdir -p /etc/systemd/user
  cat > /etc/systemd/user/avisar-actualizaciones.service <<'UNIT'
[Unit]
Description=Aviso de actualizaciones en el escritorio
After=graphical-session.target

[Service]
Type=oneshot
ExecStart=/usr/local/bin/avisar-actualizaciones
UNIT
  cat > /etc/systemd/user/avisar-actualizaciones.timer <<'UNIT'
[Unit]
Description=Mirar cada hora si hay actualizaciones que avisar

[Timer]
OnStartupSec=3min
OnUnitActiveSec=1h

[Install]
WantedBy=timers.target
UNIT
  systemctl --global enable avisar-actualizaciones.timer
fi

paso "Primera búsqueda"
actualizaciones || true
verde "Paso 11 terminado. Para ver el informe: actualizaciones --ver (o la ventana Actualizaciones del menú)."
