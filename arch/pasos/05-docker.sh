#!/usr/bin/env bash
# Paso 5: Docker.
source "$(dirname "$0")/../lib.sh"
requiere_root
cargar_config

paso "Docker"
instalar docker docker-compose docker-buildx
mkdir -p /etc/docker
if [[ ! -f /etc/docker/daemon.json ]]; then
  # Limita el tamaño de los registros para que no llenen el SSD
  cat > /etc/docker/daemon.json <<'CONF'
{
  "log-driver": "json-file",
  "log-opts": { "max-size": "10m", "max-file": "3" }
}
CONF
fi
# Redes internas de Docker en otro rango (DOCKER_RED_BASE en config.env): hace falta
# si la red de casa usa 172.16-31.x, como la Default Switch de Hyper-V; si no, la
# red de un contenedor puede chocar con la de casa y el servidor deja de contestar.
if [[ -n "${DOCKER_RED_BASE:-}" ]]; then
  instalar jq
  base=${DOCKER_RED_BASE%/*}; a=${base%%.*}; resto=${base#*.}; b=${resto%%.*}
  tmp=$(mktemp)
  jq --arg pool "$DOCKER_RED_BASE" --arg bip "$a.$((b + 1)).0.1/24" \
    '. + {"bip": $bip, "default-address-pools": [{"base": $pool, "size": 24}]}' /etc/docker/daemon.json > "$tmp"
  if ! cmp -s "$tmp" /etc/docker/daemon.json; then
    install -m 644 "$tmp" /etc/docker/daemon.json
    amarillo "Redes de Docker en $DOCKER_RED_BASE: si ya había contenedores, vuelve a crearlos (paso 7)."
    systemctl is-active -q docker && systemctl restart docker
  fi
  rm -f "$tmp"
fi
# Docker no arranca sin el pool de juegos montado: si falta un disco o no se
# monta, RomM no escribe en carpetas vacías del SSD del sistema.
mkdir -p /etc/systemd/system/docker.service.d
cat > /etc/systemd/system/docker.service.d/juegos.conf <<CONF
[Unit]
RequiresMountsFor=$JUEGOS_DIR
CONF
# Con discos extra, RomM ve la biblioteca a través de mergerfs (paso 2)
if [[ -n "$(discos_extra)" ]]; then
  printf 'Requires=biblioteca-mergerfs.service\nAfter=biblioteca-mergerfs.service\n' >> /etc/systemd/system/docker.service.d/juegos.conf
fi
systemctl daemon-reload
systemctl enable --now docker
usermod -aG docker "$ADMIN_USUARIO"
docker version --format 'Docker {{.Server.Version}}'
verde "Paso 5 terminado. $ADMIN_USUARIO podrá usar docker sin sudo tras volver a iniciar sesión."
