#!/usr/bin/env bash
# Instala y configura el servidor de juegos en un Arch recién instalado con archinstall.
#   sudo ./instalar.sh          ejecuta todos los pasos en orden
#   sudo ./instalar.sh 4        ejecuta solo el paso 4
#   sudo ./instalar.sh 3 7      ejecuta los pasos 3 a 7
# Todos los pasos se pueden repetir sin romper nada.
source "$(dirname "$0")/lib.sh"
requiere_root
cargar_config

mapfile -t PASOS < <(find "$RAIZ/pasos" -name '[0-9][0-9]-*.sh' | sort)
desde=${1:-1}
hasta=${2:-${1:-${#PASOS[@]}}}
[[ $# -eq 0 ]] && hasta=${#PASOS[@]}

for script in "${PASOS[@]}"; do
  n=$((10#$(basename "$script" | cut -c1-2)))
  (( n >= desde && n <= hasta )) || continue
  echo
  verde "################ $(basename "$script") ################"
  bash "$script"
done

echo
verde "Listo. Siguientes pasos en arch/README.md, apartado Después de instalar: cuenta de admin en RomM, claves de metadatos y la primera invitación."
