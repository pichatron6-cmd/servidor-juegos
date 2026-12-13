# stack/: RomM, servicio propio y Caddy

`docker-compose.yml` con todo lo que corre en el servidor. Lo instala y arranca el paso 7 de [arch/](../arch/README.md) en `/opt/servidor-juegos/stack`; no hace falta tocarlo a mano para la primera instalación.

| Contenedor | Qué es |
|---|---|
| `romm` | [RomM](https://github.com/rommapp/romm): web, API, metadatos, descargas y subidas. Lee los juegos de `/srv/juegos/biblioteca`. |
| `romm-db` | MariaDB de RomM. |
| `biblioteca-servicio` | El servicio propio (se compila desde [`../servicio`](../servicio/README.md)). |
| `biblioteca-caddy` | La única puerta, en el puerto 80: `/extra/*` va al servicio y todo lo demás a RomM. |

| Archivo | Qué es |
|---|---|
| `docker-compose.yml` | Los cuatro contenedores. |
| `Caddyfile` | Reparto de rutas entre servicio y RomM. |
| `env.ejemplo` | Plantilla de `.env` (que no se sube al repositorio). |
| `preparar.sh` | Crea `.env` desde `env.ejemplo` con contraseñas aleatorias y prepara las carpetas de datos. No toca un `.env` que ya exista. |
| `monitor.yml` | Beszel (gráficas del servidor), aparte del resto. Lo arranca el paso 15; ver [arch/guias/panel-y-graficas.md](../arch/guias/panel-y-graficas.md). |

## Versión de RomM

La app y el servicio usan la API de **RomM 5.5** (comprobada con la 5.5.2), así que `env.ejemplo` fija `ROMM_VERSION=5.5.2`. Antes de subirla, prueba la versión nueva en la [VM](../vm/README.md): una versión mayor de RomM puede cambiar la API o los permisos.

## Actualizar

```bash
cd /opt/servidor-juegos/stack
docker compose pull && docker compose up -d --build
```

Para actualizar el código (servicio, Caddyfile, compose), haz `git pull` en tu copia del repositorio y vuelve a ejecutar `sudo ./instalar.sh 7` desde ella: copia el código a `/opt/servidor-juegos` sin tocar `.env`.

## Problemas conocidos

- RomM no arranca y en los registros sale `Address family not supported by protocol`: el equipo no tiene IPv6. Pon `ROMM_IPV4_ONLY=true` en `.env` y `docker compose up -d`.
- La primera vez MariaDB tarda varios minutos en estar lista en discos lentos; el paso 7 espera hasta 15 minutos.
- Registros: `docker compose logs --tail 50 romm` (o `servicio`, `caddy`, `romm-db`).
