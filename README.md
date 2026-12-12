# Servidor de juegos: Arch Linux + RomM + servicio propio

Todo lo que hace falta para montar el servidor de la biblioteca y la parte servidor de la app:

| Carpeta | Qué es |
|---|---|
| `arch/` | Scripts que dejan listo un Arch recién instalado con archinstall: paquetes, discos en RAID1, usuarios y carpetas, Samba, Docker, Tailscale y copias. |
| `stack/` | `docker-compose.yml` con RomM, su base de datos, el servicio propio y Caddy como puerta única. |
| `servicio/` | El servicio propio de la app (Node + Hono + SQLite): invitaciones, etiquetas del grupo, notas, emulador recomendado, novedades y catálogo de emuladores. |
| `app/` | **La Estantería**, la app de escritorio para Windows, macOS y Linux (Tauri 2 + React, Tailscale integrado). Ver [app/README.md](app/README.md). |

La biblioteca es para copias de juegos que cada persona posee legalmente. El servidor no guarda emuladores, BIOS ni firmware de terceros: el catálogo solo apunta a las publicaciones oficiales.

## 1. Instalar Arch

Sigue la sección "Instalación de Arch Linux" de la guía: archinstall con KDE Plasma, solo en el SSD del sistema, usuario administrador con sudo (por ejemplo `admin`), `linux-lts`, y si quieres snapshots, elige **Snapper**. No toques los discos de juegos en archinstall.

## 2. Configurar el servidor con los scripts

```bash
sudo pacman -S --needed git
git clone https://github.com/pichatron6-cmd/servidor-juegos ~/servidor-juegos   # repo privado: pide usuario y token
cd ~/servidor-juegos/arch
cp config.env.ejemplo config.env
nano config.env                                      # personas, discos, red...
ls -l /dev/disk/by-id/ | grep -v part                # para rellenar DISCOS_JUEGOS
sudo ./instalar.sh                                   # todos los pasos
```

Se puede ejecutar un paso suelto (`sudo ./instalar.sh 4`) o un rango (`sudo ./instalar.sh 3 7`). Todos se pueden repetir sin romper nada.

| Paso | Qué hace |
|---|---|
| 01-base | Actualiza, instala paquetes, SSH, nombre y hora, desactiva la suspensión, TRIM y SMART. Opcional: paru, Steam y mandos. |
| 02-discos | Crea el pool btrfs RAID1 con la etiqueta `juegos` en `/srv/juegos` (pide escribir BORRAR) y los subvolúmenes `biblioteca`, `bios`, `partidas` y `personal`. Si el pool ya existe, no formatea. |
| 03-usuarios | Grupo `jugadores`, una cuenta por persona, carpetas de consolas y permisos (lo común para el grupo, lo personal solo para su dueño, y escritura para RomM). |
| 04-samba | Comparte `biblioteca`, `bios` (solo lectura), `partidas` y `personal`; contraseñas de red; cortafuegos (solo casa y Tailscale). |
| 05-docker | Docker con registros limitados. |
| 06-tailscale | Conecta el servidor a Tailscale con la etiqueta `tag:servidor`. Antes pega `arch/tailscale-acl.hujson` en la consola de Tailscale. |
| 07-servidor-app | Copia el código a `/opt/servidor-juegos`, genera `stack/.env` con claves nuevas y arranca RomM, el servicio y Caddy. |
| 08-copias | Scrub mensual, fotos instantáneas diarias con btrbk (14 días) y copia diaria con restic de partidas, BIOS y bases de datos (si `RESTIC_REPO` está relleno). |
| 09-escritorio-mac | Opcional (`ESCRITORIO_MAC=si`). Escritorio de Plasma con aspecto de Mac moderno y widgets del estado del equipo. Ver "Escritorio estilo Mac" más abajo. |

## 3. Después de instalar

1. Abre `http://servidor` (o la IP del servidor) y crea la cuenta de administrador de RomM. Ahora RomM está en el puerto 80 detrás de Caddy, no en el 8080 de la guía. **Hazlo en cuanto termine el paso 7**: mientras RomM no tiene administrador, cualquiera que llegue a la web (red de casa o Tailscale) puede crear cuentas sin iniciar sesión.
2. Crea una cuenta de RomM por persona. En RomM 5.5 las cuentas son "user" y los permisos van por grupos: mete en el grupo **Editor** a quien vaya a subir juegos. El servicio propio lee esos permisos de RomM, no tiene cuentas propias.
3. Añade las claves de metadatos en `/opt/servidor-juegos/stack/.env` (IGDB, ScreenScraper, SteamGridDB, RetroAchievements) y reinicia: `cd /opt/servidor-juegos/stack && docker compose up -d`.
4. Copia los juegos a `/srv/juegos/biblioteca/roms/<consola>/` (por Samba o en el propio servidor) y pulsa Escanear en RomM.
5. Para crear invitaciones desde la app sin entrar a la consola de Tailscale, crea un cliente OAuth en https://login.tailscale.com/admin/settings/oauth con el ámbito **Auth Keys (write)** y la etiqueta `tag:amigos`, y pon su id y secreto en `TS_OAUTH_CLIENT_ID` y `TS_OAUTH_CLIENT_SECRET`. Sin él, las invitaciones se crean pegando una clave hecha a mano en la consola (de un solo uso, preaprobada, con `tag:amigos`).

Si RomM no arranca y en los registros sale `Address family not supported by protocol`, el equipo no tiene IPv6: pon `ROMM_IPV4_ONLY=true` en `.env`.

Actualizar: `cd /opt/servidor-juegos/stack && docker compose pull && docker compose up -d --build`. Para actualizar el código, vuelve a ejecutar `sudo ./instalar.sh 7` desde la copia nueva del repositorio (no toca `.env`).

## Escritorio estilo Mac

El paso 9 deja KDE Plasma con aspecto de Mac moderno y muestra el estado del equipo sin programas pesados.

- **Tema**: [MacTahoe](https://github.com/vinceliuice/MacTahoe-kde) (libre, sin recursos de Apple) para Plasma, colores, Kvantum, decoraciones de ventana, [iconos y cursores](https://github.com/vinceliuice/MacTahoe-icon-theme). Se descarga en un commit fijo (variables `TEMA_KDE_COMMIT` y `TEMA_ICONOS_COMMIT` del script) y se instala en `/usr/share` para todas las cuentas.
- **Barra superior**: menú de aplicaciones, menú global de la ventana activa, uso y temperatura de la CPU, bandeja y reloj. **Dock** abajo, flotante y centrado, que se aparta cuando una ventana lo tapa. Botones de ventana a la izquierda, transparencias con el desenfoque de KWin y fuente Inter.
- **Widgets en el escritorio** (arriba a la derecha): uso de CPU, memoria y gráfica; temperatura y frecuencia de CPU y gráfica; ventiladores y consumo. Usan `ksystemstats`, el servicio de sensores que Plasma ya trae, con `lm_sensors` para leer la placa. Se refrescan cada 2 segundos. Para verlo todo en detalle, abre **Monitor del sistema** desde el dock.
- **Consumo bajo**: no añade ningún servicio nuevo, desactiva el indexador de archivos Baloo (recorrería los discos de juegos) y acorta las animaciones.

Se aplica a cada cuenta la primera vez que entra en Plasma después del paso 9. Mientras se aplica (hasta un par de minutos en un equipo lento), la barra, el dock y los widgets desaparecen y vuelven una o dos veces: es Plasma recargándose. Para repetirlo o cambiar de color, con tu usuario (sin sudo):

```sh
escritorio-mac --forzar     # vuelve a poner paneles y widgets
escritorio-mac --claro      # o --oscuro
```

Lo que se ve depende del hardware:

- **Consumo**: sale el de la gráfica (AMD y NVIDIA) y el de la placa o CPU solo si su chip de sensores lo publica. Muchas placas no dan el consumo total del equipo; para eso hace falta un enchufe medidor.
- **Ventiladores**: se ven si `sensors` los muestra. Si no aparecen, ejecuta `sudo sensors-detect` y reinicia. El paso no toca el control de ventiladores; si quieres curvas propias, `sudo pwmconfig` y luego `sudo systemctl enable --now fancontrol`.
- **En una máquina virtual** no hay temperaturas, ventiladores ni consumo: los widgets solo muestran uso y frecuencia. Activa la aceleración 3D de la máquina virtual o las transparencias irán lentas.

Si algo falla al aplicarse, el registro está en `~/.local/state/escritorio-mac/registro.txt`.

## Cómo encajan las piezas

```
App (Tauri) ── Tailscale integrado (tag:amigos) ──► servidor:80 ── Caddy ─┬─ /extra/*  → servicio (Node + Hono + SQLite)
Navegador en casa ────────────────────────────────►                       └─ todo lo demás → RomM (web, API, descargas, subidas)
Explorador de archivos ── Samba (casa o Tailscale) ──► /srv/juegos
```

La app usa `http` y el puerto 80: el tráfico ya va cifrado dentro de Tailscale y la regla de acceso deja a los amigos llegar solo a ese puerto. Es un cambio sobre el diseño, que decía 443; si más adelante queréis HTTPS con certificado de `*.ts.net`, se añade en Caddy sin tocar la app.

## API del servicio propio

Todas las rutas van bajo `/extra` y piden la misma cabecera `Authorization` que se usa con RomM (`Bearer <token de /api/token>` o usuario y contraseña). El servicio pregunta a RomM quién es (`/api/users/me`) y guarda la respuesta 60 segundos. Niveles: **admin** (rol admin en RomM), **editor** (grupo Editor o ámbito `roms.write`) y **lector** (el resto). Los errores vuelven como `{"error": "mensaje"}`.

| Método y ruta | Quién | Qué hace |
|---|---|---|
| `GET /extra/salud` | sin sesión | Comprueba que el servidor responde; devuelve el nombre de la biblioteca. |
| `GET /extra/yo` | todos | Usuario y nivel. |
| `GET /extra/consolas` | todos | Por consola de RomM: nombre, emulador recomendado y si necesita BIOS. |
| `GET /extra/emuladores` | todos | Catálogo con versión más reciente, enlaces oficiales y descargas por sistema. Se comprueba en GitHub una vez al día. |
| `POST /extra/emuladores/comprobar` | admin | Comprueba las versiones ahora. |
| `GET /extra/etiquetas` | todos | Etiquetas del grupo con su categoría y número de juegos. |
| `POST /extra/etiquetas` | admin | Crea una etiqueta: `{nombre, categoria?, color?}`. |
| `PATCH /extra/etiquetas/:id`, `DELETE /extra/etiquetas/:id` | admin | Renombrar o borrar. |
| `GET /extra/juegos?etiquetas=1,2&subido_por=ana` | todos | Ids de RomM que cumplen los filtros (todas las etiquetas a la vez). |
| `GET /extra/juegos/resumen?roms=1,2,3` | todos | Etiquetas, emulador, quién lo subió y número de notas de varios juegos, para la rejilla del catálogo. |
| `GET /extra/juegos/:romId` | todos | Ficha: info, etiquetas y notas. |
| `PUT /extra/juegos/:romId/etiquetas` | todos | Deja exactamente las etiquetas `{etiquetas: [ids]}`. |
| `PUT /extra/juegos/:romId/emulador` | editor | Emulador recomendado y ajustes: `{emulador, ajustes}`. |
| `POST /extra/juegos/:romId/subido` | editor | La app lo llama al terminar el asistente de subida: `{nombre?, consola?}`. Guarda quién lo subió y lo anuncia en novedades. |
| `GET/POST /extra/juegos/:romId/notas` | todos | Notas del juego; crear con `{texto}`. |
| `PATCH/DELETE /extra/juegos/notas/:id` | autor (borrar: también admin) | Editar o borrar una nota. |
| `DELETE /extra/juegos/:romId` | admin | Limpia los datos de un juego borrado en RomM. |
| `GET /extra/novedades` | todos | Destacado, últimas subidas y actividad del grupo. Los "subidos recientemente" con portada salen de RomM. |
| `PUT /extra/novedades/destacado` | admin | `{rom_id, texto?}` |
| `GET /extra/invitaciones` | admin | Invitaciones creadas (nunca muestra las claves). |
| `POST /extra/invitaciones` | admin | `{para, dias?: 7}` crea la clave con la API de Tailscale; o `{para, clave: "tskey-..."}` con una clave hecha a mano. Devuelve el `codigo` para el amigo. |
| `DELETE /extra/invitaciones/:id` | admin | Revoca la clave en Tailscale. |

### Formato del código de invitación

`BIBLIO1.` seguido de JSON en base64url:

```json
{ "v": 1, "k": "tskey-auth-…", "h": "servidor", "p": 80, "n": "Biblioteca", "para": "Luis" }
```

La app lo decodifica, arranca su conector `tsnet` con la clave `k` y a partir de ahí habla con `http://h:p`. La clave es de un solo uso: una vez dentro, el dispositivo del amigo queda en la red con `tag:amigos`. Para quitarle el acceso, borra su dispositivo en la consola de Tailscale o desactiva su cuenta de RomM.

## Desarrollo del servicio

Hace falta Node 22.18 o superior (ejecuta TypeScript directamente, sin compilar).

```bash
cd servicio
npm install
npm test                                   # 7 pruebas con RomM, Tailscale y GitHub simulados
RUTA_DB=./dev.db ROMM_URL=http://servidor npm run dev
```

El catálogo de emuladores está en `servicio/catalogo/emuladores.json`: para añadir uno o cambiar el recomendado de una consola, se edita ese archivo y se reconstruye (`docker compose up -d --build`).

## Probar los scripts en una VM (Windows + Hyper-V)

`vm/` crea una máquina virtual con Arch para probar los pasos sin tocar el servidor real: disco de sistema de 60 GB y dos de 30 GB para el RAID1.

```powershell
# Necesita Hyper-V y el usuario en "Administradores de Hyper-V".
# Deja el ISO de Arch en D:\VMs\servidor-juegos\iso\archlinux-x86_64.iso
powershell -ExecutionPolicy Bypass -File vm\crear-vm.ps1
```

Al terminar, la VM tiene Arch limpio, el usuario `admin` (contraseña en `D:\VMs\servidor-juegos\credenciales.txt`), la clave SSH `~/.ssh/servidor-juegos-vm` y un punto de control `arch-limpio` para volver a empezar. Dentro de la VM se usa `vm/config.env.vm` como `arch/config.env`, después de poner las rutas `by-id` de los discos de 30 GB en `DISCOS_JUEGOS`. El paso 6 (Tailscale) mete la VM en la tailnet como `servidor-vm` (el nombre de `SERVIDOR_NOMBRE` en `vm/config.env.vm`, así que no choca con el servidor real); bórrala en Machines de la consola de Tailscale cuando acabes. Si se copian los `.sh` desde Windows, hay que pasarlos a finales de línea LF.

### Pruebas de punta a punta

`vm/pruebas/` comprueba el servidor ya instalado en la VM (pasos 1 a 7) y la conexión de la app. Los `.py` y `.sh` corren dentro de la VM con `en-vm.ps1`, que les pasa la contraseña de `credenciales.txt`; cada línea sale `OK` o `FALLO`.

```powershell
powershell -ExecutionPolicy Bypass -File vm\pruebas\en-vm.ps1 juego-prueba.sh    # archivo de prueba en la consola NES
powershell -ExecutionPolicy Bypass -File vm\pruebas\en-vm.ps1 cuentas-romm.py    # crea admin y ana; lector, editor y admin
powershell -ExecutionPolicy Bypass -File vm\pruebas\en-vm.ps1 subida.py          # subida por trozos como la app
powershell -ExecutionPolicy Bypass -File vm\pruebas\en-vm.ps1 invitacion.py tskey-auth-...   # código BIBLIO1 (tag:amigos)
powershell -ExecutionPolicy Bypass -File vm\pruebas\app-amigo.ps1 -Conector <biblioteca-conector.exe> -Codigo BIBLIO1...  # o -Directo http://<IP de la VM>
powershell -ExecutionPolicy Bypass -File vm\pruebas\captura.ps1 -Salida C:\ruta\pantalla.png   # pantalla de la VM
```

| Script | Qué comprueba |
|---|---|
| `cuentas-romm.py` | Crea `admin` y `ana` (con la contraseña de la VM) si no existen. El servicio da a ana el nivel lector en el grupo Viewer y editor en el grupo Editor (con `roms.write`), y a admin el de admin; rechaza sin sesión y con contraseña mala. Deja a ana como editora. |
| `subida.py` | Como ana: subida de 12 MiB en trozos de 10 MiB, el archivo llega entero, RomM lo registra solo (un editor no puede lanzar escaneos), el servicio apunta quién lo subió y sale en Novedades. |
| `invitacion.py` | Crea una invitación como admin con una clave hecha a mano en la consola de Tailscale (un solo uso, preaprobada, efímera, `tag:amigos`). |
| `app-amigo.ps1` | Desde Windows, con el conector de la app: entra en Tailscale con la invitación (o directo), protección del conector (clave local y CORS), token OAuth2 de RomM y su renovación, descarga de un juego, reanudación con `Range` y cierre del conector con la app. Explica arriba cómo sacar el conector del instalador que compila GitHub. |
| `captura.ps1` | Guarda en PNG la pantalla de la VM (útil con el escritorio del paso 9). |
