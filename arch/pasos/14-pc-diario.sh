#!/usr/bin/env bash
# Paso 14: que el servidor sirva también como PC de uso diario y de juegos.
#  - Tienda Discover para instalar aplicaciones Flatpak con un clic
#  - Navegador, ofimática, VLC, Discord, Lutris, Heroic y emuladores
#  - Modo consola (Steam Big Picture) a pantalla completa con mando
#  - Mandos de PlayStation, Xbox y Switch por cable y Bluetooth
#  - Impresoras (CUPS, se enciende solo al imprimir) y Bluetooth
#  - Tema claro de día y oscuro de noche (con el escritorio del paso 9)
# Ajustes (en config.env, todos opcionales): PC_DIARIO, PC_EMULADORES,
# PC_MODO_CONSOLA_AL_ENTRAR, TEMA_AUTOMATICO, TEMA_CLARO_DESDE, TEMA_OSCURO_DESDE.
# Ver arch/guias/pc-de-uso-diario.md
source "$(dirname "$0")/../lib.sh"
requiere_root
cargar_config

if [[ "${PC_DIARIO:-si}" != "si" ]]; then
  amarillo "PC_DIARIO=no en config.env: se salta el paso 14."
  exit 0
fi
command -v plasmashell >/dev/null || { amarillo "No hay escritorio KDE Plasma: se salta el paso 14."; exit 0; }

paso "Aplicaciones del sistema (pacman)"
instalar firefox firefox-i18n-es-es vlc libreoffice-fresh libreoffice-fresh-es \
  discover flatpak gamemode \
  bluez bluez-utils cups cups-pdf print-manager system-config-printer avahi nss-mdns \
  rtkit fwupd
# gamemode de 32 bits para juegos de Steam antiguos (necesita multilib, que activa el paso 1)
grep -q '^\[multilib\]' /etc/pacman.conf && instalar lib32-gamemode
# gamemode: los juegos piden más rendimiento solo mientras están abiertos
for p in $PERSONAS $ADMIN_USUARIO; do usermod -aG gamemode "$p" 2>/dev/null || true; done

paso "Flathub y aplicaciones con un clic (Discover)"
flatpak remote-add --if-not-exists flathub https://dl.flathub.org/repo/flathub.flatpakrepo
# Catálogo de Flathub ya descargado: sin él, Discover dice "No hay fuentes Flatpak"
# hasta que alguien con permisos lo actualiza a mano
flatpak update --appstream -y --noninteractive >/dev/null 2>&1 || amarillo "No se pudo descargar el catálogo de Flathub; Discover lo intentará al abrirse."
APPS=(com.discordapp.Discord net.lutris.Lutris com.heroicgameslauncher.hgl)
if [[ "${PC_EMULADORES:-si}" == "si" ]]; then
  APPS+=(org.libretro.RetroArch net.pcsx2.PCSX2 org.ppsspp.PPSSPP org.DolphinEmu.dolphin-emu
         net.rpcs3.RPCS3 info.cemu.Cemu org.azahar_emu.Azahar app.xemu.xemu)
fi
for app in "${APPS[@]}"; do
  flatpak install -y --noninteractive --system flathub "$app" >/dev/null 2>&1 &&
    echo "  $app" || amarillo "  No se pudo instalar $app (búscalo en Discover)."
done
# Las aplicaciones Flatpak se actualizan solas una vez al día, con prioridad baja
cat > /etc/systemd/system/flatpak-actualizar.service <<'UNIT'
[Unit]
Description=Actualizar aplicaciones Flatpak
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
Nice=15
IOSchedulingClass=idle
ExecStart=/usr/bin/flatpak update -y --noninteractive
ExecStart=/usr/bin/flatpak uninstall -y --noninteractive --unused
UNIT
cat > /etc/systemd/system/flatpak-actualizar.timer <<'UNIT'
[Unit]
Description=Actualizar aplicaciones Flatpak cada día

[Timer]
OnCalendar=daily
Persistent=true
RandomizedDelaySec=1h

[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload
systemctl enable --now flatpak-actualizar.timer

paso "Mandos (PlayStation, Xbox, Switch) y Bluetooth"
# hid-playstation (PS4/PS5), hid-nintendo (Switch) y xpad (Xbox por cable) ya vienen en el núcleo.
# game-devices-udev (paso 1) da permisos a los mandos; aquí se añade el Bluetooth.
mkdir -p /etc/bluetooth
if [[ -f /etc/bluetooth/main.conf ]]; then
  sed -i -E 's/^#?\s*AutoEnable\s*=.*/AutoEnable=true/' /etc/bluetooth/main.conf
  grep -q '^AutoEnable=true' /etc/bluetooth/main.conf || printf '\n[Policy]\nAutoEnable=true\n' >> /etc/bluetooth/main.conf
fi
systemctl enable --now bluetooth.service
# Los mandos de Switch emparejados por Bluetooth necesitan hid_nintendo cargado
echo hid_nintendo > /etc/modules-load.d/mandos.conf
modprobe hid_nintendo 2>/dev/null || true

paso "Impresoras"
# Se descubren solas en la red (avahi) y CUPS solo arranca cuando se imprime
if ! grep -q mdns_minimal /etc/nsswitch.conf; then
  sed -i -E 's/^hosts: (.*)resolve/hosts: \1mdns_minimal [NOTFOUND=return] resolve/' /etc/nsswitch.conf
  grep -q mdns_minimal /etc/nsswitch.conf || amarillo "Revisa /etc/nsswitch.conf: falta mdns_minimal en la línea hosts."
fi
systemctl enable --now avahi-daemon.service cups.socket
if command -v ufw >/dev/null; then
  ufw allow from "$RED_LOCAL" to any port 5353 proto udp comment 'mDNS casa (impresoras)' >/dev/null
fi

paso "Modo consola (Steam Big Picture)"
if command -v steam >/dev/null; then
  mkdir -p /usr/local/share/applications
  cat > /usr/local/share/applications/modo-consola.desktop <<'DESKTOP'
[Desktop Entry]
Type=Application
Name=Modo consola
Comment=Steam a pantalla completa para jugar con mando
Exec=steam -gamepadui
Icon=steam
Categories=Game;
DESKTOP
  if [[ "${PC_MODO_CONSOLA_AL_ENTRAR:-no}" == "si" ]]; then
    install -Dm644 /usr/local/share/applications/modo-consola.desktop /etc/xdg/autostart/modo-consola.desktop
    echo "Al entrar en el escritorio se abrirá el modo consola."
  else
    rm -f /etc/xdg/autostart/modo-consola.desktop
  fi
  echo "Modo consola disponible en el menú (Juegos → Modo consola)."
else
  amarillo "Steam no está instalado (EXTRAS_ESCRITORIO=no en el paso 1): no hay modo consola."
fi

paso "Tema claro de día y oscuro de noche"
if [[ "${TEMA_AUTOMATICO:-si}" == "si" && -x /usr/local/bin/escritorio-mac ]]; then
  install -Dm755 "$RAIZ/escritorio/tema-segun-hora" /usr/local/bin/tema-segun-hora
  cat > /usr/local/share/escritorio-mac/tema-hora <<CONF
CLARO_DESDE=${TEMA_CLARO_DESDE:-08:00}
OSCURO_DESDE=${TEMA_OSCURO_DESDE:-20:00}
CONF
  mkdir -p /etc/systemd/user
  cat > /etc/systemd/user/tema-segun-hora.service <<'UNIT'
[Unit]
Description=Tema claro u oscuro según la hora
After=plasma-workspace.target

[Service]
Type=oneshot
ExecStart=/usr/local/bin/tema-segun-hora
UNIT
  cat > /etc/systemd/user/tema-segun-hora.timer <<'UNIT'
[Unit]
Description=Comprobar cada 15 min si toca tema claro u oscuro

[Timer]
OnStartupSec=1min
OnCalendar=*:0/15

[Install]
WantedBy=timers.target
UNIT
  systemctl --global enable tema-segun-hora.timer
  echo "Claro desde las ${TEMA_CLARO_DESDE:-08:00}, oscuro desde las ${TEMA_OSCURO_DESDE:-20:00}. Para fijarlo en tu cuenta: tema-segun-hora --apagar"
else
  systemctl --global disable tema-segun-hora.timer 2>/dev/null || true
  echo "Tema automático desactivado (o falta el escritorio estilo Mac del paso 9)."
fi

verde "Paso 14 terminado. Cierra sesión y vuelve a entrar para ver todo en el menú."
