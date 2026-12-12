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
systemctl enable --now docker
usermod -aG docker "$ADMIN_USUARIO"
docker version --format 'Docker {{.Server.Version}}'
verde "Paso 5 terminado. $ADMIN_USUARIO podrá usar docker sin sudo tras volver a iniciar sesión."
