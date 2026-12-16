# Sidape

Una biblioteca de juegos para un grupo de amigos: un servidor en casa con Arch Linux y [RomM](https://github.com/rommapp/romm), y la app de escritorio de **Sidape** (Windows, macOS y Linux) con la que cada amigo ve el catálogo, descarga, sube y juega. Los amigos llegan al servidor por Tailscale, que va integrado en la app: no tienen que instalar nada más.

La biblioteca es para copias de juegos que cada persona posee legalmente. El servidor no guarda emuladores, BIOS ni firmware de terceros: el catálogo solo apunta a las publicaciones oficiales.

## Qué hay en cada carpeta

| Carpeta | Qué es | Documentación |
|---|---|---|
| [`arch/`](arch/) | Scripts que dejan listo un Arch recién instalado: paquetes, discos de juegos (RAID1 y discos extra por separado), usuarios, Samba, Docker, Tailscale, copias, vigilancia con avisos al móvil, actualizaciones, bajo consumo, seguridad, panel web con gráficas (Cockpit y Beszel) y, opcionales, escritorio estilo Mac, PC de uso diario, Syncthing y Google Drive. | [arch/README.md](arch/README.md) |
| [`stack/`](stack/) | `docker-compose.yml` con RomM, su base de datos, el servicio propio y Caddy como puerta única. Lo arranca el paso 7. | [stack/README.md](stack/README.md) |
| [`servicio/`](servicio/) | Servicio propio (Node + Hono + SQLite) que complementa a RomM: invitaciones, etiquetas, notas, novedades y catálogo de emuladores. | [servicio/README.md](servicio/README.md) |
| [`amigos/`](amigos/) | Meter a un amigo nuevo: tus pasos y la guía para mandarle. | [amigos/README.md](amigos/README.md) |
| [`app/`](app/) | **Sidape** (Tauri 2 + React, con un conector Go `tsnet` para Tailscale). | [app/README.md](app/README.md) |
| [`iso/`](iso/) | **Sidape**: la ISO para instalarlo todo desde un pendrive, con su instalador y la guía para crear el pendrive desde Windows y Linux. | [iso/README.md](iso/README.md) |
| [`vm/`](vm/) | Máquina virtual de Hyper-V para probar los scripts y pruebas de punta a punta, desde Windows. | [vm/README.md](vm/README.md) |
| [`.github/workflows/`](.github/workflows/) | `app.yml` compila los instaladores de la app; `servidor.yml` prueba el servicio y revisa los scripts; `iso.yml` construye la ISO de Sidape. | [Compilar los instaladores](app/README.md#compilar-los-instaladores) |

## Cambio de nombre a Sidape

Antes el proyecto se llamaba «servidor-juegos», la app «El Baúl» y el sistema del pendrive «SRPS3». Lo ya instalado pasa a Sidape sin perder nada:

- **Apps de los amigos**: al actualizarse a la primera versión de Sidape, mueve sola sus datos (sesión, ajustes, emuladores con sus partidas, identidad de Tailscale) a las carpetas nuevas y la carpeta de juegos `Documentos\El Baúl` a `Documentos\Sidape` (si se eligió otra a mano, no se toca). En Windows quita después la app vieja, sin borrar datos. Si algo no se pudo mover, queda donde estaba y la app lo sigue usando; lo que hizo se apunta en `migracion-sidape.txt`, en la carpeta de datos de la app.
- **Servidor**: una vez, después de bajar los cambios:

  ```bash
  cd ~/servidor-juegos && git pull
  sudo arch/migrar-a-sidape.sh
  ```

  Mueve `/opt/servidor-juegos`, `/etc/servidor-juegos` y `/var/lib/servidor-juegos` a `/opt/sidape`, `/etc/sidape` y `/var/lib/sidape`, cambia la copia diaria a `copia-sidape`, el repositorio a `~/sidape` y la marca SRPS3 a Sidape, y vuelve a arrancar RomM (un par de minutos sin servicio). No cambia el nombre del equipo, ni Tailscale, ni los discos, ni la base de datos de RomM, así que las apps siguen conectando igual.
- **Nombre en la app**: lo que sale como nombre de la biblioteca es `BIBLIOTECA_NOMBRE` en `/opt/sidape/stack/.env`; si allí pone «El Baúl», cámbialo y haz `docker compose up -d` en esa carpeta.

## Cómo encajan las piezas

```
App (Tauri) ── Tailscale integrado (tag:amigos) ──► servidor:80 ── Caddy ─┬─ /extra/*  → servicio (Node + Hono + SQLite)
Navegador en casa ────────────────────────────────►                       └─ todo lo demás → RomM (web, API, descargas, subidas)
Explorador de archivos ── Samba (casa o Tailscale) ──► /srv/juegos (btrfs RAID1)
```

La app usa `http` y el puerto 80: el tráfico ya va cifrado dentro de Tailscale y la política de acceso (`arch/tailscale-acl.hujson`) deja a los amigos llegar solo a ese puerto. Si más adelante queréis HTTPS con certificado de `*.ts.net`, se añade en Caddy sin tocar la app.

## Cómo empezar

### Montar el servidor (Ader)

**Lo más fácil: el pendrive de Sidape.** Graba la ISO de Sidape en un pendrive, arranca el PC con él y sigue los menús. Instala todo y, al primer inicio, ejecuta los pasos de `arch/` con lo que hayas contestado. Ver [iso/README.md](iso/README.md).

**A mano, sobre un Arch ya instalado:**

1. **Instala Arch** con `archinstall` en el SSD del sistema: perfil KDE Plasma, kernel `linux-lts`, un usuario administrador con sudo (por ejemplo `admin`) y, si quieres snapshots, **Snapper**. No toques los discos de juegos.
2. **Pega la política de Tailscale** de `arch/tailscale-acl.hujson` en https://login.tailscale.com/admin/acls y pulsa Save (el paso 6 la necesita).
3. **Ejecuta los scripts**:

   ```bash
   sudo pacman -S --needed git
   git clone https://github.com/pichatron6-cmd/sidape ~/sidape
   cd ~/sidape/arch
   cp config.env.ejemplo config.env && nano config.env   # personas, discos, red...
   sudo ./instalar.sh
   ```

4. **En cuanto termine el paso 7**, abre `http://servidor` y crea la cuenta de administrador de RomM (hasta entonces cualquiera que llegue a la web puede crear cuentas).
5. Sigue [Después de instalar](arch/README.md#después-de-instalar): cuentas de RomM, claves de metadatos, juegos e invitaciones.

### Instalar la app (amigos)

Descarga el instalador de tu sistema que te pase Ader, ábrelo y pega el código de invitación `BIBLIO1.…`. Guía corta: [amigos/para-el-amigo.md](amigos/para-el-amigo.md); para dar de alta a alguien, [amigos/README.md](amigos/README.md). Los pasos y los avisos de cada sistema están en [app/README.md](app/README.md#instalar-para-los-amigos).

### Desarrollar o probar

- **Servicio propio**: `cd servicio && npm install && npm test` (Node 22.18 o superior). Ver [servicio/README.md](servicio/README.md#desarrollo).
- **App**: Node 22, Rust y Go. Ver [app/README.md](app/README.md#desarrollo).
- **Scripts de Arch sin tocar el servidor real**: VM de Hyper-V en [vm/README.md](vm/README.md).
- **Una versión nueva de la app para los amigos**: `git tag app-v0.1.0 && git push origin app-v0.1.0` y publica el borrador que aparece en Releases.

## Archivos que no se suben

`arch/config.env` y `stack/.env` tienen datos y claves de tu servidor: están en `.gitignore` y se crean a partir de `config.env.ejemplo` y `env.ejemplo`. Las bases de datos (`*.db`), `node_modules/`, las compilaciones de la app y los ajustes locales de editores y de Claude Code tampoco se suben.

Los scripts que corren en Linux se guardan siempre con finales de línea LF (`.gitattributes`), aunque se editen en Windows.
