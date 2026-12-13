#!/usr/bin/env bash
# Paso 2: pool de juegos en btrfs con los discos de DISCOS_JUEGOS.
#  - 2 discos o más: RAID1 (cada archivo en dos discos; si uno se rompe, no se pierde nada)
#  - 1 disco: sin RAID (si el disco se rompe, solo quedan las copias del paso 8)
#  - ninguno: subvolumen @juegos en el disco del sistema (para probar o PCs con un solo disco)
# Si ya existe un sistema de archivos con la etiqueta "juegos", no formatea nada.
source "$(dirname "$0")/../lib.sh"
requiere_root
cargar_config

ETIQUETA=juegos
read -r -a discos <<< "${DISCOS_JUEGOS:-}"
OPCIONES=noatime,compress=zstd:1,nofail

if blkid -L "$ETIQUETA" >/dev/null 2>&1; then
  amarillo "Ya existe un pool con la etiqueta '$ETIQUETA' ($(blkid -L "$ETIQUETA")); no se formatea."
  UUID=$(blkid -s UUID -o value "$(blkid -L "$ETIQUETA")")
elif (( ${#discos[@]} == 0 )); then
  amarillo "DISCOS_JUEGOS está vacío: los juegos van en el disco del sistema (subvolumen @juegos)."
  amarillo "Cuando tengas discos para juegos, ponlos en DISCOS_JUEGOS y mueve los juegos a mano."
  raiz=$(findmnt -no SOURCE / | sed 's/\[.*\]$//')
  [[ $(findmnt -no FSTYPE /) == btrfs ]] || fallo "El disco del sistema no es btrfs: pon al menos un disco en DISCOS_JUEGOS"
  UUID=$(blkid -s UUID -o value "$raiz")
  tmp=$(mktemp -d)
  mount -o subvolid=5 "$raiz" "$tmp"
  [[ -d "$tmp/@juegos" ]] || btrfs subvolume create "$tmp/@juegos"
  umount "$tmp"; rmdir "$tmp"
  OPCIONES=noatime,compress=zstd:1,subvol=@juegos
else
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

  wipefs -a "${discos[@]}"
  if (( ${#discos[@]} >= 2 )); then
    paso "Creando btrfs RAID1"
    mkfs.btrfs -f -L "$ETIQUETA" -d raid1 -m raid1 "${discos[@]}"
  else
    paso "Creando btrfs en un solo disco (sin RAID)"
    amarillo "Con un solo disco, si se rompe solo quedan las copias del paso 8. Con un segundo disco: btrfs device add y btrfs balance -dconvert=raid1 -mconvert=raid1."
    mkfs.btrfs -f -L "$ETIQUETA" -d single -m dup "${discos[@]}"
  fi
  udevadm settle
  UUID=$(blkid -s UUID -o value "$(blkid -L "$ETIQUETA")")
fi

paso "Montaje permanente en $JUEGOS_DIR"
mkdir -p "$JUEGOS_DIR"
if ! grep -qE "^UUID=${UUID}[[:space:]]+${JUEGOS_DIR}[[:space:]]" /etc/fstab; then
  echo "UUID=$UUID $JUEGOS_DIR btrfs $OPCIONES 0 0" >> /etc/fstab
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
