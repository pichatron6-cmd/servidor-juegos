#!/usr/bin/env bash
# Paso 2: pool de juegos en btrfs con los discos de DISCOS_JUEGOS.
#  - 2 discos o más: RAID1 (cada archivo en dos discos; si uno se rompe, no se pierde nada)
#  - 1 disco: sin RAID (si el disco se rompe, solo quedan las copias del paso 8)
#  - ninguno: subvolumen @juegos en el disco del sistema (para probar o PCs con un solo disco)
# Si ya existe un sistema de archivos con la etiqueta "juegos", no formatea nada.
#
# Después, los discos extra de DISCOS_INTERNOS y DISCOS_EXTERNOS: cada uno va
# por separado (sin RAID) en /srv/discos/<nombre>, con sus juegos en roms/<consola>/.
# RomM y la app los ven todos juntos en /srv/biblioteca (mergerfs), pero si un
# disco se rompe o se desconecta solo faltan sus juegos. Los externos se montan
# solos al enchufarlos. Ver arch/guias/discos-y-google-drive.md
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

# ---------------------------------------------------------------------------
# Discos extra
# ---------------------------------------------------------------------------
read -r -a internos <<< "${DISCOS_INTERNOS:-}"
read -r -a externos <<< "${DISCOS_EXTERNOS:-}"
if (( ${#internos[@]} + ${#externos[@]} == 0 )) && [[ -z "$(discos_extra)" ]]; then
  verde "Paso 2 terminado (sin discos extra: DISCOS_INTERNOS y DISCOS_EXTERNOS vacíos)."
  exit 0
fi

instalar mergerfs 2>/dev/null || true
instalar fuse3 exfatprogs ntfs-3g
install -m 700 -d /etc/sidape
touch "$DISCOS_CONF"
# El grupo hace falta ya para los permisos de los discos ntfs y exfat (el paso 3 lo completa)
getent group jugadores >/dev/null || groupadd jugadores

# Sistema de archivos que hay en un dispositivo (vacío si no tiene)
fs_de() { blkid -s TYPE -o value "$1" 2>/dev/null || true; }

opciones_montaje() {  # tipo fs
  local tipo=$1 fs=$2 o
  case "$fs" in
    btrfs) o="noatime,compress=zstd:1" ;;
    ext4|xfs) o="noatime" ;;
    ntfs|ntfs3) o="noatime,uid=$CONTENEDOR_UID,gid=$(getent group jugadores | cut -d: -f3),umask=002,windows_names" ;;
    exfat) o="noatime,uid=$CONTENEDOR_UID,gid=$(getent group jugadores | cut -d: -f3),umask=002" ;;
    *) fallo "No sé montar discos con $fs (vale btrfs, ext4, xfs, ntfs o exfat)" ;;
  esac
  # nofail: el servidor arranca aunque el disco no esté; los externos no esperan por él
  o+=",nofail"
  [[ $tipo == externo ]] && o+=",x-systemd.device-timeout=5s"
  echo "$o"
}

preparar_disco() {  # tipo nombre=/dev/disk/by-id/...
  local tipo=$1 entrada=$2 nombre dev fs uuid respuesta formato particion
  nombre=${entrada%%=*}; dev=${entrada#*=}
  [[ "$entrada" == *=* && "$nombre" =~ ^[a-z0-9][a-z0-9-]{0,30}$ ]] ||
    fallo "\"$entrada\" no vale: usa nombre=/dev/disk/by-id/... con el nombre en minúsculas, sin espacios (por ejemplo externo1=/dev/disk/by-id/usb-...)"

  if grep -qE "^${nombre}[[:space:]]" "$DISCOS_CONF"; then
    echo "Disco $nombre: ya preparado."
    return
  fi
  if [[ ! -b "$dev" ]]; then
    [[ $tipo == externo ]] && { amarillo "Disco $nombre: no está conectado ($dev). Conéctalo y repite el paso 2."; return; }
    fallo "No existe el disco $dev ($nombre)"
  fi
  real=$(readlink -f "$dev")
  if findmnt -rno SOURCE | grep -q "^$real"; then fallo "$dev ($real) está montado; ¿es el disco del sistema o uno del pool?"; fi

  paso "Disco $tipo: $nombre"
  lsblk -o NAME,SIZE,MODEL,SERIAL,FSTYPE,LABEL "$dev"
  fs=$(fs_de "$dev")
  # Disco entero con una partición que ya tiene datos: usar esa partición
  if [[ -z "$fs" ]]; then
    particion=$(lsblk -lnpo NAME,FSTYPE "$dev" | awk 'NR>1 && $2!="" {print $1; exit}')
    if [[ -n "$particion" ]]; then dev=$particion; fs=$(fs_de "$dev"); fi
  fi

  if [[ -n "$fs" ]]; then
    echo "Tiene $fs en $dev."
    read -r -p "¿Usarlo como está, sin borrar nada (U), o BORRARLO y empezar de cero (escribe BORRAR)? [U/BORRAR] " respuesta
  else
    echo "No tiene sistema de archivos."
    read -r -p "Escribe BORRAR para formatearlo: " respuesta
    [[ "$respuesta" == "BORRAR" ]] || { amarillo "Disco $nombre: saltado."; return; }
  fi

  if [[ -n "$fs" && ! "$respuesta" =~ ^([uU]|BORRAR)?$ ]]; then
    amarillo "Disco $nombre: saltado."
    return
  fi
  if [[ "$respuesta" == "BORRAR" ]]; then
    dev=$(readlink -f "${entrada#*=}")
    formato=btrfs
    [[ $tipo == externo ]] && formato=${FORMATO_EXTERNOS:-btrfs}
    wipefs -a "$dev"
    case "$formato" in
      btrfs) mkfs.btrfs -f -L "$nombre" -d single -m dup "$dev" ;;
      exfat) mkfs.exfat -L "${nombre:0:11}" "$dev" ;;
      ext4) mkfs.ext4 -F -L "${nombre:0:16}" "$dev" ;;
      *) fallo "FORMATO_EXTERNOS=$formato no vale: btrfs, exfat o ext4" ;;
    esac
    udevadm settle
    fs=$formato
  fi
  uuid=$(blkid -s UUID -o value "$dev")
  [[ -n "$uuid" ]] || fallo "No encuentro el UUID de $dev"
  [[ "$fs" == ntfs ]] && fs=ntfs3   # el controlador del núcleo, más rápido que ntfs-3g
  echo "$nombre $tipo $uuid $fs" >> "$DISCOS_CONF"
}

for e in "${internos[@]}"; do preparar_disco interno "$e"; done
for e in "${externos[@]}"; do preparar_disco externo "$e"; done

paso "Montaje de los discos extra en $DISCOS_DIR"
mkdir -p "$DISCOS_DIR"
rm -f /etc/udev/rules.d/90-sidape-discos.rules
while read -r nombre tipo uuid fs; do
  punto="$DISCOS_DIR/$nombre"
  if [[ ! -d "$punto" ]]; then
    mkdir -p "$punto"
    # Con el disco sin montar, nadie puede escribir en la carpeta (que es del SSD)
    chattr +i "$punto" 2>/dev/null || true
  fi
  sed -i "\#[[:space:]]${punto}[[:space:]]#d" /etc/fstab
  echo "UUID=$uuid $punto $fs $(opciones_montaje "$tipo" "$fs") 0 0" >> /etc/fstab
  if [[ $tipo == externo ]]; then
    # Al enchufarlo, systemd lo monta solo (y lo desmonta si se desconecta)
    echo "ENV{ID_FS_UUID}==\"$uuid\", ENV{SYSTEMD_WANTS}+=\"$(systemd-escape -p --suffix=mount "$punto")\"" >> /etc/udev/rules.d/90-sidape-discos.rules
  fi
done < <(discos_extra)
systemctl daemon-reload
udevadm control --reload
while read -r nombre tipo _ _; do
  punto="$DISCOS_DIR/$nombre"
  mountpoint -q "$punto" || mount "$punto" 2>/dev/null ||
    { [[ $tipo == externo ]] && amarillo "$nombre no está conectado: se montará solo al enchufarlo." || fallo "No se pudo montar $nombre en $punto"; }
  if mountpoint -q "$punto"; then
    for c in $CONSOLAS; do mkdir -p "$punto/roms/$c"; done
  fi
done < <(discos_extra)

paso "mergerfs: todos los discos juntos en $UNION_DIR"
if ! command -v mergerfs >/dev/null; then
  # mergerfs no está en los repositorios oficiales: binario estático de su autor
  arq=$(uname -m); [[ $arq == x86_64 ]] && arq=amd64; [[ $arq == aarch64 ]] && arq=arm64
  url=$(curl -fsSL https://api.github.com/repos/trapexit/mergerfs/releases/latest |
    grep -oE "https://[^\"]*mergerfs-static-linux_${arq}\.tar\.gz" | head -1)
  [[ -n "$url" ]] || fallo "No encuentro mergerfs para descargar. Instálalo a mano (paru -S mergerfs) y repite el paso 2."
  tmp=$(mktemp -d)
  curl -fsSL "$url" | tar -xz -C "$tmp"
  find "$tmp" -type f -name 'mergerfs*' -perm -u+x -exec install -m 755 -t /usr/local/bin {} +
  rm -rf "$tmp"
fi
mergerfs --version 2>&1 | head -1

cat > /usr/local/bin/sidape-biblioteca <<SCRIPT
#!/usr/bin/env bash
# Monta la vista conjunta de la biblioteca (lo usa biblioteca-mergerfs.service).
# Los juegos nuevos van al disco interno con más espacio libre; los externos
# solo se leen y se borran (NC), para que no se queden juegos a medias al quitarlos.
set -euo pipefail
ramas="$JUEGOS_DIR/biblioteca"
while read -r nombre tipo _ _; do
  [[ -z "\$nombre" || "\$nombre" == \#* ]] && continue
  punto="$DISCOS_DIR/\$nombre"
  if [[ \$tipo == externo ]]; then
    ramas+=":\$punto=NC"
  elif mountpoint -q "\$punto"; then
    ramas+=":\$punto"
  else
    echo "Aviso: el disco interno \$nombre no está montado; se queda fuera de la biblioteca" >&2
  fi
done < "$DISCOS_CONF"
mkdir -p "$UNION_DIR"
exec mergerfs "\$ramas" "$UNION_DIR" -o allow_other,cache.files=off,dropcacheonclose=true,category.create=mfs,moveonenospc=true,minfreespace=20G,func.getattr=newest,fsname=biblioteca
SCRIPT
chmod 755 /usr/local/bin/sidape-biblioteca

cat > /etc/systemd/system/biblioteca-mergerfs.service <<UNIT
[Unit]
Description=Biblioteca de juegos: todos los discos juntos en $UNION_DIR
RequiresMountsFor=$JUEGOS_DIR
After=local-fs.target
Before=docker.service smb.service

[Service]
Type=forking
ExecStart=/usr/local/bin/sidape-biblioteca
ExecStop=/usr/bin/fusermount3 -uz $UNION_DIR
Restart=on-failure
RestartSec=10

[Install]
WantedBy=multi-user.target
UNIT
mkdir -p "$UNION_DIR"
systemctl daemon-reload
systemctl enable biblioteca-mergerfs.service
systemctl restart biblioteca-mergerfs.service
mountpoint -q "$UNION_DIR" || fallo "No se montó $UNION_DIR (journalctl -u biblioteca-mergerfs)"

cat > /usr/local/bin/sidape-discos <<SCRIPT
#!/usr/bin/env bash
# Discos de juegos extra.
#   sidape-discos               lista los discos, si están montados y su espacio
#   sudo sidape-discos quitar X desmonta el disco X para desconectarlo sin riesgo
set -euo pipefail
case "\${1:-lista}" in
  lista)
    printf '%-14s %-8s %-8s %s\n' DISCO TIPO ESTADO ESPACIO
    printf '%-14s %-8s %-8s %s\n' pool interno montado "\$(df -h --output=used,size "$JUEGOS_DIR" | tail -1 | awk '{print \$1" de "\$2}')"
    while read -r nombre tipo _ _; do
      [[ -z "\$nombre" || "\$nombre" == \#* ]] && continue
      p="$DISCOS_DIR/\$nombre"
      if mountpoint -q "\$p"; then
        printf '%-14s %-8s %-8s %s\n' "\$nombre" "\$tipo" montado "\$(df -h --output=used,size "\$p" | tail -1 | awk '{print \$1" de "\$2}')"
      else
        printf '%-14s %-8s %-8s\n' "\$nombre" "\$tipo" "no está"
      fi
    done < "$DISCOS_CONF"
    ;;
  quitar)
    [[ \$EUID -eq 0 ]] || { echo "Ejecuta con sudo"; exit 1; }
    p="$DISCOS_DIR/\${2:?Falta el nombre del disco}"
    mountpoint -q "\$p" || { echo "\$p no está montado: ya lo puedes desconectar."; exit 0; }
    sync
    systemctl stop "\$(systemd-escape -p --suffix=mount "\$p")"
    echo "Listo: ya puedes desconectar \${2}. Sus juegos dejan de verse hasta que lo vuelvas a enchufar."
    ;;
  *) sed -n '2,4p' "\$0"; exit 1 ;;
esac
SCRIPT
chmod 755 /usr/local/bin/sidape-discos
sidape-discos lista
amarillo "Si RomM o Samba ya estaban instalados, repite los pasos 4, 5 y 7 para que usen $UNION_DIR."
verde "Paso 2 terminado."
