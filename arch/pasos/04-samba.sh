#!/usr/bin/env bash
# Paso 4: carpetas compartidas por Samba y cortafuegos.
source "$(dirname "$0")/../lib.sh"
requiere_root
cargar_config

BIBLIOTECA_DIR=$(biblioteca_dir)

paso "Configuración de Samba"
[[ -f /etc/samba/smb.conf && ! -f /etc/samba/smb.conf.original ]] && cp /etc/samba/smb.conf /etc/samba/smb.conf.original
mkdir -p /etc/samba
cat > /etc/samba/smb.conf <<CONF
# Generado por sidape/arch/pasos/04-samba.sh
[global]
   workgroup = WORKGROUP
   server string = Servidor de juegos
   netbios name = ${SERVIDOR_NOMBRE}
   server min protocol = SMB2
   map to guest = never
   # Solo la red de casa y Tailscale (100.64.0.0/10)
   hosts allow = 127.0.0.1 ${RED_LOCAL} 100.64.0.0/10
   hosts deny = 0.0.0.0/0
   # Archivos grandes: mejor rendimiento
   use sendfile = yes
   aio read size = 1
   aio write size = 1

[biblioteca]
   comment = Juegos de todos, por consola (todos los discos juntos)
   path = ${BIBLIOTECA_DIR}
   valid users = @jugadores
   read only = no
   force group = jugadores
   create mask = 0664
   directory mask = 2775

[bios]
   comment = BIOS y firmware de vuestras consolas
   path = ${JUEGOS_DIR}/bios
   valid users = @jugadores
   read only = yes
   write list = ${ADMIN_USUARIO}

[partidas]
   comment = Partidas guardadas
   path = ${JUEGOS_DIR}/partidas
   valid users = @jugadores
   read only = no
   force group = jugadores
   create mask = 0660
   directory mask = 2770

[personal]
   comment = Carpeta privada de cada persona
   path = ${JUEGOS_DIR}/personal/%U
   valid users = %U
   read only = no
   create mask = 0600
   directory mask = 0700
CONF

# Una carpeta compartida por cada disco extra, para ver qué hay en cada uno
while read -r nombre tipo _ _; do
  cat >> /etc/samba/smb.conf <<CONF

[disco-${nombre}]
   comment = Disco ${tipo} ${nombre}
   path = ${DISCOS_DIR}/${nombre}
   valid users = @jugadores
   read only = no
   force group = jugadores
   create mask = 0664
   directory mask = 2775
CONF
done < <(discos_extra)

if [[ "${GDRIVE:-no}" == si && "${GDRIVE_MONTAR:-si}" == si ]]; then
  cat >> /etc/samba/smb.conf <<CONF

[google-drive]
   comment = Google Drive (paso 17)
   path = ${GDRIVE_DIR}
   valid users = @jugadores
   read only = no
   force group = jugadores
   create mask = 0664
   directory mask = 2775
CONF
fi
testparm -s >/dev/null

paso "Contraseñas de red (Samba) de cada persona"
for p in $ADMIN_USUARIO $PERSONAS; do
  if pdbedit -L 2>/dev/null | cut -d: -f1 | grep -qx "$p"; then
    echo "$p ya tiene contraseña de Samba (cámbiala con: sudo smbpasswd $p)"
  else
    echo "Contraseña de red para $p:"
    smbpasswd -a "$p"
  fi
done

# Samba tampoco arranca sin el pool montado (no compartir carpetas vacías del SSD)
mkdir -p /etc/systemd/system/smb.service.d
cat > /etc/systemd/system/smb.service.d/juegos.conf <<CONF
[Unit]
RequiresMountsFor=$JUEGOS_DIR
CONF
if [[ -n "$(discos_extra)" ]]; then
  printf 'Requires=biblioteca-mergerfs.service\nAfter=biblioteca-mergerfs.service\n' >> /etc/systemd/system/smb.service.d/juegos.conf
fi
systemctl daemon-reload
systemctl enable --now smb nmb

paso "Cortafuegos (ufw)"
ufw default deny incoming
ufw default allow outgoing
ufw allow from "$RED_LOCAL" to any port 22 proto tcp comment 'SSH casa'
ufw allow from "$RED_LOCAL" to any port 445 proto tcp comment 'Samba casa'
ufw allow from "$RED_LOCAL" to any port 137:138 proto udp comment 'NetBIOS casa'
ufw allow from "$RED_LOCAL" to any port 139 proto tcp comment 'NetBIOS casa'
ufw allow in on tailscale0 comment 'Tailscale (las reglas de acceso las pone la consola de Tailscale)'
ufw --force enable
systemctl enable ufw
ufw status verbose

amarillo "Nota: los puertos que publica Docker (Caddy, 80) no pasan por ufw. No abras ningún puerto en el router."
verde "Paso 4 terminado. Prueba desde Windows: \\\\$SERVIDOR_NOMBRE\\biblioteca"
