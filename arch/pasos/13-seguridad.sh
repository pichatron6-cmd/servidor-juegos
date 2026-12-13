#!/usr/bin/env bash
# Paso 13: seguridad básica del sistema.
#  - SSH solo con clave (sin contraseñas ni root), si el administrador ya tiene su clave
#  - Ajustes del núcleo que no molestan y cierran fugas de información
#  - Bloqueo temporal de la cuenta tras varios intentos fallidos (faillock, ya viene en Arch)
source "$(dirname "$0")/../lib.sh"
requiere_root
cargar_config

paso "SSH solo con clave"
CLAVES="$(getent passwd "$ADMIN_USUARIO" | cut -d: -f6)/.ssh/authorized_keys"
grep -q '^Include /etc/ssh/sshd_config.d/\*.conf' /etc/ssh/sshd_config ||
  sed -i '1i Include /etc/ssh/sshd_config.d/*.conf' /etc/ssh/sshd_config
mkdir -p /etc/ssh/sshd_config.d
# AllowGroups wheel dejaría fuera al administrador si no está en wheel: compruébalo antes
SOLO_WHEEL="AllowGroups wheel"
if ! id -nG "$ADMIN_USUARIO" | grep -qw wheel; then
  SOLO_WHEEL=""
  amarillo "$ADMIN_USUARIO no está en el grupo wheel: SSH no se limita a ese grupo para no dejarte fuera."
fi
if [[ "${SSH_SOLO_CLAVE:-si}" == "si" ]] && [[ -s "$CLAVES" ]]; then
  cat > /etc/ssh/sshd_config.d/10-servidor-juegos.conf <<CONF
# Generado por servidor-juegos/arch/pasos/13-seguridad.sh
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
MaxAuthTries 3
${SOLO_WHEEL}
CONF
  sshd -t || { rm -f /etc/ssh/sshd_config.d/10-servidor-juegos.conf; fallo "La configuración de SSH no es válida; no se ha cambiado nada."; }
  systemctl reload sshd
  verde "SSH: solo con clave y solo para cuentas con sudo (grupo wheel)."
  amarillo "No cierres esta sesión hasta comprobar en otra ventana que entras: ssh $ADMIN_USUARIO@$SERVIDOR_NOMBRE"
else
  rm -f /etc/ssh/sshd_config.d/10-servidor-juegos.conf
  systemctl reload sshd 2>/dev/null || true
  amarillo "SSH sigue admitiendo contraseña: $ADMIN_USUARIO no tiene clave en $CLAVES (o SSH_SOLO_CLAVE=no)."
  cat <<TEXTO
Para entrar con clave desde Windows (PowerShell):
  ssh-keygen -t ed25519
  type \$env:USERPROFILE\\.ssh\\id_ed25519.pub | ssh $ADMIN_USUARIO@$SERVIDOR_NOMBRE "mkdir -p ~/.ssh && cat >> ~/.ssh/authorized_keys"
Desde Linux o macOS: ssh-copy-id $ADMIN_USUARIO@$SERVIDOR_NOMBRE
Después, vuelve a ejecutar: sudo ./instalar.sh 13
TEXTO
fi

paso "Ajustes de seguridad del núcleo"
cat > /etc/sysctl.d/90-seguridad.conf <<'CONF'
# Generado por servidor-juegos/arch/pasos/13-seguridad.sh
# Ocultar direcciones del núcleo y el registro del sistema a usuarios normales
kernel.kptr_restrict = 2
kernel.dmesg_restrict = 1
# Sin redirecciones ICMP ni rutas de origen (el servidor no es un router)
net.ipv4.conf.all.accept_redirects = 0
net.ipv4.conf.default.accept_redirects = 0
net.ipv6.conf.all.accept_redirects = 0
net.ipv6.conf.default.accept_redirects = 0
net.ipv4.conf.all.send_redirects = 0
net.ipv4.conf.all.accept_source_route = 0
net.ipv6.conf.all.accept_source_route = 0
# Protección contra inundaciones SYN
net.ipv4.tcp_syncookies = 1
# Enlaces y archivos protegidos en carpetas compartidas (/tmp)
fs.protected_symlinks = 1
fs.protected_hardlinks = 1
fs.protected_fifos = 2
fs.protected_regular = 2
CONF
sysctl -q --system

paso "Partición de arranque solo para root"
# archinstall monta /boot (FAT) legible por todos; bootctl avisa en cada arranque de
# que la semilla aleatoria del cargador queda expuesta. Se monta con permisos 700/600.
if [[ "$(findmnt -no FSTYPE /boot 2>/dev/null)" == vfat ]] &&
   grep -qE '^[^#]*[[:space:]]/boot[[:space:]]+vfat[[:space:]].*fmask=0022' /etc/fstab; then
  cp /etc/fstab /etc/fstab.antes-paso13
  sed -i -E '/^[^#]*[[:space:]]\/boot[[:space:]]+vfat[[:space:]]/ s/fmask=0022/fmask=0077/; /^[^#]*[[:space:]]\/boot[[:space:]]+vfat[[:space:]]/ s/dmask=0022/dmask=0077/' /etc/fstab
  systemctl daemon-reload
  if umount /boot && mount /boot; then
    echo "/boot ya solo lo puede leer root."
  else
    cp /etc/fstab.antes-paso13 /etc/fstab
    systemctl daemon-reload
    mountpoint -q /boot || mount /boot
    amarillo "No se pudo volver a montar /boot; se deja como estaba."
  fi
fi

paso "Bloqueo tras intentos fallidos"
# faillock ya está activo en Arch (pam); por defecto 3 fallos bloquean 10 min. Aquí, 5.
if [[ -f /etc/security/faillock.conf ]]; then
  sed -i -E 's/^#? *deny *=.*/deny = 5/; s/^#? *unlock_time *=.*/unlock_time = 600/' /etc/security/faillock.conf
  echo "5 intentos fallidos bloquean la cuenta 10 min. Desbloquear: sudo faillock --user <cuenta> --reset"
fi

verde "Paso 13 terminado."
