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

# Discos extra (paso 2): cada uno es un sistema de archivos aparte, montado en
# DISCOS_DIR/<nombre>. La lista de los ya preparados está en DISCOS_CONF, una
# línea por disco: nombre tipo(interno|externo) UUID sistema_de_archivos
DISCOS_DIR=/srv/discos
DISCOS_CONF=/etc/sidape/discos.conf
# Vista conjunta (mergerfs) de la biblioteca del pool y de todos los discos extra:
# es la carpeta que ven RomM, el servicio y la carpeta compartida "biblioteca".
UNION_DIR=/srv/biblioteca
# Google Drive montado con rclone (paso 17)
RCLONE_CONF=/etc/sidape/rclone.conf
GDRIVE_DIR=/srv/nube/google-drive

# Lista los discos extra preparados: "nombre tipo uuid fs" por línea
discos_extra() {
  [[ -f "$DISCOS_CONF" ]] || return 0
  grep -vE '^[[:space:]]*(#|$)' "$DISCOS_CONF"
}

# Carpeta de la biblioteca que ven RomM y el servicio: la vista conjunta si hay
# discos extra; si no, la del pool, como siempre.
biblioteca_dir() {
  if [[ -n "$(discos_extra)" ]]; then echo "$UNION_DIR"; else echo "$JUEGOS_DIR/biblioteca"; fi
}
