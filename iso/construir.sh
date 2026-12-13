#!/usr/bin/env bash
# Construye la ISO de SRPS3: el ISO en vivo de Arch (perfil "releng" de archiso)
# con la marca SRPS3, este repositorio dentro y el instalador srps3-instalar,
# que se abre solo al arrancar el pendrive.
#
# Se ejecuta como root en Arch Linux (o en el contenedor archlinux de la CI):
#   sudo pacman -S --needed archiso git
#   sudo iso/construir.sh            deja la ISO en iso/salida/
#   sudo iso/construir.sh 2026.12    con esa versión en el nombre
set -euo pipefail

ISO_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$ISO_DIR/.." && pwd)"
VERSION=${1:-$(date +%Y.%m.%d)}
TRABAJO=${TRABAJO:-/tmp/srps3-trabajo}
SALIDA=${SALIDA:-$ISO_DIR/salida}
PERFIL=$TRABAJO/perfil

[[ $EUID -eq 0 ]] || { echo "Ejecuta con sudo: sudo $0"; exit 1; }
[[ -d /usr/share/archiso/configs/releng ]] || { echo "Falta archiso: sudo pacman -S archiso"; exit 1; }

echo "==> Perfil base (releng de archiso)"
rm -rf "$TRABAJO"
mkdir -p "$TRABAJO" "$SALIDA"
cp -a /usr/share/archiso/configs/releng "$PERFIL"

echo "==> Marca SRPS3"
sed -i \
  -e 's/^iso_name=.*/iso_name="srps3"/' \
  -e 's/^iso_label=.*/iso_label="SRPS3_'"${VERSION//./}"'"/' \
  -e 's/^iso_publisher=.*/iso_publisher="SRPS3"/' \
  -e 's/^iso_application=.*/iso_application="SRPS3: instalador del servidor de juegos"/' \
  -e 's/^iso_version=.*/iso_version="'"$VERSION"'"/' \
  "$PERFIL/profiledef.sh"
# Menús de arranque (UEFI y BIOS): "Arch Linux install medium" pasa a "SRPS3"
grep -rlZ 'Arch Linux' "$PERFIL/efiboot" "$PERFIL/syslinux" "$PERFIL/grub" 2>/dev/null |
  xargs -0 -r sed -i -e 's/Arch Linux install medium/SRPS3 - instalar/g' -e 's/Arch Linux/SRPS3 (Arch Linux)/g'

echo "==> Paquetes extra del ISO en vivo"
grep -v '^\s*#' "$ISO_DIR/perfil/paquetes.extra" | grep -v '^\s*$' >> "$PERFIL/packages.x86_64"
sort -u -o "$PERFIL/packages.x86_64" "$PERFIL/packages.x86_64"

echo "==> Archivos propios (instalador, bienvenida)"
cp -a "$ISO_DIR/perfil/airootfs/." "$PERFIL/airootfs/"
cat >> "$PERFIL/profiledef.sh" <<'PERMISOS'
file_permissions["/usr/local/bin/srps3-instalar"]="0:0:755"
PERMISOS
# Al entrar como root en la primera consola se abre el instalador
cat >> "$PERFIL/airootfs/root/.zlogin" <<'ZLOGIN'

# SRPS3: abrir el instalador en la primera consola (en las demás, Alt+F2..., queda la terminal)
if [[ $(tty) == /dev/tty1 && ! -e /tmp/srps3-no-abrir ]]; then
  touch /tmp/srps3-no-abrir
  srps3-instalar
fi
ZLOGIN

echo "==> Este repositorio dentro del ISO (/opt/srps3/servidor-juegos)"
mkdir -p "$PERFIL/airootfs/opt/srps3"
# Un clon de lo que está en git (sin config.env, claves ni compilaciones), con su
# .git apuntando a GitHub: así en el sistema instalado sirve "git pull" (con token)
git config --global --add safe.directory '*' 2>/dev/null || true
DESTINO=$PERFIL/airootfs/opt/srps3/servidor-juegos
git clone -q --depth 1 "file://$REPO" "$DESTINO"
git -C "$DESTINO" remote set-url origin https://github.com/pichatron6-cmd/servidor-juegos.git
git -C "$REPO" rev-parse --short HEAD > "$PERFIL/airootfs/opt/srps3/version-git"
# mkarchiso copia airootfs sin conservar permisos: los ejecutables de git se
# declaran uno a uno en file_permissions (si no, instalar.sh y los pasos quedan sin +x)
git -C "$REPO" ls-files -s | awk '$1=="100755"{print $4}' | while read -r f; do
  printf 'file_permissions["/opt/srps3/servidor-juegos/%s"]="0:0:755"\n' "$f"
done >> "$PERFIL/profiledef.sh"
echo "$VERSION" > "$PERFIL/airootfs/opt/srps3/version"

echo "==> mkarchiso (tarda un rato)"
mkarchiso -v -w "$TRABAJO/w" -o "$SALIDA" "$PERFIL"
rm -rf "$TRABAJO"
cd "$SALIDA"
for f in srps3-*.iso; do sha256sum "$f" > "$f.sha256"; done
ls -lh "$SALIDA"
echo "==> Listo. Para grabarla en un pendrive: iso/README.md"
