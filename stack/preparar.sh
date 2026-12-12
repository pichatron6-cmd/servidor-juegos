#!/usr/bin/env bash
# Crea .env a partir de env.ejemplo con contraseñas y claves aleatorias.
# No toca un .env que ya exista.
set -euo pipefail
cd "$(dirname "$0")"

if [[ -f .env ]]; then
  echo ".env ya existe; no lo toco. Bórralo si quieres generarlo de nuevo."
  exit 0
fi

aleatorio() { openssl rand -hex "$1"; }

sed \
  -e "s|^ROMM_DB_PASSWD=.*|ROMM_DB_PASSWD=$(aleatorio 24)|" \
  -e "s|^MARIADB_ROOT_PASSWORD=.*|MARIADB_ROOT_PASSWORD=$(aleatorio 24)|" \
  -e "s|^ROMM_AUTH_SECRET_KEY=.*|ROMM_AUTH_SECRET_KEY=$(aleatorio 32)|" \
  env.ejemplo > .env

for var in "$@"; do
  clave="${var%%=*}"
  if grep -q "^${clave}=" .env; then
    sed -i "s|^${clave}=.*|${var}|" .env
  else
    echo "$var" >> .env
  fi
done

chmod 600 .env

# Carpetas de datos: el servicio y RomM corren con el usuario 1000 dentro del contenedor.
DATOS_DIR=$(grep '^DATOS_DIR=' .env | cut -d= -f2-)
DATOS_DIR=${DATOS_DIR:-/srv/romm}
if mkdir -p "$DATOS_DIR/config" "$DATOS_DIR/servicio" 2>/dev/null && chown 1000:1000 "$DATOS_DIR/config" "$DATOS_DIR/servicio" 2>/dev/null; then
  echo "Carpetas de datos listas en $DATOS_DIR"
else
  echo "AVISO: no pude crear $DATOS_DIR/{config,servicio} con dueño 1000. Ejecuta: sudo mkdir -p $DATOS_DIR/{config,servicio} && sudo chown 1000:1000 $DATOS_DIR/{config,servicio}"
fi
echo "Creado .env con claves nuevas. Revisa los valores opcionales (IGDB, ScreenScraper, Tailscale)."
