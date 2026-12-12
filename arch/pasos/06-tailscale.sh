#!/usr/bin/env bash
# Paso 6: Tailscale en el servidor, con la etiqueta tag:servidor.
# Antes: pega arch/tailscale-acl.hujson en https://login.tailscale.com/admin/acls y pulsa Save.
# Si Tailscale rechaza la etiqueta, explica las causas y conecta sin etiqueta.
source "$(dirname "$0")/../lib.sh"
requiere_root
cargar_config

ETIQUETA=${SERVIDOR_ETIQUETA:-tag:servidor}
ORDEN_ETIQUETA="sudo tailscale up --reset --ssh --hostname=$SERVIDOR_NOMBRE --advertise-tags=$ETIQUETA"

instalar tailscale
systemctl enable --now tailscaled

# Conecta mostrando el enlace de inicio de sesión y guarda la salida para
# poder reconocer el error de la etiqueta.
conectar() {
  local registro
  registro=$(mktemp)
  # --reset: parte de cero, así un intento anterior con etiqueta no estorba
  if tailscale up --reset --ssh --hostname="$SERVIDOR_NOMBRE" "$@" 2>&1 | tee "$registro"; then
    rm -f "$registro"
    return 0
  fi
  if grep -qi 'tags.*\(invalid\|not permitted\)' "$registro"; then
    rm -f "$registro"
    return 2
  fi
  rm -f "$registro"
  return 1
}

explicar_etiqueta() {
  rojo "Tailscale no ha dejado poner la etiqueta $ETIQUETA a este equipo."
  cat <<TEXTO

Pasa cuando la cuenta con la que has iniciado sesión no puede usar esa etiqueta.
Comprueba en https://login.tailscale.com/admin/acls:

  1. Que la política está guardada (botón Save) y que dentro de "tagOwners"
     aparece "$ETIQUETA". Si la página dice que hay cambios sin guardar,
     todavía no cuentan.
  2. Que la red (tailnet) que sale arriba a la izquierda es la misma en la que
     acabas de iniciar sesión. Entrar con otro proveedor (Google, GitHub,
     Microsoft...) u otro correo crea o usa OTRA red distinta.
  3. Que tu cuenta tiene el rol Owner o Admin en esa red
     (https://login.tailscale.com/admin/users). Esos roles pueden poner
     cualquier etiqueta que exista en la política.

TEXTO
}

avisar_sin_etiqueta() {
  amarillo "El servidor está en Tailscale SIN etiqueta. Mientras siga así:"
  amarillo " - La app de los amigos (tag:amigos) no llega al servidor: la política solo les deja entrar en $ETIQUETA."
  amarillo " - La clave caduca a los 180 días: desactívalo en Machines > $SERVIDOR_NOMBRE > Disable key expiry."
  amarillo "Cuando la política esté bien, pon la etiqueta con:"
  amarillo "  $ORDEN_ETIQUETA"
}

CON_ETIQUETA=no
amarillo "Antes de seguir, pega la política de acceso de arch/tailscale-acl.hujson en"
amarillo "https://login.tailscale.com/admin/acls y pulsa Save (define $ETIQUETA y tag:amigos)."
if confirmar "¿Ya está guardada la política?"; then
  set +e
  conectar --advertise-tags="$ETIQUETA"
  resultado=$?
  set -e
  case $resultado in
    0) verde "Conectado con la etiqueta $ETIQUETA."; CON_ETIQUETA=si ;;
    2)
      explicar_etiqueta
      amarillo "Conectando sin etiqueta para que el servidor quede en la red. Abre el enlace que salga:"
      conectar || fallo "Tailscale no ha conectado ni sin etiqueta; mira: journalctl -u tailscaled -n 50"
      avisar_sin_etiqueta
      ;;
    *) fallo "Tailscale no ha conectado; mira el mensaje de arriba y: journalctl -u tailscaled -n 50" ;;
  esac
else
  amarillo "Conectando sin etiqueta."
  conectar || fallo "Tailscale no ha conectado; mira: journalctl -u tailscaled -n 50"
  avisar_sin_etiqueta
fi

tailscale status | head -5
if tailscale status 2>&1 | grep -q "access controls don't allow anyone"; then
  amarillo "El aviso de Tailscale SSH es normal por ahora: la política solo deja entrar por SSH"
  amarillo "desde los equipos de tu cuenta, y aún no hay ninguno en la red. Desaparece cuando"
  amarillo "instales Tailscale en tu PC o móvil con la misma cuenta."
fi
echo
verde "Paso 6 terminado. Activa MagicDNS en https://login.tailscale.com/admin/dns"
if [[ $CON_ETIQUETA == si ]]; then
  echo "Los dispositivos con etiqueta no caducan, así que el servidor no se desconectará a los 180 días."
fi
