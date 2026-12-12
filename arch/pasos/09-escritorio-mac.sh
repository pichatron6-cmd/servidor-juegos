#!/usr/bin/env bash
# Paso 9 (opcional): escritorio de KDE Plasma con aspecto de Mac moderno y
# widgets ligeros con el estado del equipo (uso, temperaturas, frecuencias,
# ventiladores y consumo).
#  - Tema MacTahoe (libre, LGPL/GPL) de vinceliuice: Plasma, colores, Kvantum,
#    decoraciones de ventana, iconos y cursores. Fijado a un commit concreto.
#  - Barra superior con menú global y dock inferior hechos con paneles de Plasma
#    (sin Latte, que ya no se mantiene).
#  - Sensores con lm_sensors + ksystemstats, el servicio que ya usa Plasma: no
#    añade ningún demonio nuevo.
#  - Para gastar poco: desactiva el indexador de archivos (Baloo) y los widgets
#    se refrescan cada 2 segundos.
# Lo aplica en cada cuenta al iniciar sesión en Plasma la primera vez
# (/etc/xdg/autostart). Para volver a aplicarlo a mano: escritorio-mac --forzar
source "$(dirname "$0")/../lib.sh"
requiere_root
cargar_config

if [[ "${ESCRITORIO_MAC:-no}" != "si" ]]; then
  amarillo "ESCRITORIO_MAC no es \"si\" en config.env: se salta el paso 9."
  exit 0
fi
command -v plasmashell >/dev/null || fallo "No está KDE Plasma instalado (elige KDE Plasma en archinstall)."

# Commits fijados de los temas (actualízalos aquí para coger versiones nuevas)
TEMA_KDE_COMMIT=${TEMA_KDE_COMMIT:-cbf6a1f71b591d143184855d62f6272ce533e7c3}
TEMA_ICONOS_COMMIT=${TEMA_ICONOS_COMMIT:-839848b9a8a38a92a6936e30c4abe35cc6f2546d}
FUENTES=/opt/escritorio-mac
VERSION_TEMA="$TEMA_KDE_COMMIT-$TEMA_ICONOS_COMMIT"

paso "Paquetes (Kvantum, sensores, monitor del sistema, fuente Inter)"
instalar git kvantum lm_sensors ksystemstats plasma-systemmonitor inter-font gtk-update-icon-cache

# Descarga un repositorio en un commit exacto, sin historial
traer() {
  local repo="$1" commit="$2" dir="$FUENTES/$1"
  if [[ "$(git -C "$dir" rev-parse HEAD 2>/dev/null)" != "$commit" ]]; then
    rm -rf "$dir"
    mkdir -p "$dir"
    git -C "$dir" init -q
    git -C "$dir" fetch -q --depth 1 "https://github.com/vinceliuice/$repo.git" "$commit"
    git -C "$dir" checkout -q FETCH_HEAD
  fi
}

if [[ "$(cat "$FUENTES/instalado" 2>/dev/null)" == "$VERSION_TEMA" ]]; then
  paso "Tema MacTahoe ya instalado (misma versión)"
else
  paso "Tema MacTahoe para Plasma, Kvantum e iconos"
  mkdir -p "$FUENTES"
  traer MacTahoe-kde "$TEMA_KDE_COMMIT"
  traer MacTahoe-icon-theme "$TEMA_ICONOS_COMMIT"
  # Como root, sus instaladores copian a /usr/share para todas las cuentas
  (cd "$FUENTES/MacTahoe-kde" && ./install.sh)
  (cd "$FUENTES/MacTahoe-icon-theme" && ./install.sh)
  (cd "$FUENTES/MacTahoe-icon-theme/cursors" && ./install.sh)
  echo "$VERSION_TEMA" > "$FUENTES/instalado"
fi

paso "Sensores de temperatura y ventiladores (lm_sensors)"
if [[ "$(systemd-detect-virt 2>/dev/null || true)" != "none" ]]; then
  amarillo "Máquina virtual detectada: no habrá temperaturas, ventiladores ni consumo reales."
  amarillo "Los widgets mostrarán solo uso de CPU, memoria y frecuencia. En el equipo real saldrá todo."
fi
# Detecta los chips de la placa y guarda los módulos en /etc/conf.d/lm_sensors
yes "" | sensors-detect --auto >/dev/null 2>&1 || true
if [[ -f /etc/conf.d/lm_sensors ]] && grep -q 'HWMON_MODULES="[^"]' /etc/conf.d/lm_sensors; then
  systemctl enable --now lm_sensors.service || amarillo "No se pudo cargar algún módulo de sensores; revisa: sensors"
fi
sensors 2>/dev/null | head -40 || true

paso "Menos consumo: sin indexador de archivos (Baloo)"
# Baloo recorrería los discos de juegos enteros; aquí no hace falta
mkdir -p /etc/xdg
cat > /etc/xdg/baloofilerc <<'CONF'
[Basic Settings]
Indexing-Enabled=false
CONF

paso "Aplicación por cuenta al iniciar sesión"
install -Dm755 "$RAIZ/escritorio/escritorio-mac" /usr/local/bin/escritorio-mac
install -Dm644 "$RAIZ/escritorio/disposicion.js" /usr/local/share/escritorio-mac/disposicion.js
cat > /usr/local/share/escritorio-mac/config <<CONF
COLOR=${ESCRITORIO_MAC_COLOR:-oscuro}
VERSION=$VERSION_TEMA-$(sha1sum "$RAIZ/escritorio/escritorio-mac" "$RAIZ/escritorio/disposicion.js" | sha1sum | cut -c1-8)
CONF
cat > /etc/xdg/autostart/escritorio-mac.desktop <<'CONF'
[Desktop Entry]
Type=Application
Name=Escritorio estilo Mac
Comment=Aplica el tema y los widgets la primera vez que se entra en Plasma
Exec=/usr/local/bin/escritorio-mac --auto
OnlyShowIn=KDE;
X-KDE-autostart-phase=2
NoDisplay=true
CONF

verde "Paso 9 terminado. Cierra sesión y vuelve a entrar en Plasma (o ejecuta escritorio-mac --forzar como tu usuario)."
