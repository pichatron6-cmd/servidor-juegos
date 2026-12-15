#!/usr/bin/env bash
# Paso 3: grupo "jugadores", una cuenta por persona, carpetas y permisos.
source "$(dirname "$0")/../lib.sh"
requiere_root
cargar_config
mountpoint -q "$JUEGOS_DIR" || fallo "$JUEGOS_DIR no está montado; ejecuta antes el paso 2"

paso "Grupo jugadores"
getent group jugadores >/dev/null || groupadd jugadores
usermod -aG jugadores "$ADMIN_USUARIO"

paso "Carpetas de consolas"
for c in $CONSOLAS; do mkdir -p "$JUEGOS_DIR/biblioteca/roms/$c"; done

paso "Permisos de lo común (biblioteca, bios, partidas)"
for d in biblioteca bios partidas; do
  chgrp -R jugadores "$JUEGOS_DIR/$d"
  chmod -R g+rwX "$JUEGOS_DIR/$d"
  find "$JUEGOS_DIR/$d" -type d -exec chmod g+s {} +
  # RomM escribe dentro del contenedor con el usuario 1000 (subidas, partidas)
  setfacl -R -m "u:$CONTENEDOR_UID:rwX" -m "d:u:$CONTENEDOR_UID:rwX" -m "d:g:jugadores:rwX" "$JUEGOS_DIR/$d"
done
chmod 755 "$JUEGOS_DIR/personal"

while read -r nombre _ _ fs; do
  punto="$DISCOS_DIR/$nombre"
  mountpoint -q "$punto" || continue
  paso "Disco extra $nombre: carpetas de consolas y permisos"
  for c in $CONSOLAS; do mkdir -p "$punto/roms/$c"; done
  # ntfs y exfat no tienen permisos de Linux: ya se montan del grupo jugadores
  [[ $fs == btrfs || $fs == ext4 || $fs == xfs ]] || continue
  chgrp -R jugadores "$punto/roms"
  chmod -R g+rwX "$punto/roms"
  find "$punto/roms" -type d -exec chmod g+s {} +
  setfacl -R -m "u:$CONTENEDOR_UID:rwX" -m "d:u:$CONTENEDOR_UID:rwX" -m "d:g:jugadores:rwX" "$punto/roms"
done < <(discos_extra)

for p in $PERSONAS; do
  paso "Persona: $p"
  if ! id "$p" >/dev/null 2>&1; then
    useradd -m -G jugadores -s /bin/bash "$p"
    echo "Contraseña de Linux para $p:"
    passwd "$p"
  else
    usermod -aG jugadores "$p"
  fi
  mkdir -p "$JUEGOS_DIR/personal/$p" "$JUEGOS_DIR/partidas/$p"
  chown "$p:$p" "$JUEGOS_DIR/personal/$p"
  chmod 700 "$JUEGOS_DIR/personal/$p"
  chown "$p:jugadores" "$JUEGOS_DIR/partidas/$p"
  chmod 2770 "$JUEGOS_DIR/partidas/$p"
done

tree -L 3 -d "$JUEGOS_DIR" 2>/dev/null || find "$JUEGOS_DIR" -maxdepth 3 -type d | sort
verde "Paso 3 terminado."
