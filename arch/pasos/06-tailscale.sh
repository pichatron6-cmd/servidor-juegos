#!/usr/bin/env bash
# Paso 6: Tailscale en el servidor, con la etiqueta tag:servidor.
# Antes: pega arch/tailscale-acl.hujson en https://login.tailscale.com/admin/acls
source "$(dirname "$0")/../lib.sh"
requiere_root
cargar_config

instalar tailscale
systemctl enable --now tailscaled

amarillo "Antes de seguir, pega la política de acceso de arch/tailscale-acl.hujson en"
amarillo "https://login.tailscale.com/admin/acls (define tag:servidor y tag:amigos)."
if confirmar "¿Ya está guardada la política?"; then
  tailscale up --ssh --hostname="$SERVIDOR_NOMBRE" --advertise-tags=tag:servidor
else
  amarillo "Conectando sin etiqueta. Cuando guardes la política, ejecuta:"
  amarillo "  sudo tailscale up --ssh --hostname=$SERVIDOR_NOMBRE --advertise-tags=tag:servidor"
  tailscale up --ssh --hostname="$SERVIDOR_NOMBRE"
fi

tailscale status | head -5
echo
verde "Paso 6 terminado. Activa MagicDNS en https://login.tailscale.com/admin/dns"
echo "Los dispositivos con etiqueta no caducan, así que el servidor no se desconectará a los 180 días."
