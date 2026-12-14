// Monta la API del servicio bajo /extra. Caddy manda aquí todo lo que empieza
// por /extra y el resto a RomM.
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { DB } from './db.ts';
import { crearAutenticador, requiere, type Variables } from './auth.ts';
import type { Catalogo } from './emuladores.ts';
import { crearComprobador, todosLosEmuladores } from './emuladores.ts';
import { rutasEmuladores } from './rutas/emuladores.ts';
import { rutasTablon } from './rutas/tablon.ts';
import { rutasGuias } from './rutas/guias.ts';
import type { Tailscale } from './tailscale.ts';
import { rutasEtiquetas } from './rutas/etiquetas.ts';
import { rutasJuegos } from './rutas/juegos.ts';
import { rutasNovedades } from './rutas/novedades.ts';
import { rutasInvitaciones } from './rutas/invitaciones.ts';
import { crearActualizaciones } from './rutas/actualizaciones.ts';
import { rutasCarpetas } from './rutas/carpetas.ts';
import { rutasPartidas } from './rutas/partidas.ts';
import { rolDe, rutasRoles } from './rutas/roles.ts';
import { rutasActividad } from './rutas/actividad.ts';
import { rutasConsolas } from './rutas/consolas.ts';
import { rutasSugerencias } from './rutas/sugerencias.ts';
import { rutasPartidasJuego } from './rutas/partidasJuego.ts';

export const VERSION = '0.1.0';

export interface Opciones {
  db: DB;
  rommUrl: string;
  catalogo: Catalogo;
  tailscale: Tailscale;
  servidor: { host: string; puerto: number; nombre: string };
  githubToken?: string;
  // Actualizaciones de la app: carpeta donde se guardan y repositorio de GitHub de donde salen.
  app?: { dir: string; repo?: string };
  // Carpeta de la biblioteca de RomM (la que tiene roms/), para subir juegos que son carpetas.
  libreria?: string;
  // Dónde se guardan las partidas que sube la app.
  partidas?: string;
  // Dónde se guardan las imágenes de las consolas.
  imagenes?: string;
  fetcher?: typeof fetch;
}

export function crearApp(o: Opciones) {
  const app = new Hono<{ Variables: Variables }>().basePath('/extra');
  const auth = crearAutenticador(o.rommUrl, o.fetcher, (id) => rolDe(o.db, id));
  const emuladores = crearComprobador(o.db, o.catalogo, { githubToken: o.githubToken, fetcher: o.fetcher });
  const actualizaciones = crearActualizaciones({ dir: o.app?.dir ?? '/datos/app', repo: o.app?.repo, githubToken: o.githubToken, fetcher: o.fetcher });
  const idsEmuladores = () => new Set(todosLosEmuladores(o.db, o.catalogo).map((e) => e.id));

  app.onError((err, c) => {
    if (err instanceof HTTPException) return c.json({ error: err.message }, err.status);
    console.error('[error]', err);
    return c.json({ error: 'Error interno del servicio' }, 500);
  });
  app.notFound((c) => c.json({ error: 'No existe esa ruta' }, 404));

  // Sin sesión: la app lo usa para comprobar que llega al servidor.
  app.get('/salud', (c) => c.json({ ok: true, servicio: 'biblioteca-servicio', version: VERSION, nombre: o.servidor.nombre }));

  app.use('*', auth.middleware);

  app.get('/yo', (c) => c.json(c.get('usuario')));

  app.get('/emuladores', (c) => c.json(emuladores.listar()));
  app.post('/emuladores/comprobar', requiere('colaborador'), async (c) => {
    await emuladores.comprobarTodos();
    return c.json(emuladores.listar());
  });
  app.route('/emuladores', rutasEmuladores(o.db, o.catalogo, emuladores));

  app.route('/consolas', rutasConsolas(o.db, o.catalogo, o.imagenes ?? '/datos/consolas', o.libreria));
  app.route('/etiquetas', rutasEtiquetas(o.db));
  app.route('/juegos', rutasJuegos(o.db, idsEmuladores, { url: o.rommUrl, fetcher: o.fetcher ?? fetch }, o.partidas ?? '/datos/partidas'));
  app.route('/novedades', rutasNovedades(o.db));
  app.route('/invitaciones', rutasInvitaciones(o.db, o.tailscale, o.servidor));
  app.route('/app', actualizaciones.rutas());
  app.route('/carpetas', rutasCarpetas(o.libreria));
  app.route('/roles', rutasRoles(o.db, auth.olvidar));
  app.route('/actividad', rutasActividad(o.db));
  app.route('/sugerencias', rutasSugerencias(o.db));
  app.route('/tablon', rutasTablon(o.db));
  app.route('/guias', rutasGuias(o.db, o.catalogo));
  app.route('/partidas-juego', rutasPartidasJuego(o.db, o.partidas ?? '/datos/partidas'));
  app.route('/partidas', rutasPartidas(o.db, o.partidas ?? '/datos/partidas'));

  return { app, emuladores, actualizaciones };
}
