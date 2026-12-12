#!/usr/bin/env bash
# Pone un archivo de prueba en la consola NES de la biblioteca (dentro de la VM) para
# tener algo que descargar. Son bytes aleatorios con cabecera iNES: no es un juego real.
F="/srv/juegos/biblioteca/roms/nes/Prueba VM (Homebrew).nes"
if [ ! -f "$F" ]; then
  { printf 'NES\x1a\x10\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00'; head -c 262144 /dev/urandom; } | sudo tee "$F" > /dev/null
  sudo chgrp jugadores "$F" && sudo chmod 664 "$F"
  echo "Creado: $F (RomM lo registra solo en un minuto más o menos)"
else
  echo "Ya existe: $F"
fi
