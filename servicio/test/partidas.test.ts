import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { abrirDB } from '../src/db.ts';
import { crearApp } from '../src/app.ts';
import { cargarCatalogo } from '../src/emuladores.ts';
import { crearTailscale } from '../src/tailscale.ts';
import { VERSIONES_GUARDADAS } from '../src/rutas/partidas.ts';

const USUARIOS: Record<string, unknown> = {
  'Bearer t-ana': { id: 2, username: 'ana', role: 'editor', oauth_scopes: ['roms.read', 'roms.write'], enabled: true },
  'Bearer t-luis': { id: 3, username: 'luis', role: 'viewer', oauth_scopes: ['roms.read'], enabled: true },
};
const fetchFalso: typeof fetch = async (entrada, init) => {
  const u = USUARIOS[new Headers(init?.headers).get('authorization') ?? ''];
  if (String(entrada) === 'http://romm.test/api/users/me') return u ? Response.json(u) : new Response('no', { status: 401 });
  throw new Error(`URL inesperada: ${entrada}`);
};

function montar() {
  const dir = mkdtempSync(join(tmpdir(), 'partidas-'));
  const { app } = crearApp({
    db: abrirDB(':memory:'),
    rommUrl: 'http://romm.test',
    catalogo: cargarCatalogo(fileURLToPath(new URL('../catalogo/emuladores.json', import.meta.url))),
    tailscale: crearTailscale({ etiqueta: 'tag:amigos', fetcher: fetchFalso }),
    servidor: { host: 'servidor', puerto: 80, nombre: 'Prueba' },
    fetcher: fetchFalso,
    partidas: dir,
  });
  const pedir = (metodo: string, ruta: string, quien: string, body?: string, headers: Record<string, string> = {}) =>
    app.request(`/extra${ruta}`, { method: metodo, headers: { authorization: `Bearer t-${quien}`, ...headers }, body });
  return { dir, pedir };
}

test('partidas: subir, bajar, conflicto entre equipos y versiones', async () => {
  const { dir, pedir } = montar();
  assert.equal((await pedir('GET', '/partidas/pcsx2/ultima', 'luis')).status, 404);
  assert.equal((await pedir('PUT', '/partidas/PCSX2!?base=0', 'luis', 'x')).status, 400);

  // Primer equipo: sube desde nada (base 0). Cualquier nivel puede, son sus partidas.
  const r1 = await pedir('PUT', '/partidas/pcsx2?base=0', 'luis', 'tarjeta-1', { 'x-equipo': 'sobremesa' });
  assert.equal(r1.status, 201);
  assert.equal((await r1.json()).version, 1);

  // Segundo equipo, que no había bajado nada: conflicto.
  const c = await pedir('PUT', '/partidas/pcsx2?base=0', 'luis', 'otra');
  assert.equal(c.status, 409);
  assert.equal((await c.json()).version, 1);

  // Baja la última y sigue desde ella.
  const b = await pedir('GET', '/partidas/pcsx2/ultima', 'luis');
  assert.equal(b.headers.get('x-partida-version'), '1');
  assert.equal(b.headers.get('x-partida-sha256'), createHash('sha256').update('tarjeta-1').digest('hex'));
  assert.equal(await b.text(), 'tarjeta-1');
  assert.equal((await pedir('PUT', '/partidas/pcsx2?base=1', 'luis', 'tarjeta-2', { 'x-equipo': 'portátil' })).status, 201);

  const lista = await (await pedir('GET', '/partidas', 'luis')).json();
  assert.equal(lista.partidas.length, 1);
  assert.equal(lista.partidas[0].version, 2);
  assert.equal(lista.partidas[0].equipo, 'portátil');

  // Las de otra persona no se ven.
  assert.deepEqual((await (await pedir('GET', '/partidas', 'ana')).json()).partidas, []);
  assert.equal((await pedir('GET', '/partidas/pcsx2/1', 'ana')).status, 404);

  // Una versión antigua se puede bajar.
  assert.equal(await (await pedir('GET', '/partidas/pcsx2/1', 'luis')).text(), 'tarjeta-1');

  // Solo se guardan las últimas.
  for (let v = 2; v < VERSIONES_GUARDADAS + 3; v++) await pedir('PUT', `/partidas/pcsx2?base=${v}`, 'luis', `t${v}`);
  const versiones = (await (await pedir('GET', '/partidas/pcsx2/versiones', 'luis')).json()).versiones;
  assert.equal(versiones.length, VERSIONES_GUARDADAS);
  assert.equal(versiones[0].version, VERSIONES_GUARDADAS + 3);
  assert.ok(!existsSync(join(dir, '3', 'pcsx2', '1.zip')));
  assert.ok(existsSync(join(dir, '3', 'pcsx2', `${VERSIONES_GUARDADAS + 3}.zip`)));

  // Vacío no vale.
  assert.equal((await pedir('PUT', `/partidas/dolphin?base=0`, 'luis', '')).status, 400);
});
