# servicio/: el servicio propio de la biblioteca

Complementa a RomM con lo que la app necesita y RomM no tiene: invitaciones de Tailscale, etiquetas del grupo, notas, emulador recomendado por juego, novedades y catálogo de emuladores. Node + [Hono](https://hono.dev) + SQLite, sin cuentas propias: la sesión es la de RomM. Corre en el contenedor `biblioteca-servicio` de [stack/](../stack/README.md), detrás de Caddy en `/extra`.

```
servicio/
├── src/
│   ├── index.ts         Arranque
│   ├── app.ts           Rutas y errores
│   ├── auth.ts          Quién es cada petición (pregunta a RomM) y su nivel
│   ├── db.ts            SQLite
│   ├── emuladores.ts    Catálogo y versiones de GitHub
│   ├── tailscale.ts     Claves de invitación con la API de Tailscale
│   └── rutas/           actividad, actualizaciones, carpetas, consolas, etiquetas, invitaciones, juegos, novedades, partidas, roles
├── catalogo/emuladores.json
└── test/               Pruebas con RomM, Tailscale y GitHub simulados
```

## API

Todas las rutas van bajo `/extra` y piden la misma cabecera `Authorization` que se usa con RomM (`Bearer <token de /api/token>` o usuario y contraseña). El servicio pregunta a RomM quién es (`/api/users/me`) y guarda la respuesta 60 segundos. Niveles: **admin** (rol admin en RomM), **colaborador** (lo pone un admin con `/extra/roles`; debe estar también en el grupo Editor de RomM), **editor** (grupo Editor o ámbito `roms.write`) y **lector** (el resto). Cada nivel puede lo de los de debajo. Los errores vuelven como `{"error": "mensaje"}`.

| Método y ruta | Quién | Qué hace |
|---|---|---|
| `GET /extra/salud` | sin sesión | Comprueba que el servidor responde; devuelve el nombre de la biblioteca. |
| `GET /extra/yo` | todos | Usuario y nivel. |
| `GET /extra/consolas` | todos | Cada consola (por carpeta de RomM): lo del catálogo más lo que el grupo ha cambiado: `nombre, emulador, emuladores, bios, corto, color, descripcion, guias, imagen, editada`. |
| `PUT /extra/consolas/:slug` | colaborador | Cambia lo que venga (`nombre, corto, color, descripcion, guias: [{titulo, texto, enlace?}], emuladores: [ids], bios`); `null` vuelve a lo del catálogo. Sirve también para consolas nuevas. |
| `DELETE /extra/consolas/:slug` | colaborador | Vuelve a lo del catálogo. |
| `GET/PUT/DELETE /extra/consolas/:slug/imagen` | todos / colaborador | Imagen de la consola (PNG, JPEG o WebP, hasta 5 MB, el cuerpo es la imagen). |
| `DELETE /extra/consolas/:slug/carpeta` | admin | Borra la carpeta `roms/<slug>` si está vacía (después de quitar la consola en RomM). |
| `GET /extra/emuladores` | todos | Catálogo con versión más reciente, enlaces oficiales y descargas por sistema. Se comprueba en GitHub una vez al día. |
| `POST /extra/emuladores/comprobar` | colaborador | Comprueba las versiones ahora. |
| `POST /extra/emuladores` | colaborador | Añade un emulador que no está en el catálogo: `{nombre, web?, github?: "usuario/repo", sistemas: [...], argumentos?: "--opcion {juego}", nota?, consolas?: [slugs]}`. Se pone en esas consolas detrás del recomendado. Sale en la lista con `propio: true`. |
| `PATCH /extra/emuladores/:id` | colaborador | Cambia un emulador propio; con `consolas`, queda exactamente en esas. Los del catálogo no se pueden cambiar (403). |
| `DELETE /extra/emuladores/:id` | colaborador | Quita un emulador propio y lo saca de las consolas y juegos que lo usaban. |
| `GET /extra/etiquetas` | todos | Etiquetas del grupo con su categoría y número de juegos. |
| `POST /extra/etiquetas` | colaborador | Crea una etiqueta: `{nombre, categoria?, color?}`. |
| `PATCH /extra/etiquetas/:id`, `DELETE /extra/etiquetas/:id` | colaborador | Renombrar o borrar. |
| `GET /extra/juegos?etiquetas=1,2&subido_por=ana` | todos | Ids de RomM que cumplen los filtros (todas las etiquetas a la vez). |
| `GET /extra/juegos/resumen?roms=1,2,3` | todos | Etiquetas, emulador, quién lo subió y número de notas de varios juegos, para la rejilla del catálogo. |
| `GET /extra/juegos/:romId` | todos | Ficha: info, etiquetas y notas. |
| `PUT /extra/juegos/:romId/etiquetas` | todos | Deja exactamente las etiquetas `{etiquetas: [ids]}`. |
| `PUT /extra/juegos/:romId/emulador` | editor | Emulador recomendado y ajustes: `{emulador, ajustes}`. |
| `POST /extra/juegos/:romId/subido` | editor | La app lo llama al terminar el asistente de subida: `{nombre?, consola?}`. Guarda quién lo subió y lo anuncia en novedades. |
| `GET/POST /extra/juegos/:romId/notas` | todos | Notas del juego; crear con `{texto}`. |
| `PATCH/DELETE /extra/juegos/notas/:id` | autor (borrar: también admin) | Editar o borrar una nota. |
| `DELETE /extra/juegos/:romId` | quien lo subió o admin | Borra el juego por completo: pide a RomM que lo borre (archivo, ficha, portada y capturas, con la sesión de quien borra) y limpia aquí etiquetas, emulador, notas, ajuste de portada, destacados, actividad y partidas subidas para ese juego. Las sugerencias marcadas como subidas con él vuelven a «aceptada». |
| `GET /extra/novedades` | todos | Destacado, últimas subidas y actividad del grupo. Los "subidos recientemente" con portada salen de RomM. |
| `PUT /extra/novedades/destacado` | colaborador | `{rom_id, texto?}` |
| `GET /extra/actividad` | colaborador | Registro completo: `?tipo=&usuario=&antes_de=<id>&limite=50`. Devuelve `{entradas, hay_mas, tipos, usuarios}`. |
| `GET /extra/sugerencias?estado=` | todos | Juegos pedidos por el grupo, los más votados primero, con `votos`, `votada`, `comentarios` y el número de cada estado (`abierta, aceptada, rechazada, subida`). |
| `POST /extra/sugerencias` | todos | Pide un juego: `{titulo, consola?, comentario?}`. Quien lo pide lo vota. Si ya está pedido (mismo título sin acentos ni signos), 409 con el `id` para votarlo. |
| `PUT/DELETE /extra/sugerencias/:id/voto` | todos | Votar o quitar el voto. |
| `GET/POST /extra/sugerencias/:id/comentarios` | todos | Comentarios de una sugerencia; crear con `{texto}`. |
| `DELETE /extra/sugerencias/comentarios/:id` | autor o colaborador | Borra un comentario. |
| `PATCH /extra/sugerencias/:id` | colaborador | Responde: `{estado, respuesta?, rom_id?}`; `subida` necesita el `rom_id` del juego ya en el baúl. |
| `DELETE /extra/sugerencias/:id` | autor (mientras está abierta) o colaborador | Borra la sugerencia. |
| `GET /extra/guias` | todos | Por emulador: si tiene guía, si la ha escrito el grupo y cuántos consejos. |
| `GET /extra/guias/:emulador` | todos | Guía (la del grupo o la de base de `src/guiasBase.ts`) y consejos, los más útiles primero. |
| `PUT /extra/guias/:emulador` | todos | Escribe o mejora la guía: `{texto}` (hasta 20000 caracteres; `## Título`, `- lista`, `**negrita**`, enlaces). |
| `DELETE /extra/guias/:emulador` | colaborador | Vuelve a la guía de base. |
| `POST /extra/guias/:emulador/consejos` | todos | `{tipo: configuracion\|controles\|bios\|rendimiento\|problemas\|otros, texto}`. |
| `PUT/DELETE /extra/guias/consejos/:id/util` | todos | Marcar o quitar «me sirvió». |
| `DELETE /extra/guias/consejos/:id` | autor o colaborador | Borra el consejo. |
| `GET /extra/tablon?limite=50&antes_de=<id>` | todos | Mensajes del tablón, los más nuevos primero: `{mensajes, hay_mas, fijados, ultimo}`. |
| `GET /extra/tablon/ultimo` | todos | Id del último mensaje (para el aviso de mensajes nuevos). |
| `POST /extra/tablon` | todos | Escribe `{texto}` (hasta 2000 caracteres). |
| `PATCH /extra/tablon/:id` | autor | Cambia el texto. |
| `PUT/DELETE /extra/tablon/:id/fijado` | colaborador | Fija arriba o quita (como mucho 5 fijados). |
| `DELETE /extra/tablon/:id` | autor o colaborador | Borra el mensaje. |
| `GET /extra/partidas-juego/:romId` | todos | Partidas subidas a mano para un juego: las tuyas y las compartidas con el grupo. |
| `POST /extra/partidas-juego/:romId?nombre=&nota=&compartida=1` | todos | Sube una partida (el cuerpo es el archivo, hasta 1 GB; 20 por persona y juego). Se guarda en `PARTIDAS_DIR/juegos`. |
| `GET /extra/partidas-juego/archivo/:id` | dueño, o todos si está compartida | Baja el archivo. |
| `PATCH /extra/partidas-juego/archivo/:id` | dueño | `{nota?, compartida?}`. |
| `DELETE /extra/partidas-juego/archivo/:id` | dueño o admin | Borra la partida. |
| `GET /extra/roles` | admin | Quién tiene rol de colaborador. |
| `PUT /extra/roles/:usuarioId` | admin | `{usuario, nivel: "colaborador" \| null}` pone o quita el rol. |
| `GET /extra/invitaciones` | admin | Invitaciones creadas (nunca muestra las claves). |
| `POST /extra/invitaciones` | admin | `{para, dias?: 7}` crea la clave con la API de Tailscale; o `{para, clave: "tskey-..."}` con una clave hecha a mano. Devuelve el `codigo` para el amigo. |
| `DELETE /extra/invitaciones/:id` | admin | Revoca la clave en Tailscale. |
| `GET /extra/app` | todos | Versión de la app que tiene el servidor y si hubo error al bajarla. |
| `POST /extra/app/comprobar` | admin | Baja ya la última versión publicada en GitHub (`APP_REPO`). Si no, se mira cada 6 horas. |
| `GET /extra/app/actualizacion/:plataforma/:version?base=` | todos | Para el actualizador de la app (formato de Tauri). 204 si no hay nada más nuevo. |
| `GET /extra/app/archivos/:version/:archivo` | todos | El paquete de actualización. |
| `POST /extra/carpetas` | editor | Empieza a subir un juego que es una carpeta: `{consola: "<fs_slug>", nombre, archivos: [{ruta, tamano}]}`. Las rutas van con `/` y no pueden salir de la carpeta. Devuelve `{id}`. |
| `PUT /extra/carpetas/:id/archivos/:indice?desde=N` | quien la empezó | Añade un trozo (como mucho 64 MiB, cuerpo en bruto) al archivo `indice`. `desde` tiene que ser lo que ya hay; si no, 409 con `recibido`. |
| `GET /extra/carpetas/:id` | quien la empezó | Lo recibido de cada archivo, para reanudar. |
| `POST /extra/carpetas/:id/terminar` | quien la empezó | Comprueba que está todo y mueve la carpeta a `roms/<consola>/<nombre>`; RomM la registra al vigilar la carpeta. |
| `DELETE /extra/carpetas/:id` | quien la empezó | Cancela y borra lo recibido. Las subidas abandonadas se borran solas a la semana. |
| `GET /extra/partidas` | todos | Última versión de las partidas de cada emulador de quien pregunta. |
| `GET /extra/partidas/:emulador/versiones` | todos | Versiones guardadas (las 10 últimas). |
| `GET /extra/partidas/:emulador/:version` | todos | Baja el ZIP de una versión (`ultima` para la más nueva). |
| `PUT /extra/partidas/:emulador?base=N` | todos | Sube un ZIP como versión nueva. `base` es la versión de la que partía el equipo; si ya hay otra más nueva responde 409 con `version`. Cabecera opcional `x-equipo`. |

Las carpetas se reciben en `.estanteria-subidas/` dentro de la biblioteca (`LIBRERIA_DIR`, montada en `/biblioteca`), en el mismo disco que `roms/`, así que al terminar solo se mueven, sin copiar.

### Formato del código de invitación

`BIBLIO1.` seguido de JSON en base64url:

```json
{ "v": 1, "k": "tskey-auth-…", "h": "servidor", "p": 80, "n": "Biblioteca", "para": "Luis" }
```

La app lo decodifica, arranca su conector `tsnet` con la clave `k` y a partir de ahí habla con `http://h:p`. La clave es de un solo uso: una vez dentro, el dispositivo del amigo queda en la red con `tag:amigos`. Para quitarle el acceso, borra su dispositivo en la consola de Tailscale o desactiva su cuenta de RomM.

## Desarrollo

Hace falta Node 22.18 o superior (ejecuta TypeScript directamente, sin compilar).

```bash
cd servicio
npm install
npm test                                   # pruebas con RomM, Tailscale y GitHub simulados
RUTA_DB=./dev.db ROMM_URL=http://servidor npm run dev
```

El catálogo de emuladores está en `servicio/catalogo/emuladores.json`: para añadir uno o cambiar el recomendado de una consola, se edita ese archivo y se reconstruye (`docker compose up -d --build`).

