#!/usr/bin/env bash
# Instala Arch en el disco de sistema de la VM de pruebas (se ejecuta como root en el ISO en vivo).
# Deja lo mismo que archinstall en el servidor real: btrfs con subvolúmenes, linux-lts,
# usuario "admin" con sudo y SSH. Sin escritorio: para probar los scripts no hace falta.
#   bash instalar-arch.sh <contraseña-de-admin> "<clave pública ssh>"
set -euo pipefail
CLAVE_ADMIN=${1:?falta la contraseña de admin}
CLAVE_SSH=${2:?falta la clave pública}

# El disco de sistema es el único de 60 GiB; los de juegos (30 GiB) no se tocan.
mapfile -t candidatos < <(lsblk -dbno NAME,SIZE,TYPE | awk '$3=="disk" && $2==64424509440 {print "/dev/"$1}')
[[ ${#candidatos[@]} -eq 1 ]] || { echo "Esperaba un solo disco de 60 GiB y hay: ${candidatos[*]:-ninguno}"; lsblk; exit 1; }
DISCO=${candidatos[0]}
echo "==> Disco de sistema: $DISCO"
lsblk "$DISCO"

timedatectl set-ntp true

echo "==> Particiones: EFI 1 GiB + btrfs"
wipefs -af "$DISCO"
sgdisk -Z "$DISCO"
sgdisk -n1:0:+1G -t1:ef00 -c1:EFI -n2:0:0 -t2:8300 -c2:arch "$DISCO"
udevadm settle
P1=$(lsblk -lnpo NAME "$DISCO" | sed -n 2p)
P2=$(lsblk -lnpo NAME "$DISCO" | sed -n 3p)
mkfs.fat -F32 -n EFI "$P1"
mkfs.btrfs -f -L arch "$P2"

echo "==> Subvolúmenes como los de archinstall"
mount "$P2" /mnt
for sv in @ @home @log @pkg; do btrfs subvolume create "/mnt/$sv"; done
umount /mnt
OPC=noatime,compress=zstd
mount -o "$OPC,subvol=@" "$P2" /mnt
mkdir -p /mnt/{boot,home,var/log,var/cache/pacman/pkg}
mount -o "$OPC,subvol=@home" "$P2" /mnt/home
mount -o "$OPC,subvol=@log" "$P2" /mnt/var/log
mount -o "$OPC,subvol=@pkg" "$P2" /mnt/var/cache/pacman/pkg
mount "$P1" /mnt/boot

echo "==> pacstrap"
pacstrap -K /mnt base linux-lts btrfs-progs sudo openssh networkmanager hyperv nano vim git man-db
genfstab -U /mnt >> /mnt/etc/fstab

UUID_RAIZ=$(blkid -s UUID -o value "$P2")
arch-chroot /mnt /bin/bash -s -- "$CLAVE_ADMIN" "$CLAVE_SSH" "$UUID_RAIZ" <<'CHROOT'
set -euo pipefail
CLAVE_ADMIN=$1; CLAVE_SSH=$2; UUID_RAIZ=$3
ln -sf /usr/share/zoneinfo/Europe/Madrid /etc/localtime
hwclock --systohc
sed -i 's/^#es_ES.UTF-8/es_ES.UTF-8/; s/^#en_US.UTF-8/en_US.UTF-8/' /etc/locale.gen
locale-gen
echo LANG=es_ES.UTF-8 > /etc/locale.conf
echo KEYMAP=es > /etc/vconsole.conf
echo archvm > /etc/hostname

bootctl install
cat > /boot/loader/loader.conf <<EOF
default arch-lts.conf
timeout 2
EOF
cat > /boot/loader/entries/arch-lts.conf <<EOF
title   Arch Linux (linux-lts)
linux   /vmlinuz-linux-lts
initrd  /initramfs-linux-lts.img
options root=UUID=$UUID_RAIZ rootflags=subvol=@ rw
EOF

useradd -m -G wheel -s /bin/bash admin
echo "admin:$CLAVE_ADMIN" | chpasswd
passwd -l root
# Solo en la VM: sudo sin contraseña para poder lanzar los pasos por SSH.
echo 'admin ALL=(ALL:ALL) NOPASSWD: ALL' > /etc/sudoers.d/10-admin-vm
chmod 440 /etc/sudoers.d/10-admin-vm
install -d -m 700 -o admin -g admin /home/admin/.ssh
echo "$CLAVE_SSH" > /home/admin/.ssh/authorized_keys
chown admin:admin /home/admin/.ssh/authorized_keys
chmod 600 /home/admin/.ssh/authorized_keys

systemctl enable NetworkManager sshd
# Servicios de integración de Hyper-V (la IP de la VM se ve desde Windows)
for s in hv_kvp_daemon hv_vss_daemon; do systemctl enable "$s" 2>/dev/null || true; done
CHROOT

umount -R /mnt
echo "==> Arch instalado en $DISCO"
