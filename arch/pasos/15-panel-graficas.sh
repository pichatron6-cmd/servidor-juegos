#!/usr/bin/env bash
# Paso 15: ver y gestionar el servidor desde el navegador o el móvil.
#  - Cockpit (puerto 9090): estado, servicios, registros, discos, red, terminal,
#    usuarios y apagar o reiniciar. Solo arranca cuando alguien abre la página.
#  - Beszel (puerto 8090): gráficas históricas de CPU, memoria, discos, red,
#    temperaturas y contenedores, con alertas.
# Los dos solo se ven desde la red de casa y desde Tailscale (no desde la app de amigos).
# Ver arch/guias/panel-y-graficas.md
source "$(dirname "$0")/../lib.sh"
requiere_root
cargar_config

paso "Cockpit (panel web)"
if [[ "${COCKPIT:-si}" == "si" ]]; then
  instalar cockpit cockpit-storaged
  # cockpit.socket: no gasta nada hasta que se abre la página
  systemctl enable --now cockpit.socket
  if command -v ufw >/dev/null; then
    ufw allow from "$RED_LOCAL" to any port 9090 proto tcp comment 'Cockpit casa' >/dev/null
  fi
  echo "Cockpit: https://$SERVIDOR_NOMBRE:9090 (entra con tu usuario de Linux; el navegador avisará del certificado la primera vez)."
else
  systemctl disable --now cockpit.socket 2>/dev/null || true
  echo "COCKPIT=no: se salta."
fi

paso "Beszel (gráficas históricas)"
if [[ "${GRAFICAS:-si}" == "si" ]]; then
  command -v docker >/dev/null || fallo "Falta Docker: ejecuta antes el paso 5."
  [[ -f "$CODIGO_DIR/stack/monitor.yml" ]] || fallo "Falta $CODIGO_DIR/stack/monitor.yml: ejecuta antes el paso 7."
  install -d -m 755 "$DATOS_DIR/beszel" "$DATOS_DIR/beszel/datos" "$DATOS_DIR/beszel/agente" "$DATOS_DIR/beszel/socket"
  ENV="$DATOS_DIR/beszel/beszel.env"
  cat > "$ENV" <<CONF
# Generado por servidor-juegos/arch/pasos/15-panel-graficas.sh desde config.env
DATOS_DIR=$DATOS_DIR
JUEGOS_DIR=$JUEGOS_DIR
BESZEL_URL=http://$SERVIDOR_NOMBRE:8090
BESZEL_KEY='${BESZEL_KEY:-}'
BESZEL_TOKEN='${BESZEL_TOKEN:-}'
CONF
  chmod 600 "$ENV"
  cd "$CODIGO_DIR/stack" || exit 1
  if [[ -n "${BESZEL_KEY:-}" && -n "${BESZEL_TOKEN:-}" ]]; then
    docker compose -f monitor.yml --env-file "$ENV" up -d
    verde "Beszel: http://$SERVIDOR_NOMBRE:8090 (panel y agente en marcha)."
  else
    docker compose -f monitor.yml --env-file "$ENV" up -d beszel
    amarillo "Falta conectar el agente (solo la primera vez):"
    cat <<TEXTO
  1. Abre http://$SERVIDOR_NOMBRE:8090 y crea la cuenta de administrador.
  2. Pulsa "Add System": nombre $SERVIDOR_NOMBRE, Host/IP /beszel_socket/beszel.sock
  3. Copia la clave pública (KEY) y el token (TOKEN) que salen en esa ventana a config.env:
       BESZEL_KEY='ssh-ed25519 AAAA...'
       BESZEL_TOKEN='...'
  4. Vuelve a ejecutar: sudo ./instalar.sh 15
TEXTO
  fi
else
  if [[ -f "$CODIGO_DIR/stack/monitor.yml" ]]; then
    (cd "$CODIGO_DIR/stack" && docker compose -f monitor.yml down 2>/dev/null) || true
  fi
  echo "GRAFICAS=no: se salta."
fi

verde "Paso 15 terminado."
