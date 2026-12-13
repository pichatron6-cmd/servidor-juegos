# Copias comprobadas, contenedores al día y Syncthing (paso 16)

`sudo ./instalar.sh 16`. Cada parte se puede apagar en `arch/config.env` (ver "Ajustes"). Si el paso 10 está instalado, los avisos llegan al móvil; si no, quedan en el registro (`journalctl -t servidor-juegos`).

## Comprobar cada mes que las copias se pueden restaurar

Una copia que nunca se ha probado puede no servir. El día 8 de cada mes a las 5:30 (o al encender, si estaba apagado), `probar-copia`:

1. Mira que la última copia tenga menos de 48 horas.
2. Pasa `restic check` leyendo un 5 % de los datos al azar (en unos meses se ha leído todo).
3. Restaura en una carpeta temporal la base de datos de RomM y la del servicio, y comprueba que no están vacías ni rotas.
4. Comprueba que la copia tiene partidas.
5. Si hay copia fuera de casa (`RESTIC_REPO_FUERA`), la lee y revisa un 1 %.

Si algo falla, avisa con prioridad alta; si todo va bien, manda un aviso discreto. A mano: `sudo probar-copia`.

## Contenedores al día

Cada domingo a las 5:30, `contenedores-al-dia` baja las imágenes nuevas **de las mismas etiquetas**, así que no cambia de versión grande:

| Imagen | Qué recibe |
|---|---|
| `rommapp/romm:5.5.2` | Nada: está fijada a propósito, porque la app y el servicio usan su API. Para pasar a otra versión, pruébala en la VM y cambia `ROMM_VERSION` en `stack/.env`. |
| `mariadb:11` | Arreglos de la 11.x. Con `MARIADB_AUTO_UPGRADE=1`, MariaDB pone al día sus tablas sola. |
| `caddy:2` | Arreglos de la 2.x. |
| Beszel (paso 15) | Arreglos de la 0.21. |

Antes de recrear nada guarda un volcado de la base de datos en `/srv/romm/romm-antes-de-actualizar.sql`. Después espera a que RomM y el servicio respondan: si no lo hacen en 10 minutos, avisa con la orden para ver los registros. A mano: `sudo contenedores-al-dia`.

## Syncthing: partidas guardadas entre PCs

Syncthing sincroniza carpetas entre el servidor y los PCs de cada uno, cifrado y sin abrir puertos (fuera de casa usa los repetidores públicos de Syncthing).

1. Abre `http://servidor:8384`, usuario `admin` (o el de `ADMIN_USUARIO`), con la contraseña que enseñó el paso (guardada en `/etc/servidor-juegos/syncthing.pass`).
2. En el PC de la persona, instala [Syncthing](https://syncthing.net/downloads/) (en Windows, SyncTrayzor o la versión oficial) y añade el servidor como dispositivo con su ID (Acciones → Mostrar ID).
3. En el servidor, **Añadir carpeta**: ruta `/srv/juegos/partidas/<persona>`, compartida solo con los dispositivos de esa persona.
4. En el PC, acepta la carpeta y elige dónde guardarla: por ejemplo, la carpeta de partidas del emulador.

Las partidas siguen siendo del grupo `jugadores`, así que también se ven por Samba (`\\servidor\partidas`) y entran en las fotos instantáneas y la copia diaria.

**Para que no haya conflictos con la app La Estantería**, que también sincroniza partidas (en `partidas/app`):

- No compartas nunca `/srv/juegos/partidas/app` por Syncthing.
- Para cada emulador, usa una de las dos cosas: o la sincronización de la app o Syncthing en su carpeta de partidas, pero no las dos a la vez.

Syncthing gasta muy poco cuando no hay cambios: vigila las carpetas con avisos del sistema, sin recorrerlas.

## Ajustes

Opcionales, en `arch/config.env`:

```bash
COMPROBAR_COPIAS=si
CONTENEDORES_AL_DIA=si
SYNCTHING=si
```
