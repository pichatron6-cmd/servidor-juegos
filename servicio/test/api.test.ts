import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { abrirDB } from '../src/db.ts';
import { crearApp } from '../src/app.ts';
import { cargarCatalogo } from '../src/emuladores.ts';
import { crearTailscale } from '../src/tailscale.ts';
import { decodificar } from '../src/rutas/invitaciones.ts';

const USUARIOS: Record<string, unknown> = {
  'Bearer t-admin': { id: 1, username: 'ader', role: 'admin', oauth_scopes: [], enabled: true },
  'Bearer t-ana': { id: 2, username: 'ana', role: 'editor', oauth_scopes: ['roms.read', 'roms.write'], enabled: true },
  'Bearer t-luis': { id: 3, username: 'luis', role: 'viewer', oauth_scopes: ['roms.read'], enabled: true },
  'Bearer t-nuevo': { id: 4, username: 'marta', role: 'user', oauth_scopes: ['roms.read', 'roms.write'], enabled: true },
};

const llamadas: string[] = [];
const borradosRomm: Array<{ roms: number[]; delete_from_fs: number[] }> = [];
const fetchFalso: typeof fetch = async (entrada, init) => {
  const url = String(entrada);
  llamadas.push(`${init?.method ?? 'GET'} ${url}`);
  const h = new Headers(init?.headers);
  if (url === 'http://romm.test/api/users/me') {
    const u = USUARIOS[h.get('authorization') ?? ''];
    return u ? Response.json(u) : new Response('no', { status: 401 });
  }
  if (url === 'http://romm.test/api/roms/delete' && init?.method === 'POST') {
    const u = USUARIOS[h.get('authorization') ?? ''] as { role: string; oauth_scopes: string[] } | undefined;
    if (!u || (u.role !== 'admin' && !u.oauth_scopes.includes('roms.write'))) return new Response('no', { status: 403 });
    const b = JSON.parse(String(init.body)) as { roms: number[]; delete_from_fs: number[] };
    borradosRomm.push(b);
    const faltan = b.roms.filter((id) => id >= 900);
    return Response.json({ successful_items: b.roms.length - faltan.length, failed_ids: faltan, errors: faltan.map((id) => (id === 999 ? `Failed to delete ROM ${id}: disco lleno` : `ROM with ID ${id} not found`)) });
  }
  if (url === 'https://api.tailscale.com/api/v2/oauth/token') return Response.json({ access_token: 'tok', expires_in: 3600 });
  if (url === 'https://api.tailscale.com/api/v2/tailnet/-/keys' && init?.method === 'POST') {
    const b = JSON.parse(String(init.body));
    assert.deepEqual(b.capabilities.devices.create.tags, ['tag:amigos']);
    assert.equal(b.capabilities.devices.create.reusable, false);
    return Response.json({ id: 'kABC', key: 'tskey-auth-kABC-secreto', expires: '2026-12-19T18:00:00Z' });
  }
  if (url.startsWith('https://api.tailscale.com/api/v2/tailnet/-/keys/') && init?.method === 'DELETE') return new Response(null, { status: 200 });
  if (url === 'https://api.github.com/repos/PCSX2/pcsx2/releases/latest')
    return Response.json({
      tag_name: 'v2.8.2',
      html_url: 'https://github.com/PCSX2/pcsx2/releases/tag/v2.8.2',
      published_at: '2026-11-01T00:00:00Z',
      assets: [
        { name: 'pcsx2-v2.8.2-windows-x64-Qt.7z', browser_download_url: 'https://x/w.7z', size: 10 },
        { name: 'pcsx2-v2.8.2-windows-x64-Qt-symbols.7z', browser_download_url: 'https://x/s.7z', size: 10 },
        { name: 'pcsx2-v2.8.2-linux-appimage-x64-Qt.AppImage', browser_download_url: 'https://x/l.AppImage', size: 20 },
        { name: 'pcsx2-v2.8.2-macos-Qt.tar.xz', browser_download_url: 'https://x/m.tar.xz', size: 30 },
      ],
    });
  if (url === 'https://api.github.com/repos/amigo/miemu/releases/latest')
    return Response.json({
      tag_name: 'v1.0',
      html_url: 'https://github.com/amigo/miemu/releases/tag/v1.0',
      published_at: '2026-12-01T00:00:00Z',
      assets: [{ name: 'miemu-windows-x64.zip', browser_download_url: 'https://x/miemu.zip', size: 5 }],
    });
  if (url.startsWith('https://api.github.com/')) return new Response('limite', { status: 403 });
  throw new Error(`URL inesperada en el test: ${url}`);
};

function montar(tsConfigurado = true, extra: { imagenes?: string; libreria?: string; partidas?: string } = {}) {
  const db = abrirDB(':memory:');
  const { app, emuladores } = crearApp({
    db,
    rommUrl: 'http://romm.test',
    catalogo: cargarCatalogo(fileURLToPath(new URL('../catalogo/emuladores.json', import.meta.url))),
    tailscale: crearTailscale({
      clientId: tsConfigurado ? 'id' : undefined,
      clientSecret: tsConfigurado ? 'secreto' : undefined,
      etiqueta: 'tag:amigos',
      fetcher: fetchFalso,
    }),
    servidor: { host: 'servidor', puerto: 80, nombre: 'Biblioteca de prueba' },
    fetcher: fetchFalso,
    ...extra,
  });
  const pedir = async (metodo: string, ruta: string, quien?: string, cuerpo?: unknown) => {
    const headers: Record<string, string> = {};
    if (quien) headers.authorization = `Bearer t-${quien}`;
    if (cuerpo !== undefined) headers['content-type'] = 'application/json';
    const crudo = cuerpo instanceof Uint8Array;
    if (crudo) headers['content-type'] = 'image/png';
    const res = await app.request(`/extra${ruta}`, { method: metodo, headers, body: cuerpo === undefined ? undefined : crudo ? cuerpo : JSON.stringify(cuerpo) });
    if (/^(image\/|application\/octet-stream)/.test(res.headers.get('content-type') ?? '')) return { status: res.status, json: null, bytes: new Uint8Array(await res.arrayBuffer()) };
    const txt = await res.text();
    return { status: res.status, json: txt ? JSON.parse(txt) : null };
  };
  return { db, pedir, emuladores };
}

test('salud sin sesión y rechazo sin token', async () => {
  const { pedir } = montar();
  assert.equal((await pedir('GET', '/salud')).status, 200);
  assert.equal((await pedir('GET', '/yo')).status, 401);
  assert.equal((await pedir('GET', '/yo', 'desconocido')).status, 401);
});

test('niveles a partir de RomM', async () => {
  const { pedir } = montar();
  assert.equal((await pedir('GET', '/yo', 'admin')).json.nivel, 'admin');
  assert.equal((await pedir('GET', '/yo', 'ana')).json.nivel, 'editor');
  assert.equal((await pedir('GET', '/yo', 'luis')).json.nivel, 'lector');
  assert.equal((await pedir('GET', '/yo', 'nuevo')).json.nivel, 'editor');
});

test('etiquetas: iniciales, crear solo admin o colaborador, marcar cualquiera, filtrar', async () => {
  const { pedir } = montar();
  const lista = await pedir('GET', '/etiquetas', 'luis');
  assert.equal(lista.json.etiquetas.length, 8);
  assert.equal((await pedir('POST', '/etiquetas', 'ana', { nombre: 'Favorito' })).status, 403);
  const nueva = await pedir('POST', '/etiquetas', 'admin', { nombre: 'Favorito', color: '#ff8800' });
  assert.equal(nueva.status, 201);
  assert.equal((await pedir('POST', '/etiquetas', 'admin', { nombre: 'favorito' })).status, 409);

  const ids = lista.json.etiquetas.map((e: { id: number }) => e.id);
  assert.equal((await pedir('PUT', '/juegos/10/etiquetas', 'luis', { etiquetas: [ids[0], ids[1]] })).status, 200);
  await pedir('PUT', '/juegos/11/etiquetas', 'luis', { etiquetas: [ids[0]] });
  assert.equal((await pedir('PUT', '/juegos/12/etiquetas', 'luis', { etiquetas: [9999] })).status, 400);

  assert.deepEqual((await pedir('GET', `/juegos?etiquetas=${ids[0]}`, 'luis')).json.roms, [10, 11]);
  assert.deepEqual((await pedir('GET', `/juegos?etiquetas=${ids[0]},${ids[1]}`, 'luis')).json.roms, [10]);

  // quitar una
  await pedir('PUT', '/juegos/10/etiquetas', 'luis', { etiquetas: [ids[1]] });
  assert.deepEqual((await pedir('GET', `/juegos?etiquetas=${ids[0]}`, 'luis')).json.roms, [11]);

  // borrar la etiqueta la quita de los juegos
  assert.equal((await pedir('DELETE', `/etiquetas/${ids[1]}`, 'admin')).status, 204);
  assert.deepEqual((await pedir('GET', '/juegos/10', 'luis')).json.etiquetas, []);
});

test('subida, emulador, notas, resumen y novedades', async () => {
  const { pedir } = montar();
  assert.equal((await pedir('POST', '/juegos/20/subido', 'luis', { nombre: 'Okami' })).status, 403);
  assert.equal((await pedir('POST', '/juegos/20/subido', 'ana', { nombre: 'Okami', consola: 'ps2' })).status, 201);
  assert.deepEqual((await pedir('GET', '/juegos?subido_por=ana', 'luis')).json.roms, [20]);

  assert.equal((await pedir('PUT', '/juegos/20/emulador', 'ana', { emulador: 'nope' })).status, 400);
  assert.equal((await pedir('PUT', '/juegos/20/emulador', 'ana', { emulador: 'pcsx2', ajustes: 'Vulkan, x3' })).status, 200);

  const nota = await pedir('POST', '/juegos/20/notas', 'luis', { texto: 'Va perfecto' });
  assert.equal(nota.status, 201);
  assert.equal((await pedir('PATCH', `/juegos/notas/${nota.json.id}`, 'ana', { texto: 'x' })).status, 403);
  assert.equal((await pedir('PATCH', `/juegos/notas/${nota.json.id}`, 'luis', { texto: 'Va perfecto en Vulkan' })).json.texto, 'Va perfecto en Vulkan');

  const ficha = await pedir('GET', '/juegos/20', 'luis');
  assert.equal(ficha.json.info.emulador, 'pcsx2');
  assert.equal(ficha.json.info.subido_por, 'ana');
  assert.equal(ficha.json.notas.length, 1);

  const resumen = await pedir('GET', '/juegos/resumen?roms=20,21', 'luis');
  assert.deepEqual(resumen.json['20'], { etiquetas: [], emulador: 'pcsx2', subido_por: 'ana', notas: 1 });
  assert.deepEqual(resumen.json['21'], { etiquetas: [], emulador: null, subido_por: null, notas: 0 });

  assert.equal((await pedir('PUT', '/novedades/destacado', 'ana', { rom_id: 20 })).status, 403);
  await pedir('PUT', '/novedades/destacado', 'admin', { rom_id: 20, texto: 'Juego de la semana' });
  const nov = await pedir('GET', '/novedades', 'luis');
  assert.equal(nov.json.destacado.rom_id, 20);
  assert.equal(nov.json.subidas[0].usuario, 'ana');
  assert.deepEqual(nov.json.actividad.map((a: { tipo: string }) => a.tipo), ['destacado', 'nota', 'subida']);

  assert.equal((await pedir('DELETE', `/juegos/notas/${nota.json.id}`, 'admin')).status, 204);
  assert.equal((await pedir('DELETE', '/juegos/20', 'admin')).status, 204);
  assert.equal((await pedir('GET', '/juegos/20', 'luis')).json.info, null);
});

test('ajuste de portada: lo ponen los editores y lo ve todo el grupo', async () => {
  const { pedir } = montar();
  assert.deepEqual((await pedir('GET', '/juegos/portadas', 'luis')).json, {});
  assert.equal((await pedir('PUT', '/juegos/30/portada', 'luis', { modo: 'rellenar' })).status, 403);
  assert.equal((await pedir('PUT', '/juegos/30/portada', 'ana', { modo: 'estirar' })).status, 400);
  assert.equal((await pedir('PUT', '/juegos/30/portada', 'ana', { modo: 'rellenar', zoom: 5 })).status, 400);
  const puesta = await pedir('PUT', '/juegos/30/portada', 'ana', { modo: 'rellenar', zoom: 1.4, x: 50, y: 20 });
  assert.equal(puesta.status, 200);
  assert.deepEqual((await pedir('GET', '/juegos/portadas', 'luis')).json, { '30': { modo: 'rellenar', zoom: 1.4, x: 50, y: 20 } });
  await pedir('PUT', '/juegos/30/portada', 'ana', { modo: 'encajar' });
  assert.deepEqual((await pedir('GET', '/juegos/portadas', 'luis')).json['30'], { modo: 'encajar', zoom: 1, x: 50, y: 50 });
  assert.equal((await pedir('DELETE', '/juegos/30/portada', 'ana')).status, 204);
  assert.deepEqual((await pedir('GET', '/juegos/portadas', 'luis')).json, {});
});

test('invitaciones con la API de Tailscale', async () => {
  const { pedir } = montar();
  assert.equal((await pedir('POST', '/invitaciones', 'ana', { para: 'Luis' })).status, 403);
  const inv = await pedir('POST', '/invitaciones', 'admin', { para: 'Luis', dias: 7 });
  assert.equal(inv.status, 201);
  const c = decodificar(inv.json.codigo);
  assert.equal(c.k, 'tskey-auth-kABC-secreto');
  assert.equal(c.h, 'servidor');
  assert.equal(c.para, 'Luis');

  const lista = await pedir('GET', '/invitaciones', 'admin');
  assert.equal(lista.json.invitaciones.length, 1);
  assert.ok(!JSON.stringify(lista.json).includes('secreto'), 'la clave no se guarda ni se lista');

  assert.equal((await pedir('DELETE', `/invitaciones/${inv.json.id}`, 'admin')).json.estado, 'revocada');
  assert.ok(llamadas.includes('DELETE https://api.tailscale.com/api/v2/tailnet/-/keys/kABC'));
});

test('invitaciones sin Tailscale configurado: clave pegada a mano', async () => {
  const { pedir } = montar(false);
  assert.equal((await pedir('POST', '/invitaciones', 'admin', { para: 'Marta' })).status, 503);
  assert.equal((await pedir('POST', '/invitaciones', 'admin', { para: 'Marta', clave: 'hola' })).status, 400);
  const inv = await pedir('POST', '/invitaciones', 'admin', { para: 'Marta', clave: 'tskey-auth-manual' });
  assert.equal(inv.status, 201);
  assert.equal(decodificar(inv.json.codigo).k, 'tskey-auth-manual');
});

test('emuladores: versiones de GitHub y errores', async () => {
  const { pedir, emuladores } = montar();
  await emuladores.comprobarTodos();
  const lista = (await pedir('GET', '/emuladores', 'luis')).json;
  const pcsx2 = lista.find((e: { id: string }) => e.id === 'pcsx2');
  assert.equal(pcsx2.version, 'v2.8.2');
  assert.deepEqual(pcsx2.descargas.map((d: { sistema: string; url: string }) => [d.sistema, d.url]), [
    ['windows', 'https://x/w.7z'],
    ['linux', 'https://x/l.AppImage'],
    ['macos', 'https://x/m.tar.xz'],
  ]);
  assert.deepEqual(pcsx2.consolas, ['ps2']);
  const cemu = lista.find((e: { id: string }) => e.id === 'cemu');
  assert.equal(cemu.version, null);
  assert.match(cemu.error, /403/);
  const dolphin = lista.find((e: { id: string }) => e.id === 'dolphin');
  assert.equal(dolphin.error, null);
  assert.equal((await pedir('GET', '/consolas', 'luis')).json.ps2.emulador, 'pcsx2');
});

test('rol colaborador: lo pone un admin y sube los permisos del servicio', async () => {
  const { pedir } = montar();
  // ana es editora en RomM
  assert.equal((await pedir('POST', '/etiquetas', 'ana', { nombre: 'Clásico' })).status, 403);
  assert.equal((await pedir('GET', '/actividad', 'ana')).status, 403);
  // solo un admin pone roles
  assert.equal((await pedir('PUT', '/roles/2', 'ana', { usuario: 'ana', nivel: 'colaborador' })).status, 403);
  assert.equal((await pedir('PUT', '/roles/2', 'admin', { usuario: 'ana', nivel: 'jefe' })).status, 400);
  assert.equal((await pedir('PUT', '/roles/2', 'admin', { usuario: 'ana', nivel: 'colaborador' })).status, 200);
  assert.equal((await pedir('GET', '/yo', 'ana')).json.nivel, 'colaborador');
  assert.deepEqual((await pedir('GET', '/roles', 'admin')).json.map((r: { usuario: string }) => r.usuario), ['ana']);

  // ya puede lo de colaborador...
  assert.equal((await pedir('POST', '/etiquetas', 'ana', { nombre: 'Clásico' })).status, 201);
  assert.equal((await pedir('PUT', '/novedades/destacado', 'ana', { rom_id: 5, texto: 'A jugar' })).status, 200);
  const act = await pedir('GET', '/actividad?tipo=etiqueta-creada', 'ana');
  assert.equal(act.status, 200);
  assert.equal(act.json.entradas[0].detalle.nombre, 'Clásico');
  assert.ok(act.json.tipos.includes('rol'));
  // ...pero no lo de admin
  assert.equal((await pedir('GET', '/invitaciones', 'ana')).status, 403);
  assert.equal((await pedir('GET', '/roles', 'ana')).status, 403);

  // un admin de RomM sigue siendo admin aunque tenga rol guardado
  await pedir('PUT', '/roles/1', 'admin', { usuario: 'ader', nivel: 'colaborador' });
  assert.equal((await pedir('GET', '/yo', 'admin')).json.nivel, 'admin');

  // quitar el rol (y quitarlo a quien no lo tiene no apunta nada)
  assert.equal((await pedir('PUT', '/roles/2', 'admin', { usuario: 'ana', nivel: null })).status, 200);
  await pedir('PUT', '/roles/3', 'admin', { usuario: 'luis', nivel: null });
  const cambios = (await pedir('GET', '/actividad?tipo=rol', 'admin')).json.entradas;
  assert.ok(!cambios.some((e: { detalle: { usuario: string } }) => e.detalle.usuario === 'luis'));
  assert.equal((await pedir('GET', '/yo', 'ana')).json.nivel, 'editor');
});

test('rol: con permiso se anota también el cambio que solo toca RomM', async () => {
  const { pedir } = montar();
  assert.equal((await pedir('PUT', '/roles/3', 'admin', { usuario: 'luis', nivel: null, permiso: 'jefe' })).status, 400);
  assert.equal((await pedir('PUT', '/roles/3', 'admin', { usuario: 'luis', nivel: null, permiso: 'subir' })).status, 200);
  assert.equal((await pedir('PUT', '/roles/3', 'admin', { usuario: 'luis', nivel: 'colaborador', permiso: 'colaborador' })).status, 200);
  const e = (await pedir('GET', '/actividad?tipo=rol', 'admin')).json.entradas;
  assert.deepEqual(
    e.map((x: { detalle: { usuario: string; nivel: string | null; permiso: string } }) => [x.detalle.usuario, x.detalle.nivel, x.detalle.permiso]),
    [['luis', 'colaborador', 'colaborador'], ['luis', null, 'subir']],
  );
});

test('actividad: filtros y paginación', async () => {
  const { pedir, db } = montar();
  for (let i = 0; i < 7; i++) db.prepare('INSERT INTO actividad (tipo, usuario, rom_id) VALUES (?, ?, ?)').run(i % 2 ? 'subida' : 'nota', i % 3 ? 'ana' : 'luis', i);
  const p1 = await pedir('GET', '/actividad?limite=3', 'admin');
  assert.equal(p1.json.entradas.length, 3);
  assert.equal(p1.json.hay_mas, true);
  const p2 = await pedir('GET', `/actividad?limite=10&antes_de=${p1.json.entradas[2].id}`, 'admin');
  assert.equal(p2.json.entradas.length, 4);
  assert.equal(p2.json.hay_mas, false);
  assert.ok((await pedir('GET', '/actividad?tipo=subida', 'admin')).json.entradas.every((e: { tipo: string }) => e.tipo === 'subida'));
  assert.ok((await pedir('GET', '/actividad?usuario=luis', 'admin')).json.entradas.every((e: { usuario: string }) => e.usuario === 'luis'));
  assert.equal((await pedir('GET', '/actividad?antes_de=x', 'admin')).status, 400);
});

test('consolas: catálogo, cambios del grupo, consolas nuevas, imagen y guías', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'consolas-'));
  const lib = mkdtempSync(join(tmpdir(), 'lib-'));
  const { pedir } = montar(true, { imagenes: join(dir, 'img'), libreria: lib });
  const todas = (await pedir('GET', '/consolas', 'luis')).json;
  assert.equal(todas.ps2.nombre, 'PlayStation 2');
  assert.deepEqual(todas.ps2.emuladores, ['pcsx2']);
  assert.equal(todas.ps2.emulador, 'pcsx2');
  assert.equal(todas.ps2.editada, false);

  // un editor no puede; un colaborador sí
  assert.equal((await pedir('PUT', '/consolas/ps2', 'ana', { descripcion: 'x' })).status, 403);
  await pedir('PUT', '/roles/2', 'admin', { usuario: 'ana', nivel: 'colaborador' });
  const cambio = await pedir('PUT', '/consolas/ps2', 'ana', {
    descripcion: 'La más vendida',
    color: '#123456',
    emuladores: ['retroarch', 'pcsx2'],
    guias: [{ titulo: 'Configurar mandos', texto: 'Paso 1…', enlace: 'https://example.com/guia' }],
  });
  assert.equal(cambio.status, 200);
  assert.equal(cambio.json.emulador, 'retroarch');
  assert.equal(cambio.json.nombre, 'PlayStation 2');
  assert.equal(cambio.json.guias[0].titulo, 'Configurar mandos');
  assert.equal(cambio.json.editada, true);
  assert.equal((await pedir('PUT', '/consolas/ps2', 'ana', { emuladores: ['inventado'] })).status, 400);
  assert.equal((await pedir('PUT', '/consolas/ps2', 'ana', { color: 'rojo' })).status, 400);
  assert.equal((await pedir('PUT', '/consolas/ps2', 'ana', { guias: [{ titulo: 'x', enlace: 'javascript:alert(1)' }] })).status, 400);
  assert.equal((await pedir('PUT', '/consolas/Mal Nombre', 'ana', { nombre: 'x' })).status, 400);

  // consola nueva que el catálogo no conoce
  const nueva = await pedir('PUT', '/consolas/switch2', 'ana', { nombre: 'Consola nueva', corto: 'NX2', color: '#ff0000' });
  assert.equal(nueva.json.nombre, 'Consola nueva');
  assert.deepEqual(nueva.json.emuladores, []);
  assert.ok((await pedir('GET', '/consolas', 'luis')).json.switch2);

  // imagen
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
  const conImg = await pedir('PUT', '/consolas/ps2/imagen', 'ana', png);
  assert.equal(conImg.status, 200);
  assert.match(conImg.json.imagen, /^\/extra\/consolas\/ps2\/imagen\?v=/);
  const bajada = await pedir('GET', '/consolas/ps2/imagen', 'luis');
  assert.deepEqual(bajada.bytes, png);
  assert.equal((await pedir('DELETE', '/consolas/ps2/imagen', 'ana')).json.imagen, null);
  assert.equal((await pedir('GET', '/consolas/ps2/imagen', 'luis')).status, 404);

  // restablecer
  assert.deepEqual((await pedir('DELETE', '/consolas/ps2', 'ana')).json.emuladores, ['pcsx2']);

  // borrar la carpeta: solo admin y solo vacía
  mkdirSync(join(lib, 'roms', 'switch2'), { recursive: true });
  writeFileSync(join(lib, 'roms', 'switch2', 'juego.nsp'), 'x');
  assert.equal((await pedir('DELETE', '/consolas/switch2/carpeta', 'ana')).status, 403);
  assert.equal((await pedir('DELETE', '/consolas/switch2/carpeta', 'admin')).status, 409);
  rmSync(join(lib, 'roms', 'switch2', 'juego.nsp'));
  assert.equal((await pedir('DELETE', '/consolas/switch2/carpeta', 'admin')).status, 204);
  assert.equal(existsSync(join(lib, 'roms', 'switch2')), false);
  assert.equal((await pedir('GET', '/consolas', 'luis')).json.switch2, undefined);
});

test('sugerencias: pedir, repetidas, votos, comentarios y estados', async () => {
  const { pedir } = montar();
  const s = await pedir('POST', '/sugerencias', 'luis', { titulo: 'Okami', consola: 'ps2', comentario: 'Un clásico' });
  assert.equal(s.status, 201);
  assert.equal(s.json.votos, 1);
  assert.equal(s.json.votada, true);
  // repetida (sin acentos ni mayúsculas)
  const rep = await pedir('POST', '/sugerencias', 'ana', { titulo: 'ÓKAMI' });
  assert.equal(rep.status, 409);
  assert.equal(rep.json.id, s.json.id);
  // votar y quitar voto
  assert.equal((await pedir('PUT', `/sugerencias/${s.json.id}/voto`, 'ana')).json.votos, 2);
  assert.equal((await pedir('PUT', `/sugerencias/${s.json.id}/voto`, 'ana')).json.votos, 2);
  assert.equal((await pedir('DELETE', `/sugerencias/${s.json.id}/voto`, 'ana')).json.votos, 1);
  // comentarios
  const k = await pedir('POST', `/sugerencias/${s.json.id}/comentarios`, 'ana', { texto: 'Yo también' });
  assert.equal(k.status, 201);
  assert.equal((await pedir('GET', `/sugerencias/${s.json.id}/comentarios`, 'luis')).json.length, 1);
  assert.equal((await pedir('DELETE', `/sugerencias/comentarios/${k.json.id}`, 'luis')).status, 403);
  // estados: solo colaborador o admin
  assert.equal((await pedir('PATCH', `/sugerencias/${s.json.id}`, 'ana', { estado: 'aceptada' })).status, 403);
  assert.equal((await pedir('PATCH', `/sugerencias/${s.json.id}`, 'admin', { estado: 'subida' })).status, 400);
  const sub = await pedir('PATCH', `/sugerencias/${s.json.id}`, 'admin', { estado: 'subida', rom_id: 4, respuesta: 'Ya está' });
  assert.equal(sub.json.estado, 'subida');
  assert.equal(sub.json.rom_id, 4);
  const lista = await pedir('GET', '/sugerencias?estado=subida', 'luis');
  assert.equal(lista.json.sugerencias.length, 1);
  assert.equal(lista.json.cuentas.subida, 1);
  assert.equal((await pedir('GET', '/sugerencias?estado=x', 'luis')).status, 400);
  // borrar: el autor ya no puede (no está abierta); un admin sí
  assert.equal((await pedir('DELETE', `/sugerencias/${s.json.id}`, 'luis')).status, 403);
  assert.equal((await pedir('DELETE', `/sugerencias/${s.json.id}`, 'admin')).status, 204);
  // una rechazada no bloquea volver a pedirla
  const otra = await pedir('POST', '/sugerencias', 'luis', { titulo: 'Ico' });
  await pedir('PATCH', `/sugerencias/${otra.json.id}`, 'admin', { estado: 'rechazada', respuesta: 'No cabe' });
  assert.equal((await pedir('POST', '/sugerencias', 'ana', { titulo: 'ico' })).status, 201);
});

test('partidas de un juego: subir, compartir, bajar y borrar', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'partidas-'));
  const { pedir } = montar(true, { partidas: dir });
  const datos = new Uint8Array([1, 2, 3, 4, 5]);
  const sub = await pedir('POST', '/partidas-juego/7?nombre=..%2F..%2Fmemcard.ps2&nota=Final', 'luis', datos);
  assert.equal(sub.status, 201);
  assert.equal(sub.json.nombre, 'memcard.ps2');
  assert.equal(sub.json.tamano, 5);
  assert.equal(sub.json.compartida, false);
  // otro no la ve hasta que se comparte
  assert.equal((await pedir('GET', '/partidas-juego/7', 'ana')).json.length, 0);
  assert.equal((await pedir('GET', `/partidas-juego/archivo/${sub.json.id}`, 'ana')).status, 404);
  assert.equal((await pedir('PATCH', `/partidas-juego/archivo/${sub.json.id}`, 'ana', { compartida: true })).status, 403);
  assert.equal((await pedir('PATCH', `/partidas-juego/archivo/${sub.json.id}`, 'luis', { compartida: true })).json.compartida, true);
  assert.equal((await pedir('GET', '/partidas-juego/7', 'ana')).json.length, 1);
  const bajada = await pedir('GET', `/partidas-juego/archivo/${sub.json.id}`, 'ana');
  assert.equal(bajada.status, 200);
  assert.deepEqual(bajada.bytes, datos);
  // vacío no
  assert.equal((await pedir('POST', '/partidas-juego/7?nombre=x', 'luis', new Uint8Array())).status, 400);
  // borrar: otro no, el dueño sí
  assert.equal((await pedir('DELETE', `/partidas-juego/archivo/${sub.json.id}`, 'ana')).status, 403);
  assert.equal((await pedir('DELETE', `/partidas-juego/archivo/${sub.json.id}`, 'luis')).status, 204);
  assert.equal((await pedir('GET', '/partidas-juego/7', 'luis')).json.length, 0);
});

test('emuladores propios: añadir, usar en consolas y juegos, cambiar y quitar', async () => {
  const { pedir } = montar();
  const nuevo = { nombre: 'Mi Emu', web: 'https://miemu.org', github: 'https://github.com/amigo/miemu', sistemas: ['windows', 'linux'], argumentos: '--fullscreen {juego}', consolas: ['ps2'] };
  assert.equal((await pedir('POST', '/emuladores', 'ana', nuevo)).status, 403);
  assert.equal((await pedir('POST', '/emuladores', 'luis', nuevo)).status, 403);
  assert.equal((await pedir('POST', '/emuladores', 'admin', { ...nuevo, nombre: 'PCSX2' })).status, 409);
  assert.equal((await pedir('POST', '/emuladores', 'admin', { ...nuevo, argumentos: '--fullscreen' })).status, 400);
  assert.equal((await pedir('POST', '/emuladores', 'admin', { ...nuevo, sistemas: [] })).status, 400);
  assert.equal((await pedir('POST', '/emuladores', 'admin', { ...nuevo, github: 'no es un repo' })).status, 400);
  const creado = await pedir('POST', '/emuladores', 'admin', nuevo);
  assert.equal(creado.status, 201);
  assert.equal(creado.json.id, 'mi-emu');
  assert.equal(creado.json.propio, true);
  assert.equal(creado.json.argumentos, '--fullscreen {juego}');
  assert.equal(creado.json.version, 'v1.0');
  assert.equal(creado.json.github, 'amigo/miemu');
  assert.deepEqual(creado.json.descargas.map((d: { sistema: string }) => d.sistema), ['windows']);
  assert.deepEqual(creado.json.consolas, ['ps2']);
  // La consola lo tiene detrás del recomendado, y un juego lo puede usar.
  assert.deepEqual((await pedir('GET', '/consolas', 'ana')).json.ps2.emuladores, ['pcsx2', 'mi-emu']);
  assert.equal((await pedir('PUT', '/consolas/snes', 'admin', { emuladores: ['mi-emu'] })).status, 200);
  assert.equal((await pedir('PUT', '/juegos/30/emulador', 'ana', { emulador: 'mi-emu' })).status, 200);
  const lista = (await pedir('GET', '/emuladores', 'ana')).json;
  assert.equal(lista.find((e: { id: string }) => e.id === 'pcsx2').propio, false);
  assert.deepEqual(lista.find((e: { id: string }) => e.id === 'mi-emu').consolas, ['ps2', 'snes']);
  // Cambiar
  assert.equal((await pedir('PATCH', '/emuladores/pcsx2', 'admin', { nombre: 'x' })).status, 403);
  const solo = await pedir('PATCH', '/emuladores/mi-emu', 'admin', { consolas: ['snes', 'n64'] });
  assert.deepEqual(solo.json.consolas, ['n64', 'snes']);
  assert.deepEqual((await pedir('GET', '/consolas', 'ana')).json.ps2.emuladores, ['pcsx2']);
  const cambiado = await pedir('PATCH', '/emuladores/mi-emu', 'admin', { nombre: 'Mi Emu Pro', github: null, argumentos: null });
  assert.equal(cambiado.status, 200);
  assert.equal(cambiado.json.nombre, 'Mi Emu Pro');
  assert.equal(cambiado.json.version, null);
  assert.equal(cambiado.json.argumentos, null);
  // Quitar: sale de las consolas y de los juegos
  assert.equal((await pedir('DELETE', '/emuladores/pcsx2', 'admin')).status, 403);
  assert.equal((await pedir('DELETE', '/emuladores/mi-emu', 'admin')).status, 200);
  assert.equal((await pedir('DELETE', '/emuladores/mi-emu', 'admin')).status, 404);
  const consolas = (await pedir('GET', '/consolas', 'ana')).json;
  assert.deepEqual(consolas.ps2.emuladores, ['pcsx2']);
  assert.deepEqual(consolas.snes.emuladores, []);
  assert.equal((await pedir('GET', '/juegos/30', 'ana')).json.info.emulador, null);
  const tipos = (await pedir('GET', '/actividad', 'admin')).json.entradas.map((a: { tipo: string }) => a.tipo);
  assert.ok(['emulador-anadido', 'emulador-editado', 'emulador-quitado'].every((t) => tipos.includes(t)));
});

test('tablón: escribir, editar, fijar, paginar y borrar', async () => {
  const { pedir } = montar();
  assert.equal((await pedir('POST', '/tablon', 'luis', { texto: '' })).status, 400);
  const a = await pedir('POST', '/tablon', 'luis', { texto: '¿Quién se apunta esta noche?' });
  assert.equal(a.status, 201);
  assert.equal(a.json.usuario, 'luis');
  assert.equal(a.json.fijado, false);
  for (let i = 0; i < 4; i++) await pedir('POST', '/tablon', 'ana', { texto: `mensaje ${i}` });
  // Solo el autor edita
  assert.equal((await pedir('PATCH', `/tablon/${a.json.id}`, 'ana', { texto: 'x' })).status, 403);
  const editado = await pedir('PATCH', `/tablon/${a.json.id}`, 'luis', { texto: '¿Quién se apunta mañana?' });
  assert.equal(editado.json.texto, '¿Quién se apunta mañana?');
  assert.ok(editado.json.editado_en);
  // Fijar: solo colaborador o admin
  assert.equal((await pedir('PUT', `/tablon/${a.json.id}/fijado`, 'ana')).status, 403);
  assert.equal((await pedir('PUT', `/tablon/${a.json.id}/fijado`, 'admin')).json.fijado, true);
  // Paginación
  const p1 = (await pedir('GET', '/tablon?limite=2', 'ana')).json;
  assert.deepEqual(p1.mensajes.map((m: { texto: string }) => m.texto), ['mensaje 3', 'mensaje 2']);
  assert.equal(p1.hay_mas, true);
  assert.equal(p1.fijados.length, 1);
  assert.equal(p1.ultimo, p1.mensajes[0].id);
  const p2 = (await pedir('GET', `/tablon?limite=10&antes_de=${p1.mensajes[1].id}`, 'ana')).json;
  assert.equal(p2.mensajes.length, 3);
  assert.equal(p2.hay_mas, false);
  assert.equal((await pedir('GET', '/tablon/ultimo', 'luis')).json.ultimo, p1.ultimo);
  // Borrar: el autor o un colaborador/admin
  assert.equal((await pedir('DELETE', `/tablon/${a.json.id}`, 'ana')).status, 403);
  assert.equal((await pedir('DELETE', `/tablon/${p1.mensajes[0].id}`, 'admin')).status, 200);
  assert.equal((await pedir('DELETE', `/tablon/${a.json.id}`, 'luis')).status, 200);
  const fin = (await pedir('GET', '/tablon', 'luis')).json;
  assert.equal(fin.mensajes.length, 3);
  assert.equal(fin.fijados.length, 0);
  assert.equal((await pedir('DELETE', '/tablon/9999', 'luis')).status, 404);
});

test('guías de emuladores: base, editar, consejos, votos y permisos', async () => {
  const { pedir } = montar();
  const lista = (await pedir('GET', '/guias', 'luis')).json;
  const melon = lista.find((g: { emulador: string }) => g.emulador === 'melonds');
  assert.deepEqual(melon, { emulador: 'melonds', tiene_guia: true, del_grupo: false, editado_por: null, editado_en: null, consejos: 0 });
  assert.equal((await pedir('GET', '/guias/nope', 'luis')).status, 404);
  const base = (await pedir('GET', '/guias/melonds', 'luis')).json;
  assert.match(base.texto, /Nintendo DS/);
  assert.equal(base.del_grupo, false);
  // Cualquiera la mejora
  assert.equal((await pedir('PUT', '/guias/melonds', 'luis', { texto: '' })).status, 400);
  assert.equal((await pedir('PUT', '/guias/melonds', 'luis', { texto: '## Mi guía\n- Paso 1' })).status, 200);
  assert.equal((await pedir('PUT', '/guias/melonds', 'ana', { texto: '## Mi guía\n- Paso 1\n- Paso 2' })).status, 200);
  const editada = (await pedir('GET', '/guias/melonds', 'luis')).json;
  assert.equal(editada.texto, '## Mi guía\n- Paso 1\n- Paso 2');
  assert.equal(editada.editado_por, 'ana');
  assert.equal(editada.ediciones, 2);
  assert.ok(editada.base.length > 50);
  // Consejos y votos
  assert.equal((await pedir('POST', '/guias/melonds/consejos', 'luis', { texto: 'x', tipo: 'raro' })).status, 400);
  const k1 = (await pedir('POST', '/guias/melonds/consejos', 'luis', { texto: 'Pon la escala x3', tipo: 'rendimiento' })).json.id;
  const k2 = (await pedir('POST', '/guias/melonds/consejos', 'ana', { texto: 'El táctil va con el ratón', tipo: 'controles' })).json.id;
  await pedir('PUT', `/guias/consejos/${k2}/util`, 'luis');
  await pedir('PUT', `/guias/consejos/${k2}/util`, 'luis');
  await pedir('PUT', `/guias/consejos/${k2}/util`, 'admin');
  const conVotos = (await pedir('GET', '/guias/melonds', 'luis')).json.consejos;
  assert.deepEqual(conVotos.map((k: { id: number; utiles: number; util: boolean }) => [k.id, k.utiles, k.util]), [[k2, 2, true], [k1, 0, false]]);
  await pedir('DELETE', `/guias/consejos/${k2}/util`, 'luis');
  assert.equal((await pedir('GET', '/guias/melonds', 'luis')).json.consejos[0].utiles, 1);
  // Borrar: autor o colaborador
  assert.equal((await pedir('DELETE', `/guias/consejos/${k1}`, 'ana')).status, 403);
  assert.equal((await pedir('DELETE', `/guias/consejos/${k1}`, 'luis')).status, 200);
  assert.equal((await pedir('DELETE', `/guias/consejos/${k2}`, 'admin')).status, 200);
  // Volver a la base: solo colaborador
  assert.equal((await pedir('DELETE', '/guias/melonds', 'ana')).status, 403);
  assert.equal((await pedir('DELETE', '/guias/melonds', 'admin')).status, 200);
  assert.equal((await pedir('GET', '/guias/melonds', 'luis')).json.del_grupo, false);
  // Emuladores propios también tienen guía (vacía al principio)
  await pedir('POST', '/emuladores', 'admin', { nombre: 'Mi Emu', sistemas: ['windows'] });
  assert.equal((await pedir('GET', '/guias/mi-emu', 'luis')).json.texto, '');
  assert.equal((await pedir('PUT', '/guias/mi-emu', 'luis', { texto: 'Se configura así' })).status, 200);
  await pedir('DELETE', '/emuladores/mi-emu', 'admin');
  assert.equal((await pedir('GET', '/guias/mi-emu', 'luis')).status, 404);
});

test('borrar un juego por completo: en RomM y todo lo nuestro', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'borrar-'));
  try {
    const { pedir, db } = montar(true, { partidas: dir });
    await pedir('POST', '/juegos/40/subido', 'ana', { nombre: 'Okami', consola: 'ps2' });
    await pedir('PUT', '/juegos/40/etiquetas', 'luis', { etiquetas: [1] });
    await pedir('PUT', '/juegos/40/emulador', 'ana', { emulador: 'pcsx2' });
    await pedir('PUT', '/juegos/40/portada', 'ana', { modo: 'rellenar' });
    await pedir('POST', '/juegos/40/notas', 'luis', { texto: 'Genial' });
    await pedir('PUT', '/novedades/destacado', 'admin', { rom_id: 40 });
    const sub = await pedir('POST', '/partidas-juego/40?nombre=memcard.ps2', 'luis', new Uint8Array([1, 2, 3]));
    assert.equal(sub.status, 201);
    assert.ok(existsSync(join(dir, 'juegos', `${sub.json.id}.bin`)));
    const sug = await pedir('POST', '/sugerencias', 'luis', { titulo: 'Okami' });
    await pedir('PATCH', `/sugerencias/${sug.json.id}`, 'admin', { estado: 'subida', rom_id: 40 });

    // Ni otro editor ni un lector pueden; quien lo subió sí.
    assert.equal((await pedir('DELETE', '/juegos/40', 'nuevo')).status, 403);
    assert.equal((await pedir('DELETE', '/juegos/40', 'luis')).status, 403);
    borradosRomm.length = 0;
    assert.equal((await pedir('DELETE', '/juegos/40', 'ana')).status, 204);
    assert.deepEqual(borradosRomm, [{ roms: [40], delete_from_fs: [40] }]);

    for (const t of ['juego_etiquetas', 'juego_info', 'juego_portada', 'notas', 'destacados', 'actividad', 'partidas_juego'])
      assert.equal((db.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE rom_id = 40`).get() as { n: number }).n, 0, t);
    assert.ok(!existsSync(join(dir, 'juegos', `${sub.json.id}.bin`)));
    const s2 = db.prepare('SELECT estado, rom_id FROM sugerencias WHERE id = ?').get(sug.json.id) as { estado: string; rom_id: number | null };
    assert.deepEqual({ ...s2 }, { estado: 'aceptada', rom_id: null });
    assert.equal((await pedir('GET', '/novedades', 'luis')).json.destacado, null);

    // Un juego que nadie registró como subido: solo el admin. Si RomM ya no lo tiene, se limpia igual.
    await pedir('PUT', '/juegos/901/etiquetas', 'luis', { etiquetas: [2] });
    assert.equal((await pedir('DELETE', '/juegos/901', 'ana')).status, 403);
    assert.equal((await pedir('DELETE', '/juegos/901', 'admin')).status, 204);
    assert.deepEqual((await pedir('GET', '/juegos/901', 'luis')).json.etiquetas, []);

    // Si RomM falla de verdad, no se borra nada nuestro.
    await pedir('PUT', '/juegos/999/etiquetas', 'luis', { etiquetas: [2] });
    assert.equal((await pedir('DELETE', '/juegos/999', 'admin')).status, 502);
    assert.equal((await pedir('GET', '/juegos/999', 'luis')).json.etiquetas.length, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
