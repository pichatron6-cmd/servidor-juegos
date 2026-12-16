# Sidape: app de escritorio

Vuelve al [README principal](../README.md) para ver cómo encaja con el servidor.

La app que se instala cada amigo para usar la biblioteca: se conecta sola al servidor por Tailscale (no hace falta instalar Tailscale), enseña las consolas y sus catálogos, descarga y sube juegos, instala emuladores y abre los juegos con el botón Jugar. Funciona en Windows, macOS y Linux.

La biblioteca es para copias de juegos que cada persona posee legalmente. La app descarga emuladores solo de sus publicaciones oficiales y no reparte BIOS ni firmware.

## Instalar (para los amigos)

Los instaladores salen de GitHub Actions (ver "Compilar los instaladores"). Cada uno descarga el suyo:

| Sistema | Archivo | Aviso al instalar |
|---|---|---|
| Windows 10/11 | `Sidape_x.y.z_x64-setup.exe` (o el `.msi`) | La app no está firmada: Windows enseña "Windows protegió su PC". Pulsa **Más información → Ejecutar de todas formas**. Si Microsoft Defender la borra (detección «Bearfoos…!ml», un falso positivo por no estar firmada), recupérala en Seguridad de Windows → Historial de protección → **Permitir en el dispositivo**. |
| macOS con chip Apple (M1 o posterior) | `..._aarch64.dmg` | No está firmada por Apple. Arrastra la app a Aplicaciones y, la primera vez, **clic derecho → Abrir → Abrir**. Si dice que "está dañada", en Terminal: `xattr -dr com.apple.quarantine "/Applications/Sidape.app"`. |
| macOS con Intel | `..._x64.dmg` | Igual que el anterior. |
| Linux | `.AppImage` (cualquier distro) o `.deb` (Debian, Ubuntu, Mint) | AppImage: dale permiso de ejecución (`chmod +x`) y ábrelo. |

Al abrirla por primera vez:

1. **Código de invitación**: pega el código `BIBLIO1.…` que te ha pasado Ader. La app entra en la red privada con él (sirve una sola vez; luego se recuerda).
2. **Usuario y contraseña** de tu cuenta de RomM.
3. **Carpeta de juegos**: dónde se guardan las descargas, una subcarpeta por consola.

Quien esté en casa, en la misma red que el servidor, puede elegir "Estoy en la red de casa" y poner `http://servidor` (o su IP) en vez de un código.

## Invitar a un amigo y añadir consolas (Ader)

Todo está en la pantalla **Administrar** de la app. La ven los administradores y los colaboradores; las cuentas, los roles y las invitaciones solo los administradores:

- **Consolas**: elige una de la lista y pulsa **Añadir**. RomM crea la carpeta `roms/<consola>` en el servidor y la consola sale en Inicio. Luego mete ahí los juegos o súbelos desde «Subir juego».
  Pulsa una consola para **editarla**: nombre, abreviatura, color, imagen, descripción, guías y emuladores (el primero es el recomendado; cada uno puede elegir otro en la página de la consola o al jugar). Si una consola no está en la lista, **Crear una consola nueva** le pone nombre y carpeta. Un admin puede **Quitar** las consolas sin juegos.
- **Amigos**: escribe su usuario, deja la contraseña que se propone (o pon otra) y elige el permiso: *Solo jugar*, *Puede subir juegos* (grupo **Editor** de RomM), *Colaborador* (grupo Editor y rol del servicio: además consolas, etiquetas, destacados y registro) o *Administrador*. El permiso se puede cambiar después en la lista. Al pulsar **Crear amigo** se crea su cuenta de RomM y su código de invitación, y sale un texto listo para copiar y enviarle por privado con el código, el usuario y la contraseña. Solo se enseña una vez.
- **Etiquetas**: crear, renombrar, cambiar de categoría o color y borrar.
- **Registro de actividad**: todo lo que se ha hecho, con filtros por tipo y por persona.
- **Código para un equipo nuevo**: un código suelto para quien ya tiene cuenta y estrena PC.

El código lleva una clave de Tailscale de un solo uso. Si el servidor tiene el cliente OAuth de Tailscale configurado (`TS_OAUTH_CLIENT_ID` y `TS_OAUTH_CLIENT_SECRET`), la clave se crea sola; si no, crea en la consola de Tailscale una clave de un solo uso, preaprobada y con `tag:amigos`, y pégala.

El amigo instala la app, elige «Tengo un código de invitación», pega el código (su equipo entra en la red privada y solo ve la biblioteca) y entra con su usuario y contraseña.

Para quitarle el acceso: **Desactivar** en Administrar → Amigos, **Revocar** su código (si aún no lo usó) o borrar su dispositivo `sidape-<nombre>` (los equipos que entraron antes del cambio de nombre siguen como `baul-<nombre>`) en la consola de Tailscale.

## Qué hace cada pantalla

Con capturas de cada pantalla en [Cómo se ve Sidape](../docs/app-diseno.md).

| Pantalla | Qué se puede hacer |
|---|---|
| Inicio | Tres bloques: En este PC, Consolas (número de juegos y si su emulador está instalado) y Juegos del servidor. Cada uno enseña 10 y «Ver todos» abre la lista completa con pestañas. Buscar en todas. |
| Catálogo de una consola | Portadas, búsqueda, filtros por etiquetas del grupo, por quién lo subió y por "descargados en este PC", orden. Botón para subir un juego de esa consola. |
| Ficha | Descargar (con pausa y reanudación), Jugar, ver en la carpeta, borrar del PC, etiquetas del grupo, notas, emulador recomendado, BIOS, ajustes que funcionan, partidas guardadas (subir un archivo, compartirlo con el grupo, bajarlo). Editores: Editar datos y Ajustar portada (encajar o rellenar, tamaño y posición; lo ve todo el grupo). Admin: Destacar. |
| Tablón | Junta mensajes, pedidos de juegos y novedades. Izquierda: pestañas Mensajes (para todo el grupo, con enlaces; cada uno edita o borra lo suyo, colaboradores y admin fijan y borran lo que sea) y Pedidos de juegos (pedir, votar y comentar; pestañas Pedidas, Aceptadas, Ya en Sidape y Rechazadas; colaboradores y admin aceptan, rechazan o marcan como subido). Derecha: destacado de la semana y las 10 últimas novedades, que llevan a cada juego. Un punto en el menú avisa de mensajes nuevos. |
| Subir juego | Asistente en 4 pasos: Archivos (se sube en segundo plano por trozos de 10 MB y se reanuda si se corta, incluso tras cerrar la app), Identificar (IGDB y ScreenScraper a través de RomM), Imágenes (portada de las fuentes o la tuya) e Información (título, descripción, etiquetas, emulador, ajustes y nota). |
| Emuladores | Lista con buscador y estado a la izquierda; a la derecha el elegido: instalar o actualizar en un clic desde GitHub, o indicar dónde está su programa si se instaló a mano, web oficial y lo que necesita. Debajo, pestañas Guía (una por emulador: BIOS, ajustes, controles, partidas; empieza con la de Sidape y cualquiera la mejora, con vista previa) y Consejos del grupo (cortos, por tema, con votos de «me sirvió»). |
| Descargas | Cola de descargas, subidas e instalaciones, y los juegos que hay en este PC. |
| Perfil | Carpeta de juegos, cerrar sesión, desconectar el equipo. |
| Administrar | Colaborador y admin: consolas, etiquetas y registro de actividad. Solo admin: cuentas, permisos y códigos de invitación. |
| Ajustes | Para todos, solo en ese equipo: tema (Noche, Medianoche, Pizarra, Bosque, Vino), color de acento, tamaño de la interfaz y de las tarjetas, fondo con la imagen del juego, animaciones, reloj, pantalla al abrir y el **registro de la app** (descargas, subidas, instalaciones y errores, sin contraseñas ni códigos) para copiarlo si algo falla. |

## Cómo está hecha

```
app/
├── src/              Interfaz (React + TypeScript + Vite, TanStack Query)
├── src-tauri/        Núcleo (Rust, Tauri 2): conexión, sesión, descargas, subidas, emuladores, Jugar
├── conector/         Conector de red (Go + tsnet): Tailscale dentro de la app
├── scripts/          compilar-conector.mjs
└── dev/romm-falso.mjs  RomM de mentira para probar la interfaz en el navegador
```

- **Conector**: la app arranca `sidape-conector` a su lado. Con la clave de la invitación entra en la tailnet como `sidape-<nombre>` (identidad guardada en la carpeta de datos de la app) y abre un puerto local (`127.0.0.1`, puerto libre) que reenvía todo a `http://servidor:80` por Tailscale. Solo atiende peticiones con la clave aleatoria que le da la app en cada arranque. Si se cierra la app, se cierra él.
- **Sesión**: la app pregunta a RomM los permisos de la cuenta (`/api/users/me`) y pide un token OAuth2 con ellos (`/api/token`). El token de refresco se guarda en el llavero del sistema (Administrador de credenciales en Windows, Llavero en macOS, Secret Service en Linux; si no hay, en un archivo de la carpeta de configuración). El token de acceso se renueva solo.
- **Descargas**: `GET /api/roms/{id}/content/{archivo}` de RomM. Se escribe en un `.parcial` y se sigue con `Range` si se corta. Los juegos de varios archivos llegan como ZIP y se descomprimen.
- **Subidas**: la subida por trozos de RomM 5.5 (`/api/roms/upload/start`, un `PUT` por trozo y `/complete`). Los trozos enviados se apuntan en disco. Al terminar, la app pide un escaneo (solo funciona para admin) y espera a que el juego aparezca: para el resto, RomM vigila la carpeta (`ENABLE_RESCAN_ON_FILESYSTEM_CHANGE`, ya puesto en `stack/docker-compose.yml`). Después aplica lo elegido en el asistente y llama a `POST /extra/juegos/{id}/subido` para que salga en las novedades del Tablón.
- **Subida de carpetas** (PS3, PC, Wii U): la API de RomM no crea un juego-carpeta, así que la app manda la carpeta al servicio propio (`/extra/carpetas`), archivo a archivo y en trozos de 10 MiB. Si se corta o se pausa, pregunta al servidor cuánto tiene de cada archivo y sigue desde ahí. Al terminar, el servidor coloca la carpeta en `roms/<consola>/<nombre>` y RomM la registra. Se saltan `.DS_Store`, `Thumbs.db` y `desktop.ini`.
- **Emuladores**: el servicio propio da la última versión y el enlace oficial por sistema. La app solo descarga de `github.com`, descomprime (`.zip`, `.7z`, `.tar.xz`, `.dmg`, AppImage) en su carpeta de datos y busca el programa. Si el emulador solo publica instalador o no publica en GitHub (Dolphin, RetroArch), se instala desde su web y se indica su programa con "Elegir su programa". Con RetroArch, al pulsar Jugar la app elige el núcleo de la consola (por ejemplo Mesen o FCEUmm para NES, Snes9x para Super Nintendo, mGBA para Game Boy Advance) entre los que estén instalados desde el Actualizador en línea de RetroArch; si no hay ninguno, dice cuál instalar. Si falta alguno, un colaborador o admin lo añade con **Añadir emulador** (nombre, web, GitHub si publica ahí, sistemas, consolas y cómo se le pasa el juego, con `{juego}` donde va la ruta); cada uno lo instala y pulsa "Elegir su programa".
- **Partidas guardadas**: al pulsar Jugar, la app mira en el servidor (`/extra/partidas`) si hay partidas más nuevas de ese emulador y, si en este PC no se ha jugado desde la última vez, las trae. Al cerrar el emulador, si algo cambió, empaqueta la carpeta de partidas en un ZIP y la sube como versión nueva. Si se jugó en dos PC sin sincronizar, no pisa ninguna: pregunta con cuáles seguir. Antes de reemplazar las de este PC guarda una copia (las 5 últimas, botón «Ver copias»), y el servidor guarda las 10 últimas versiones. Se sincroniza por emulador, en su modo portátil si lo tiene activado o en su carpeta del sistema:

  | Emulador | Qué se sincroniza |
  |---|---|
  | PCSX2, DuckStation | `memcards/` |
  | RPCS3 | `dev_hdd0/home/00000001/savedata/` |
  | PPSSPP | `PSP/SAVEDATA/` |
  | Dolphin | `GC/` y `Wii/title/` |
  | Cemu | `mlc01/usr/save/` |
  | Azahar | `sdmc/Nintendo 3DS/` |
  | shadPS4 | `savedata/` |
  | Xenia | `content/` |
  | RetroArch | `saves/` |
  | melonDS | No: guarda el `.sav` junto al juego. Se puede subir a mano desde la ficha (Partidas guardadas). |
  | xemu | No: guarda todo en una imagen de disco de varios GB. |

  Si la carpeta detectada no es la buena, en Emuladores → Partidas guardadas → «Cambiar carpeta» se elige la carpeta de datos del emulador (la que contiene, por ejemplo, `memcards`). Las partidas son de cada cuenta: nadie ve las de otro.

## Desarrollo

Hace falta Node 22, Rust estable y Go (la versión de `conector/go.mod`; `go` la descarga solo). En Linux, además, las dependencias de Tauri: `libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev libayatana-appindicator3-dev libssl-dev libdbus-1-dev`.

```bash
cd app
npm install
npm run conector          # compila el conector para este equipo (src-tauri/binaries/)
npm run tauri dev         # la app con recarga en caliente
npm test                  # pruebas de la interfaz
cd conector && go test ./...
cd src-tauri && cargo test
```

Para trabajar en la interfaz sin servidor real, en el navegador:

```bash
cd servicio && RUTA_DB=/tmp/dev.db ROMM_URL=http://127.0.0.1:8787 npm run dev   # servicio propio
cd app && npm run romm-falso                                                    # RomM de mentira en :8787
cd app && npm run dev                                                           # http://localhost:1420
```

Elige "Estoy en la red de casa" y entra con cualquier usuario (`lector` entra sin permiso para subir). En el navegador no hay descargas, subidas ni emuladores.

## Compilar los instaladores

`.github/workflows/app.yml` lo hace en GitHub Actions para los cuatro sistemas cada vez que cambia `app/`. Los instaladores quedan en la ejecución, sección **Artifacts** (30 días). Para una versión que pasar a los amigos:

```bash
git tag app-v0.1.0 && git push origin app-v0.1.0
```

Crea un borrador en **Releases** con todos los instaladores; revísalo y publícalo. Como el repositorio es público, los amigos pueden descargar el instalador de su sistema desde la página de Releases; también puedes pasarles el archivo directamente.

Para compilar en tu PC: `npm run conector && npm run tauri build`.

## Actualización automática

La app mira en el servidor si hay una versión nueva al entrar y cada 6 horas. Si la hay, sale «Versión X disponible · Actualizar y reiniciar» en la barra de arriba: la baja por Tailscale, comprueba la firma, la instala y se reinicia. En Linux se actualiza el `.deb` (pide la contraseña de administrador) o el AppImage.

Cómo llega una versión nueva a los amigos:

1. La CI firma los paquetes de actualización con la clave del actualizador de Tauri (no es la firma de Windows o Apple: es gratis).
2. Al publicar el borrador de **Releases**, el servicio del servidor la baja de GitHub (cada 6 horas, o al momento con `POST /extra/app/comprobar` como admin) y la guarda en `/srv/romm/servicio/app/`.
3. Las apps de los amigos la ven y se actualizan. Nadie necesita cuenta de GitHub.

Puesta en marcha (una vez):

1. En tu PC, dentro de `app/`: `npx tauri signer generate -w ~/.tauri/sidape.key`. Pide una contraseña. **Guarda el archivo y la contraseña**: si se pierden, las apps ya instaladas no aceptarán actualizaciones y habrá que reinstalarlas a mano. Si ya la tienes de antes del cambio de nombre (`~/.tauri/el-baul.key`), sigue valiendo: **no generes otra**.
2. En GitHub, **Settings → Secrets and variables → Actions**:
   - Secreto `TAURI_SIGNING_PRIVATE_KEY`: el contenido de `~/.tauri/sidape.key`.
   - Secreto `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`: la contraseña.
   - Variable `CLAVE_ACTUALIZACION_PUBLICA`: el contenido de `~/.tauri/sidape.key.pub`.
3. En el servidor, en `stack/.env`: `APP_REPO=pichatron6-cmd/sidape`. Como el repositorio es público, no hace falta `GITHUB_TOKEN` (solo si algún día vuelve a ser privado: un token *fine-grained* con lectura de **Contents**). Luego `docker compose up -d`.
4. Publica una versión (`git tag app-v0.2.0 && git push origin app-v0.2.0`, y publica el borrador). La versión sale de la etiqueta.

Solo se actualizan solas las apps instaladas desde una versión compilada con la clave: los instaladores de antes hay que cambiarlos a mano una vez.

## Pendiente para próximas versiones

- Firma de los instaladores (de momento no: cuesta dinero y el aviso solo sale al instalar).
- Capturas y fondo propios en el asistente (ahora los trae RomM con los metadatos).
- Versión Android (Fase 2 del diseño).
