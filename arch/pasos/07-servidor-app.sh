#!/usr/bin/env bash
# Paso 7: RomM + servicio propio + Caddy con docker compose.
source "$(dirname "$0")/../lib.sh"
requiere_root
cargar_config

paso "Copiando el código a $CODIGO_DIR"
mkdir -p "$CODIGO_DIR"
rsync -a --delete --exclude node_modules --exclude .git --exclude 'stack/.env' --exclude 'arch/config.env' \
  --exclude /app --exclude /vm --exclude /.github \
  "$REPO/" "$CODIGO_DIR/"

cd "$CODIGO_DIR/stack" || exit 1
if [[ ! -f .env ]]; then
  paso "Generando .env con claves nuevas"
  ./preparar.sh \
    "JUEGOS_DIR=$JUEGOS_DIR" \
    "DATOS_DIR=$DATOS_DIR" \
    "SERVIDOR_TAILNET=$SERVIDOR_NOMBRE" \
    "BIBLIOTECA_NOMBRE=$BIBLIOTECA_NOMBRE"
  amarillo "Edita $CODIGO_DIR/stack/.env para añadir las claves de IGDB, ScreenScraper y Tailscale (opcional)."
else
  ./preparar.sh  # solo comprueba las carpetas de datos
fi
# Carpeta de la biblioteca: con discos extra, la vista conjunta de mergerfs (paso 2)
BIBLIOTECA_DIR=$(biblioteca_dir)
sed -i '/^BIBLIOTECA_DIR=/d' .env
echo "BIBLIOTECA_DIR=$BIBLIOTECA_DIR" >> .env
echo "La biblioteca de RomM y del servicio está en $BIBLIOTECA_DIR"
mkdir -p "$DATOS_DIR/config" "$DATOS_DIR/servicio"
chown "$CONTENEDOR_UID:$CONTENEDOR_UID" "$DATOS_DIR/config" "$DATOS_DIR/servicio"

paso "Arrancando los contenedores (la primera vez tarda unos minutos)"
docker compose pull --ignore-buildable
docker compose up -d --build

paso "Esperando a que responda (la primera vez RomM prepara su base de datos y tarda más)"
for _ in $(seq 1 180); do
  if curl -fsS http://127.0.0.1/extra/salud >/dev/null 2>&1 && curl -fsS http://127.0.0.1/api/heartbeat >/dev/null 2>&1; then
    docker compose ps
    verde "Paso 7 terminado."
    echo "Abre http://$SERVIDOR_NOMBRE (o la IP del servidor) y crea la cuenta de administrador de RomM."
    exit 0
  fi
  sleep 5
done
docker compose ps
fallo "No responde tras 15 minutos. Mira los registros con: cd $CODIGO_DIR/stack && docker compose logs --tail 50"
