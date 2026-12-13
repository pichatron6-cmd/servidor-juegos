# Servidor de juegos y El Baúl

Una biblioteca de juegos para un grupo de amigos: un servidor en casa con Arch Linux y [RomM](https://github.com/rommapp/romm), y **El Baúl**, la app de escritorio (Windows, macOS y Linux) con la que cada amigo ve el catálogo, descarga, sube y juega. Los amigos llegan al servidor por Tailscale, que va integrado en la app: no tienen que instalar nada más.

La biblioteca es para copias de juegos que cada persona posee legalmente. El servidor no guarda emuladores, BIOS ni firmware de terceros: el catálogo solo apunta a las publicaciones oficiales.

## Qué hay en cada carpeta

| Carpeta | Qué es | Documentación |
|---|---|---|
| [`arch/`](arch/) | Scripts que dejan listo un Arch recién instalado: paquetes, discos en RAID1, usuarios, Samba, Docker, Tailscale, copias, vigilancia con avisos al móvil y (opcional) escritorio estilo Mac. | [arch/README.md](arch/README.md) |
| [`stack/`](stack/) | `docker-compose.yml` con RomM, su base de datos, el servicio propio y Caddy como puerta única. Lo arranca el paso 7. | [stack/README.md](stack/README.md) |
| [`servicio/`](servicio/) | Servicio propio (Node + Hono + SQLite) que complementa a RomM: invitaciones, etiquetas, notas, novedades y catálogo de emuladores. | [servicio/README.md](servicio/README.md) |
| [`app/`](app/) | **El Baúl** (Tauri 2 + React, con un conector Go `tsnet` para Tailscale). | [app/README.md](app/README.md) |
| [`iso/`](iso/) | **SRPS3**: la ISO para instalarlo todo desde un pendrive, con su instalador y la guía para crear el pendrive desde Windows y Linux. | [iso/README.md](iso/README.md) |
| [`vm/`](vm/) | Máquina virtual de Hyper-V para probar los scripts y pruebas de punta a punta, desde Windows. | [vm/README.md](vm/README.md) |
| [`.github/workflows/`](.github/workflows/) | `app.yml` compila los instaladores de la app; `servidor.yml` prueba el servicio y revisa los scripts; `iso.yml` construye la ISO de SRPS3. | [Compilar los instaladores](app/README.md#compilar-los-instaladores) |

## Cómo encajan las piezas

```
App (Tauri) ── Tailscale integrado (tag:amigos) ──► servidor:80 ── Caddy ─┬─ /extra/*  → servicio (Node + Hono + SQLite)
Navegador en casa ────────────────────────────────►                       └─ todo lo demás → RomM (web, API, descargas, subidas)
Explorador de archivos ── Samba (casa o Tailscale) ──► /srv/juegos (btrfs RAID1)
```

La app usa `http` y el puerto 80: el tráfico ya va cifrado dentro de Tailscale y la política de acceso (`arch/tailscale-acl.hujson`) deja a los amigos llegar solo a ese puerto. Si más adelante queréis HTTPS con certificado de `*.ts.net`, se añade en Caddy sin tocar la app.

## Cómo empezar

### Montar el servidor (Ader)

**Lo más fácil: el pendrive de SRPS3.** Graba la ISO de SRPS3 en un pendrive, arranca el PC con él y sigue los menús. Instala todo y, al primer inicio, ejecuta los pasos de `arch/` con lo que hayas contestado. Ver [iso/README.md](iso/README.md).

**A mano, sobre un Arch ya instalado:**

1. **Instala Arch** con `archinstall` en el SSD del sistema: perfil KDE Plasma, kernel `linux-lts`, un usuario administrador con sudo (por ejemplo `admin`) y, si quieres snapshots, **Snapper**. No toques los discos de juegos.
2. **Pega la política de Tailscale** de `arch/tailscale-acl.hujson` en https://login.tailscale.com/admin/acls y pulsa Save (el paso 6 la necesita).
3. **Ejecuta los scripts**:

   ```bash
   sudo pacman -S --needed git
   git clone https://github.com/pichatron6-cmd/servidor-juegos ~/servidor-juegos   # repo privado: pide usuario y token
   cd ~/servidor-juegos/arch
   cp config.env.ejemplo config.env && nano config.env   # personas, discos, red...
   sudo ./instalar.sh
   ```

4. **En cuanto termine el paso 7**, abre `http://servidor` y crea la cuenta de administrador de RomM (hasta entonces cualquiera que llegue a la web puede crear cuentas).
5. Sigue [Después de instalar](arch/README.md#después-de-instalar): cuentas de RomM, claves de metadatos, juegos e invitaciones.

### Instalar la app (amigos)

Descarga el instalador de tu sistema que te pase Ader, ábrelo y pega el código de invitación `BIBLIO1.…`. Los pasos y los avisos de cada sistema están en [app/README.md](app/README.md#instalar-para-los-amigos).

### Desarrollar o probar

- **Servicio propio**: `cd servicio && npm install && npm test` (Node 22.18 o superior). Ver [servicio/README.md](servicio/README.md#desarrollo).
- **App**: Node 22, Rust y Go. Ver [app/README.md](app/README.md#desarrollo).
- **Scripts de Arch sin tocar el servidor real**: VM de Hyper-V en [vm/README.md](vm/README.md).
- **Una versión nueva de la app para los amigos**: `git tag app-v0.1.0 && git push origin app-v0.1.0` y publica el borrador que aparece en Releases.

## Archivos que no se suben

`arch/config.env` y `stack/.env` tienen datos y claves de tu servidor: están en `.gitignore` y se crean a partir de `config.env.ejemplo` y `env.ejemplo`. Las bases de datos (`*.db`), `node_modules/`, las compilaciones de la app y los ajustes locales de editores y de Claude Code tampoco se suben.

Los scripts que corren en Linux se guardan siempre con finales de línea LF (`.gitattributes`), aunque se editen en Windows.
