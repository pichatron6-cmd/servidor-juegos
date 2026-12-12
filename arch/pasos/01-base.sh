#!/usr/bin/env bash
# Paso 1: sistema base tras archinstall. Actualiza, instala lo que hace falta,
# activa SSH, pone nombre y hora, y evita que el servidor se duerma.
source "$(dirname "$0")/../lib.sh"
requiere_root
cargar_config

paso "Actualizando el sistema"
pacman -Syu --noconfirm

paso "Instalando paquetes del servidor"
instalar git base-devel openssh btrfs-progs vim htop rsync openssl \
  acl smartmontools flatpak ufw samba docker docker-compose docker-buildx tailscale \
  restic btrbk

paso "Nombre del equipo y zona horaria"
hostnamectl set-hostname "$SERVIDOR_NOMBRE"
timedatectl set-timezone "${ZONA_HORARIA:-Europe/Madrid}"
timedatectl set-ntp true

paso "SSH"
systemctl enable --now sshd

paso "Que el servidor no se duerma nunca"
systemctl mask sleep.target suspend.target hibernate.target hybrid-sleep.target
mkdir -p /etc/systemd/logind.conf.d
cat > /etc/systemd/logind.conf.d/10-servidor.conf <<'CONF'
[Login]
HandleLidSwitch=ignore
HandleSuspendKey=ignore
HandleHibernateKey=ignore
IdleAction=ignore
CONF

paso "Mantenimiento: TRIM semanal del SSD y aviso de discos con SMART"
systemctl enable --now fstrim.timer
systemctl enable --now smartd

# Si en archinstall elegiste snapshots con Snapper, snap-pac hace una foto
# del sistema antes y después de cada actualización.
if [[ -f /etc/snapper/configs/root ]]; then
  paso "Snapper detectado: instalando snap-pac"
  instalar snap-pac
fi

if [[ "${EXTRAS_ESCRITORIO:-si}" == "si" ]]; then
  paso "Extras de escritorio (paru, Steam, mandos)"
  if ! grep -q '^\[multilib\]' /etc/pacman.conf; then
    printf '\n[multilib]\nInclude = /etc/pacman.d/mirrorlist\n' >> /etc/pacman.conf
    pacman -Sy --noconfirm
  fi
  instalar steam
  if ! command -v paru >/dev/null; then
    # makepkg no se puede ejecutar como root: se compila con el usuario admin
    sudo -u "$ADMIN_USUARIO" bash -c 'set -e; d=$(mktemp -d); git clone --depth 1 https://aur.archlinux.org/paru-bin.git "$d/paru-bin"; cd "$d/paru-bin"; makepkg -si --noconfirm'
  fi
  sudo -u "$ADMIN_USUARIO" paru -S --needed --noconfirm game-devices-udev || amarillo "No se pudo instalar game-devices-udev; puedes hacerlo luego con: paru -S game-devices-udev"
fi

verde "Paso 1 terminado."
