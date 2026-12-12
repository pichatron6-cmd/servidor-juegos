#!/usr/bin/env bash
# Paso 2: pool de juegos en btrfs RAID1 con los discos de DISCOS_JUEGOS.
# Si ya existe un sistema de archivos con la etiqueta "juegos", no formatea nada.
source "$(dirname "$0")/../lib.sh"
requiere_root
cargar_config

ETIQUETA=juegos

if blkid -L "$ETIQUETA" >/dev/null 2>&1; then
  amarillo "Ya existe un pool con la etiqueta '$ETIQUETA' ($(blkid -L "$ETIQUETA")); no se formatea."
else
  read -r -a discos <<< "$DISCOS_JUEGOS"
  (( ${#discos[@]} >= 2 )) || fallo "RAID1 necesita al menos 2 discos en DISCOS_JUEGOS"
  for d in "${discos[@]}"; do
    [[ -b "$d" ]] || fallo "No existe el disco $d"
    real=$(readlink -f "$d")
    if findmnt -rno SOURCE | grep -q "^$real"; then fallo "$d ($real) está montado; ¿es el disco del sistema?"; fi
  done

  paso "Discos que se van a BORRAR"
  lsblk -o NAME,SIZE,MODEL,SERIAL,FSTYPE,MOUNTPOINTS "${discos[@]}"
  echo
  rojo "Todo lo que hay en esos discos se perderá."
  read -r -p "Escribe BORRAR para continuar: " respuesta
  [[ "$respuesta" == "BORRAR" ]] || fallo "Cancelado"

  paso "Creando btrfs RAID1"
  wipefs -a "${discos[@]}"
  mkfs.btrfs -f -L "$ETIQUETA" -d raid1 -m raid1 "${discos[@]}"
  udevadm settle
fi

paso "Montaje permanente en $JUEGOS_DIR"
mkdir -p "$JUEGOS_DIR"
UUID=$(blkid -s UUID -o value "$(blkid -L "$ETIQUETA")")
if ! grep -q "UUID=$UUID" /etc/fstab; then
  echo "UUID=$UUID $JUEGOS_DIR btrfs noatime,compress=zstd:1,nofail 0 0" >> /etc/fstab
fi
systemctl daemon-reload
mountpoint -q "$JUEGOS_DIR" || mount "$JUEGOS_DIR"

paso "Subvolúmenes (permiten fotos instantáneas por separado)"
for sv in biblioteca bios partidas personal; do
  if [[ ! -d "$JUEGOS_DIR/$sv" ]]; then
    btrfs subvolume create "$JUEGOS_DIR/$sv"
  fi
done
mkdir -p "$JUEGOS_DIR/.snapshots"

btrfs filesystem usage -T "$JUEGOS_DIR" | head -20
verde "Paso 2 terminado."
