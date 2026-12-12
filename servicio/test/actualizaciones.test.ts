import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { abrirDB } from '../src/db.ts';
import { crearApp } from '../src/app.ts';
import { cargarCatalogo } from '../src/emuladores.ts';
import { crearTailscale } from '../src/tailscale.ts';
import { compararVersiones } from '../src/rutas/actualizaciones.ts';

const USUARIOS: Record<string, unknown> = {
  'Bearer t-admin': { id: 1, username: 'ader', role: 'admin', oauth_scopes: [], enabled: true },
  'Bearer t-luis': { id: 3, username: 'luis', role: 'viewer', oauth_scopes: ['roms.read'], enabled: true },
};

const version = '0.2.0';
const pedidas: string[] = [];
const fetchFalso: typeof fetch = async (entrada, init) => {
  const url = String(entrada);
  const h = new Headers(init?.headers);
  if (url === 'http://romm.test/api/users/me') {
    const u = USUARIOS[h.get('authorization') ?? ''];
    return u ? Response.json(u) : new Response('no', { status: 401 });
  }
  pedidas.push(url);
  assert.equal(h.get('authorization'), 'Bearer gh-token');
  if (url === 'https://api.github.com/repos/yo/repo/releases/latest')
    return Response.json({
      tag_name: `app-v${version}`,
      body: 'Novedades',
      published_at: '2026-12-12T00:00:00Z',
      assets: [
        { id: 1, name: 'actualizacion-linux-x86_64-appimage.json', url: 'https://api.github.com/assets/1' },
        { id: 2, name: 'el-baul-linux-x86_64-appimage.AppImage', url: 'https://api.github.com/assets/2' },
        { id: 3, name: 'El Baúl_0.2.0_x64-setup.exe', url: 'https://api.github.com/assets/3' },
      ],
    });
  if (url === 'https://api.github.com/assets/1') {
    assert.equal(h.get('accept'), 'application/octet-stream');
    return Response.json({ plataforma: 'linux-x86_64-appimage', archivo: 'el-baul-linux-x86_64-appimage.AppImage', firma: 'FIRMA' });
  }
  if (url === 'https://api.github.com/assets/2') return new Response('binario-appimage');
  throw new Error(`URL inesperada: ${url}`);
};

function montar() {
  const dir = mkdtempSync(join(tmpdir(), 'app-'));
  const { app } = crearApp({
    db: abrirDB(':memory:'),
    rommUrl: 'http://romm.test',
    catalogo: cargarCatalogo(fileURLToPath(new URL('../catalogo/emuladores.json', import.meta.url))),
    tailscale: crearTailscale({ etiqueta: 'tag:amigos', fetcher: fetchFalso }),
    servidor: { host: 'servidor', puerto: 80, nombre: 'Prueba' },
    githubToken: 'gh-token',
    fetcher: fetchFalso,
    app: { dir, repo: 'yo/repo' },
  });
  const pedir = (metodo: string, ruta: string, quien: string) => app.request(`/extra${ruta}`, { method: metodo, headers: { authorization: `Bearer t-${quien}` } });
  return { dir, pedir };
}

test('versiones', () => {
  assert.ok(compararVersiones('0.10.0', '0.9.9') > 0);
  assert.equal(compararVersiones('1.0.0', '1.0'), 0);
  assert.ok(compararVersiones('0.1.0', '0.2.0') < 0);
});

test('actualizaciones: se bajan de GitHub y se sirven con el formato de Tauri', async () => {
  const { dir, pedir } = montar();
  // Aún no hay nada.
  assert.equal((await pedir('GET', '/app/actualizacion/linux-x86_64-appimage/0.1.0?base=http://127.0.0.1:5555', 'luis')).status, 204);
  assert.equal((await pedir('POST', '/app/comprobar', 'luis')).status, 403);
  const c = await (await pedir('POST', '/app/comprobar', 'admin')).json();
  assert.equal(c.version, '0.2.0');
  assert.deepEqual(c.plataformas, ['linux-x86_64-appimage']);
  assert.equal(readFileSync(join(dir, '0.2.0', 'el-baul-linux-x86_64-appimage.AppImage'), 'utf8'), 'binario-appimage');

  const r = await pedir('GET', '/app/actualizacion/linux-x86_64-appimage/0.1.0?base=http://127.0.0.1:5555', 'luis');
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.version, '0.2.0');
  assert.equal(j.signature, 'FIRMA');
  assert.equal(j.url, 'http://127.0.0.1:5555/extra/app/archivos/0.2.0/el-baul-linux-x86_64-appimage.AppImage');
  // Ya al día, otra plataforma o base rara.
  assert.equal((await pedir('GET', '/app/actualizacion/linux-x86_64-appimage/0.2.0?base=http://127.0.0.1:5555', 'luis')).status, 204);
  assert.equal((await pedir('GET', '/app/actualizacion/windows-x86_64-nsis/0.1.0?base=http://127.0.0.1:5555', 'luis')).status, 204);
  assert.equal((await pedir('GET', '/app/actualizacion/linux-x86_64-appimage/0.1.0?base=http://malo.com', 'luis')).status, 400);

  const b = await pedir('GET', '/app/archivos/0.2.0/el-baul-linux-x86_64-appimage.AppImage', 'luis');
  assert.equal(await b.text(), 'binario-appimage');
  assert.equal((await pedir('GET', '/app/archivos/0.2.0/..%2Fultima.json', 'luis')).status, 404);

  // Misma versión: no se vuelve a bajar nada.
  const antes = pedidas.length;
  await pedir('POST', '/app/comprobar', 'admin');
  assert.equal(pedidas.length, antes + 1);

});
