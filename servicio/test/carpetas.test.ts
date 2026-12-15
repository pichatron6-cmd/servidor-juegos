import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { abrirDB } from '../src/db.ts';
import { crearApp } from '../src/app.ts';
import { cargarCatalogo } from '../src/emuladores.ts';
import { crearTailscale } from '../src/tailscale.ts';
import { moverCarpeta, rutaSegura } from '../src/rutas/carpetas.ts';

const USUARIOS: Record<string, unknown> = {
  'Bearer t-admin': { id: 1, username: 'ader', role: 'admin', oauth_scopes: [], enabled: true },
  'Bearer t-ana': { id: 2, username: 'ana', role: 'editor', oauth_scopes: ['roms.read', 'roms.write'], enabled: true },
  'Bearer t-pepe': { id: 5, username: 'pepe', role: 'editor', oauth_scopes: ['roms.read', 'roms.write'], enabled: true },
  'Bearer t-luis': { id: 3, username: 'luis', role: 'viewer', oauth_scopes: ['roms.read'], enabled: true },
};

const fetchFalso: typeof fetch = async (entrada, init) => {
  const u = USUARIOS[new Headers(init?.headers).get('authorization') ?? ''];
  if (String(entrada) === 'http://romm.test/api/users/me') return u ? Response.json(u) : new Response('no', { status: 401 });
  throw new Error(`URL inesperada: ${entrada}`);
};

function montar(conLibreria = true) {
  const libreria = mkdtempSync(join(tmpdir(), 'biblio-'));
  if (conLibreria) mkdirSync(join(libreria, 'roms', 'ps3'), { recursive: true });
  const { app } = crearApp({
    db: abrirDB(':memory:'),
    rommUrl: 'http://romm.test',
    catalogo: cargarCatalogo(fileURLToPath(new URL('../catalogo/emuladores.json', import.meta.url))),
    tailscale: crearTailscale({ etiqueta: 'tag:amigos', fetcher: fetchFalso }),
    servidor: { host: 'servidor', puerto: 80, nombre: 'Prueba' },
    fetcher: fetchFalso,
    libreria,
  });
  const pedir = async (metodo: string, ruta: string, quien: string, cuerpo?: unknown) => {
    const headers: Record<string, string> = { authorization: `Bearer t-${quien}` };
    let body: BodyInit | undefined;
    if (typeof cuerpo === 'string') body = cuerpo;
    else if (cuerpo !== undefined) {
      headers['content-type'] = 'application/json';
      body = JSON.stringify(cuerpo);
    }
    const res = await app.request(`/extra${ruta}`, { method: metodo, headers, body });
    const txt = await res.text();
    return { status: res.status, json: txt ? JSON.parse(txt) : null };
  };
  return { libreria, pedir };
}

test('rutas seguras', () => {
  assert.equal(rutaSegura('PS3_GAME/USRDIR/EBOOT.BIN'), 'PS3_GAME/USRDIR/EBOOT.BIN');
  for (const mala of ['../x', 'a/../b', '/abs', 'a//b', 'C:x', 'a\\b', 'fin.', 'fin ', '', 'a/./b']) {
    assert.equal(rutaSegura(mala), null, mala);
  }
});

test('subir una carpeta por trozos, reanudar y terminar', async () => {
  const { libreria, pedir } = montar();
  const archivos = [
    { ruta: 'PS3_GAME/USRDIR/EBOOT.BIN', tamano: 10 },
    { ruta: 'PS3_GAME/PARAM.SFO', tamano: 4 },
    { ruta: 'vacio.txt', tamano: 0 },
  ];
  assert.equal((await pedir('POST', '/carpetas', 'luis', { consola: 'ps3', nombre: 'Juego', archivos })).status, 403);
  assert.equal((await pedir('POST', '/carpetas', 'ana', { consola: 'ps3', nombre: '..', archivos })).status, 400);
  assert.equal(
    (await pedir('POST', '/carpetas', 'ana', { consola: 'ps3', nombre: 'J', archivos: [{ ruta: 'a', tamano: 1 }, { ruta: 'a/b', tamano: 1 }] })).status,
    400,
  );
  const creada = await pedir('POST', '/carpetas', 'ana', { consola: 'ps3', nombre: 'Juego (EU)', archivos });
  assert.equal(creada.status, 201);
  const id = creada.json.id;

  // otra persona no puede tocarla
  assert.equal((await pedir('GET', `/carpetas/${id}`, 'pepe')).status, 403);

  assert.equal((await pedir('PUT', `/carpetas/${id}/archivos/0?desde=0`, 'ana', '0123')).status, 200);
  // un trozo que no empieza donde toca: 409 con lo recibido
  const mal = await pedir('PUT', `/carpetas/${id}/archivos/0?desde=0`, 'ana', '0123');
  assert.equal(mal.status, 409);
  assert.equal(mal.json.recibido, 4);
  // más de lo que mide el archivo
  assert.equal((await pedir('PUT', `/carpetas/${id}/archivos/1?desde=0`, 'ana', '123456')).status, 400);

  // terminar antes de tiempo
  assert.equal((await pedir('POST', `/carpetas/${id}/terminar`, 'ana')).status, 409);

  const estado = await pedir('GET', `/carpetas/${id}`, 'ana');
  assert.deepEqual(estado.json.archivos.map((a: { recibido: number }) => a.recibido), [4, 0, 0]);

  assert.equal((await pedir('PUT', `/carpetas/${id}/archivos/0?desde=4`, 'ana', '456789')).json.recibido, 10);
  assert.equal((await pedir('PUT', `/carpetas/${id}/archivos/1?desde=0`, 'ana', 'SFO!')).json.recibido, 4);

  const fin = await pedir('POST', `/carpetas/${id}/terminar`, 'ana');
  assert.equal(fin.status, 200);
  const juego = join(libreria, 'roms', 'ps3', 'Juego (EU)');
  assert.equal(readFileSync(join(juego, 'PS3_GAME/USRDIR/EBOOT.BIN'), 'utf8'), '0123456789');
  assert.equal(readFileSync(join(juego, 'PS3_GAME/PARAM.SFO'), 'utf8'), 'SFO!');
  assert.ok(existsSync(join(juego, 'vacio.txt')));
  assert.deepEqual(readdirSync(join(libreria, '.sidape-subidas')), []);

  // ya existe un juego con ese nombre
  assert.equal((await pedir('POST', '/carpetas', 'ana', { consola: 'ps3', nombre: 'Juego (EU)', archivos })).status, 409);
});

test('una consola sin carpeta se crea al terminar; cancelar borra la espera', async () => {
  const { libreria, pedir } = montar();
  const a = await pedir('POST', '/carpetas', 'ana', { consola: 'win', nombre: 'Juego PC', archivos: [{ ruta: 'juego.exe', tamano: 2 }] });
  await pedir('PUT', `/carpetas/${a.json.id}/archivos/0?desde=0`, 'ana', 'MZ');
  assert.equal((await pedir('POST', `/carpetas/${a.json.id}/terminar`, 'ana')).status, 200);
  assert.ok(existsSync(join(libreria, 'roms', 'win', 'Juego PC', 'juego.exe')));

  const b = await pedir('POST', '/carpetas', 'ana', { consola: 'ps3', nombre: 'Otro', archivos: [{ ruta: 'x', tamano: 2 }] });
  assert.equal((await pedir('DELETE', `/carpetas/${b.json.id}`, 'admin')).status, 204);
  assert.equal((await pedir('GET', `/carpetas/${b.json.id}`, 'ana')).status, 404);
});

test('sin biblioteca montada responde 503', async () => {
  const { pedir } = montar(false);
  const r = await pedir('POST', '/carpetas', 'ana', { consola: 'ps3', nombre: 'J', archivos: [{ ruta: 'x', tamano: 1 }] });
  assert.equal(r.status, 503);
});

test('moverCarpeta mueve entre discos distintos (EXDEV) copiando y borrando', async (t) => {
  // /dev/shm es otro sistema de archivos que tmpdir() en casi todos los Linux
  if (!existsSync('/dev/shm') || statSync('/dev/shm').dev === statSync(tmpdir()).dev) {
    t.skip('no hay dos sistemas de archivos distintos');
    return;
  }
  const origen = mkdtempSync(join('/dev/shm', 'origen-'));
  mkdirSync(join(origen, 'sub'));
  writeFileSync(join(origen, 'sub', 'juego.bin'), 'datos');
  const destino = join(mkdtempSync(join(tmpdir(), 'destino-')), 'Juego');
  await moverCarpeta(origen, destino);
  assert.equal(readFileSync(join(destino, 'sub', 'juego.bin'), 'utf8'), 'datos');
  assert.equal(existsSync(origen), false);
});
