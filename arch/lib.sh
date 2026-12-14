# shellcheck shell=bash disable=SC2034
# Funciones comunes de los pasos de instalación. Se carga con "source".
set -euo pipefail

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$RAIZ/.." && pwd)"

verde() { printf '\033[1;32m%s\033[0m\n' "$*"; }
amarillo() { printf '\033[1;33m%s\033[0m\n' "$*"; }
rojo() { printf '\033[1;31m%s\033[0m\n' "$*" >&2; }
paso() { echo; verde "==> $*"; }
fallo() { rojo "ERROR: $*"; exit 1; }

requiere_root() {
  [[ $EUID -eq 0 ]] || fallo "Ejecuta con sudo: sudo $0"
}

cargar_config() {
  [[ -f "$RAIZ/config.env" ]] || fallo "Falta $RAIZ/config.env (copia config.env.ejemplo y ajústalo)"
  # shellcheck source=/dev/null
  source "$RAIZ/config.env"
  : "${SERVIDOR_NOMBRE:?}" "${RED_LOCAL:?}" "${ADMIN_USUARIO:?}" "${PERSONAS:?}" "${JUEGOS_DIR:?}"
  # Servidores de antes del cambio de nombre que aún no pasaron migrar-a-sidape.sh
  if [[ -z "${CODIGO_DIR:-}" && -f /opt/servidor-juegos/stack/.env && ! -e /opt/sidape ]]; then CODIGO_DIR=/opt/servidor-juegos; fi
  : "${CODIGO_DIR:=/opt/sidape}" "${DATOS_DIR:=/srv/romm}"
  : "${CONSOLAS:=psx ps2 ps3 ps4 psp ngc wii wiiu switch nds nintendo-dsi 3ds xbox xbox360 nes snes n64 gba win}"
  id "$ADMIN_USUARIO" >/dev/null 2>&1 || fallo "No existe el usuario $ADMIN_USUARIO (ADMIN_USUARIO en config.env)"
}

confirmar() {
  local respuesta
  read -r -p "$1 [s/N] " respuesta
  [[ "$respuesta" =~ ^[sS]$ ]]
}

instalar() {
  pacman -S --needed --noconfirm "$@"
}

# Añade una línea a un archivo solo si no está ya
linea_unica() {
  local linea="$1" archivo="$2"
  grep -qxF -- "$linea" "$archivo" 2>/dev/null || echo "$linea" >> "$archivo"
}

# UID con el que RomM y el servicio escriben dentro de sus contenedores
CONTENEDOR_UID=1000
