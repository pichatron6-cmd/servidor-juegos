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
# Docker no arranca sin el pool de juegos montado: si falta un disco o no se
# monta, RomM no escribe en carpetas vacías del SSD del sistema.
mkdir -p /etc/systemd/system/docker.service.d
cat > /etc/systemd/system/docker.service.d/juegos.conf <<CONF
[Unit]
RequiresMountsFor=$JUEGOS_DIR
CONF
systemctl daemon-reload
systemctl enable --now docker
usermod -aG docker "$ADMIN_USUARIO"
docker version --format 'Docker {{.Server.Version}}'
verde "Paso 5 terminado. $ADMIN_USUARIO podrá usar docker sin sudo tras volver a iniciar sesión."
