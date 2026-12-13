import { serve } from '@hono/node-server';
import { fileURLToPath } from 'node:url';
import { abrirDB } from './db.ts';
import { crearApp, VERSION } from './app.ts';
import { cargarCatalogo } from './emuladores.ts';
import { crearTailscale } from './tailscale.ts';

const env = process.env;
const puerto = Number(env.PUERTO ?? 3000);

const db = abrirDB(env.RUTA_DB ?? '/datos/servicio.db');
const catalogo = cargarCatalogo(env.RUTA_CATALOGO ?? fileURLToPath(new URL('../catalogo/emuladores.json', import.meta.url)));

const { app, emuladores, actualizaciones } = crearApp({
  db,
  rommUrl: (env.ROMM_URL ?? 'http://romm:8080').replace(/\/$/, ''),
  catalogo,
  tailscale: crearTailscale({
    clientId: env.TS_OAUTH_CLIENT_ID,
    clientSecret: env.TS_OAUTH_CLIENT_SECRET,
    etiqueta: env.TS_ETIQUETA_AMIGOS ?? 'tag:amigos',
  }),
  servidor: {
    host: env.SERVIDOR_TAILNET ?? 'servidor',
    puerto: Number(env.SERVIDOR_PUERTO ?? 80),
    nombre: env.BIBLIOTECA_NOMBRE ?? 'Biblioteca',
  },
  githubToken: env.GITHUB_TOKEN || undefined,
  app: { dir: env.APP_DIR ?? '/datos/app', repo: env.APP_REPO || undefined },
  libreria: env.LIBRERIA_DIR ?? '/biblioteca',
  partidas: env.PARTIDAS_DIR ?? '/datos/partidas',
  imagenes: env.IMAGENES_DIR ?? '/datos/consolas',
});

if (env.COMPROBAR_EMULADORES !== 'no') emuladores.programar(24);
if (env.APP_REPO && env.COMPROBAR_APP !== 'no') actualizaciones.programar(6);

const servidor = serve({ fetch: app.fetch, port: puerto }, () => {
  console.log(`biblioteca-servicio ${VERSION} escuchando en el puerto ${puerto}`);
});

for (const senal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(senal, () => {
    servidor.close();
    db.close();
    process.exit(0);
  });
}
