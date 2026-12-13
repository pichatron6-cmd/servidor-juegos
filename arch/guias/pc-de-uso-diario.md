# PC de uso diario (paso 14)

El servidor tiene KDE Plasma, así que también puede ser el PC de casa para navegar, escribir o jugar. El paso 14 lo deja listo. Se ejecuta con `sudo ./instalar.sh 14` y se salta solo si no hay Plasma o si `PC_DIARIO=no`.

## Qué instala

| Para qué | Qué |
|---|---|
| Instalar con un clic | **Discover** (la tienda de Plasma) con **Flathub**. Las aplicaciones Flatpak se actualizan solas una vez al día, con prioridad baja. Discover no toca los paquetes del sistema: esos se actualizan con la ventana Actualizaciones (paso 11) o con `sudo pacman -Syu`. |
| Uso diario | Firefox, LibreOffice (en español), VLC y Discord. |
| Juegos de PC | Steam (paso 1), **Lutris** (juegos de GOG, Epic, Battle.net y más), **Heroic** (Epic, GOG y Amazon) y **GameMode**, que sube el rendimiento solo mientras un juego está abierto. |
| Emuladores | RetroArch, PCSX2, PPSSPP, Dolphin, RPCS3, Cemu, Azahar y xemu desde Flathub. Se pueden quitar con `PC_EMULADORES=no`. Son independientes de los que instala la app La Estantería en otros PCs. |
| Modo consola | **Modo consola** en el menú de Juegos: Steam Big Picture a pantalla completa, para jugar con mando desde el sofá. Con `PC_MODO_CONSOLA_AL_ENTRAR=si` se abre solo al entrar. |
| Mandos | Los de PlayStation 4/5, Xbox y Switch funcionan por cable sin instalar nada (el núcleo trae sus controladores y el paso 1 da los permisos). Por Bluetooth: se emparejan desde la bandeja de Plasma. |
| Bluetooth | Encendido al arrancar. |
| Impresoras | Se descubren solas en la red (avahi). CUPS solo se enciende al imprimir. Se añaden en Preferencias del sistema → Impresoras. Incluye una impresora "PDF". |
| Tema según la hora | Con el escritorio estilo Mac (paso 9), claro desde las 8:00 y oscuro desde las 20:00, sin tocar paneles ni widgets. Las horas se cambian con `TEMA_CLARO_DESDE` y `TEMA_OSCURO_DESDE`; se apaga con `TEMA_AUTOMATICO=no` o, en una cuenta, con `tema-segun-hora --apagar`. |

## Ajustes

Todos son opcionales. Añádelos a `arch/config.env` si quieres cambiar lo que viene por defecto:

```bash
PC_DIARIO=si                    # no: se salta el paso 14
PC_EMULADORES=si                # no: sin emuladores de Flathub
PC_MODO_CONSOLA_AL_ENTRAR=no    # si: Steam Big Picture al entrar
TEMA_AUTOMATICO=si
TEMA_CLARO_DESDE=08:00
TEMA_OSCURO_DESDE=20:00
```

## Consumo

Nada de esto queda encendido sin usarse: CUPS arranca al imprimir, las actualizaciones de Flatpak van una vez al día con prioridad baja, GameMode solo actúa con un juego abierto y el cambio de tema es una comprobación de unos milisegundos cada 15 minutos.
