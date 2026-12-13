// RomM de mentira para probar la interfaz en el navegador sin servidor real.
//   1. cd servicio && RUTA_DB=/tmp/dev.db ROMM_URL=http://127.0.0.1:8787 npm run dev   (servicio propio en :3000)
//   2. cd app && npm run romm-falso                                                  (este archivo en :8787)
//   3. cd app && npm run dev  y abre http://localhost:1420 → "Estoy en la red de casa"
// Cualquier usuario y contraseña valen; "lector" entra sin permiso de subida.
// /extra/* se reenvía al servicio propio, como hace Caddy en el servidor.
import { createServer, request } from 'node:http';

const PUERTO = Number(process.env.PUERTO ?? 8787);
const SERVICIO = process.env.SERVICIO ?? 'http://127.0.0.1:3000';

const plataformas = [
  { id: 1, slug: 'ps2', fs_slug: 'ps2', name: 'PlayStation 2', display_name: 'PlayStation 2' },
  { id: 2, slug: 'ps3', fs_slug: 'ps3', name: 'PlayStation 3', display_name: 'PlayStation 3' },
  { id: 3, slug: 'psp', fs_slug: 'psp', name: 'PSP', display_name: 'PSP' },
  { id: 4, slug: 'ngc', fs_slug: 'ngc', name: 'GameCube', display_name: 'GameCube' },
  { id: 5, slug: 'wii', fs_slug: 'wii', name: 'Wii', display_name: 'Wii' },
  { id: 6, slug: 'xbox', fs_slug: 'xbox', name: 'Xbox', display_name: 'Xbox' },
  { id: 7, slug: 'win', fs_slug: 'win', name: 'PC (Windows)', display_name: 'PC' },
];
const nombres = {
  1: ['Shadow of the Colossus', 'Gran Turismo 4', 'Ico', 'Okami', 'Kingdom Hearts', 'Final Fantasy X', 'Metal Gear Solid 3', 'Silent Hill 2', 'Persona 4', 'Katamari Damacy'],
  2: ['Persona 5', 'Demon’s Souls', 'Uncharted 2'],
  3: ['Patapon', 'Lumines', 'Crisis Core'],
  4: ['Metroid Prime', 'Wind Waker'],
  5: ['Super Mario Galaxy', 'Xenoblade Chronicles'],
  6: ['Halo 2', 'Jet Set Radio Future'],
  7: ['Half-Life 2'],
};
const colores = ['#6b7f8c', '#c9a86a', '#a8b4a0', '#e0d2b0', '#6a8fc4', '#7ab0c8', '#7f8a5a', '#8a8a8a', '#e0c25a', '#d48ab0', '#c4645a'];
let siguienteId = 1;
const roms = [];
for (const [pid, lista] of Object.entries(nombres)) {
  for (const n of lista) {
    const id = siguienteId++;
    const p = plataformas.find((x) => x.id === Number(pid));
    roms.push({
      id,
      name: n,
      fs_name: `${n} (Europe).iso`,
      platform_id: p.id,
      platform_slug: p.slug,
      platform_display_name: p.display_name,
      fs_size_bytes: Math.round((1 + (id % 7)) * 0.6 * 1024 ** 3),
      summary: `${n}: descripción de prueba del juego para ver cómo queda la ficha.`,
      path_cover_small: `/assets/portada/${id}.svg`,
      path_cover_large: `/assets/portada/${id}.svg`,
      url_cover: null,
      regions: ['Europe'],
      languages: ['es'],
      has_multiple_files: p.slug === 'ps3',
      created_at: new Date(Date.now() - id * 3600_000).toISOString(),
      igdb_id: 1000 + id,
      ss_id: null,
      metadatum: { genres: ['Aventura'], first_release_date: Date.UTC(2000 + (id % 12), 0, 1) },
      merged_screenshots: [],
    });
  }
}

function portada(id) {
  const r = roms.find((x) => x.id === id);
  const c = colores[id % colores.length];
  const t = (r?.name ?? '?').replace(/&/g, '&amp;').replace(/</g, '&lt;');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="400"><rect width="300" height="400" fill="${c}"/><rect x="18" y="18" width="264" height="364" rx="10" fill="none" stroke="#0002" stroke-width="4"/><text x="24" y="370" font-family="sans-serif" font-weight="700" font-size="26" fill="#0f1115">${t}</text></svg>`;
}

const subidas = new Map();
const grupos = [
  { id: 1, name: 'Viewer', system_key: 'viewer', is_default: true },
  { id: 2, name: 'Editor', system_key: 'editor', is_default: false },
];
const cuentas = [
  { id: 1, username: 'ader', enabled: true, role: 'admin', permission_group_id: null, last_active: new Date().toISOString(), created_at: new Date().toISOString() },
  { id: 2, username: 'lector', enabled: true, role: 'user', permission_group_id: 1, last_active: null, created_at: new Date().toISOString() },
];
const soportadas = [
  ['psx', 'PlayStation'], ['ps4', 'PlayStation 4'], ['wiiu', 'Wii U'], ['3ds', 'Nintendo 3DS'], ['nds', 'Nintendo DS'], ['snes', 'Super Nintendo'],
  ['genesis', 'Sega Mega Drive'], ['dc', 'Dreamcast'], ['saturn', 'Sega Saturn'], ['nds', 'Nintendo DS'],
].map(([fs_slug, name]) => ({ slug: fs_slug, fs_slug, name }));

function json(res, estado, datos) {
  res.writeHead(estado, { 'content-type': 'application/json' });
  res.end(JSON.stringify(datos));
}

function usuario(req) {
  const a = req.headers.authorization ?? '';
  if (a.startsWith('Basic ')) return Buffer.from(a.slice(6), 'base64').toString().split(':')[0];
  if (a.startsWith('Bearer ')) return a.slice(7).split('.')[0];
  return null;
}

function leer(req) {
  return new Promise((ok) => {
    const trozos = [];
    req.on('data', (c) => trozos.push(c));
    req.on('end', () => ok(Buffer.concat(trozos)));
  });
}

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const ruta = url.pathname;

  if (ruta.startsWith('/extra/')) {
    const p = request(SERVICIO + req.url, { method: req.method, headers: req.headers }, (r) => {
      res.writeHead(r.statusCode, r.headers);
      r.pipe(res);
    });
    p.on('error', () => json(res, 502, { error: 'El servicio propio no está arrancado en ' + SERVICIO }));
    req.pipe(p);
    return;
  }
  if (ruta.startsWith('/assets/portada/')) {
    res.writeHead(200, { 'content-type': 'image/svg+xml' });
    return res.end(portada(Number(ruta.split('/').pop().replace('.svg', ''))));
  }
  if (ruta === '/api/token' && req.method === 'POST') {
    const f = new URLSearchParams((await leer(req)).toString());
    const u = f.get('username') ?? f.get('refresh_token')?.split('.')[0] ?? 'ader';
    return json(res, 200, { access_token: `${u}.acceso`, refresh_token: `${u}.refresco`, token_type: 'bearer', expires: 1800 });
  }
  const u = usuario(req);
  if (!u) return json(res, 401, { detail: 'Not authenticated' });

  if (ruta === '/api/users/me') {
    // Las cuentas creadas en Administrar entran con sus permisos; cualquier otro nombre entra como admin (salvo "lector").
    const c = cuentas.find((x) => x.username === u);
    const admin = c ? c.role === 'admin' : u !== 'lector';
    const editor = !admin && c?.permission_group_id === 2;
    if (c && !c.enabled) return json(res, 401, { detail: 'Disabled' });
    return json(res, 200, {
      id: c?.id ?? (u === 'lector' ? 2 : 1),
      username: u,
      enabled: true,
      role: admin ? 'admin' : 'user',
      permission_group_id: c?.permission_group_id ?? null,
      oauth_scopes: admin
        ? ['me.read', 'roms.read', 'roms.write', 'platforms.read', 'platforms.write', 'assets.read', 'tasks.run', 'users.read', 'users.write']
        : editor
          ? ['me.read', 'roms.read', 'roms.write', 'platforms.read', 'platforms.write', 'assets.read']
          : ['me.read', 'roms.read', 'platforms.read'],
    });
  }
  if (ruta === '/api/platforms/supported') return json(res, 200, soportadas);
  if (ruta === '/api/platforms' && req.method === 'POST') {
    const { fs_slug } = JSON.parse((await leer(req)).toString());
    if (!plataformas.some((p) => p.fs_slug === fs_slug)) {
      const nombre = soportadas.find((p) => p.fs_slug === fs_slug)?.name ?? fs_slug;
      plataformas.push({ id: Math.max(0, ...plataformas.map((x) => x.id)) + 1, slug: fs_slug, fs_slug, name: nombre, display_name: nombre });
    }
    const p = plataformas.find((x) => x.fs_slug === fs_slug);
    return json(res, 201, { ...p, rom_count: roms.filter((r) => r.platform_id === p.id).length });
  }
  let m = ruta.match(/^\/api\/platforms\/(\d+)$/);
  if (m && req.method === 'DELETE') {
    const i = plataformas.findIndex((x) => x.id === Number(m[1]));
    if (i >= 0) plataformas.splice(i, 1);
    return json(res, 200, { msg: 'ok' });
  }
  if (ruta === '/api/users' && req.method === 'GET') return json(res, 200, cuentas);
  if (ruta === '/api/users' && req.method === 'POST') {
    const b = JSON.parse((await leer(req)).toString());
    if (!/^[A-Za-z0-9_-]{3,}$/.test(b.username ?? '')) return json(res, 400, { detail: 'Username can only contain letters, numbers, underscores, and hyphens' });
    if ((b.password ?? '').length < 6) return json(res, 400, { detail: 'Password must be at least 6 characters long' });
    if (cuentas.some((c) => c.username === b.username.toLowerCase())) return json(res, 400, { detail: `Username ${b.username} already exists` });
    const c = { id: cuentas.length + 1, username: b.username.toLowerCase(), enabled: true, role: b.role === 'admin' ? 'admin' : 'user', permission_group_id: 1, last_active: null, created_at: new Date().toISOString() };
    cuentas.push(c);
    return json(res, 201, c);
  }
  m = ruta.match(/^\/api\/users\/(\d+)$/);
  if (m && req.method === 'PUT') {
    const c = cuentas.find((x) => x.id === Number(m[1]));
    const cuerpo = (await leer(req)).toString();
    const en = cuerpo.match(/name="enabled"\r\n\r\n([^\r]*)/)?.[1];
    if (en !== undefined) c.enabled = en === 'true';
    const rol = cuerpo.match(/name="role"\r\n\r\n([^\r]*)/)?.[1];
    if (rol) c.role = rol === 'admin' ? 'admin' : 'user';
    return json(res, 200, c);
  }
  if (ruta === '/api/permissions/groups') return json(res, 200, grupos);
  m = ruta.match(/^\/api\/permissions\/users\/(\d+)$/);
  if (m && req.method === 'PUT') {
    const b = JSON.parse((await leer(req)).toString());
    const c = cuentas.find((x) => x.id === Number(m[1]));
    if (b.set_group) c.permission_group_id = b.permission_group_id ?? 1;
    return json(res, 200, { user_id: c.id, group_id: c.permission_group_id });
  }
  if (ruta === '/api/platforms') {
    return json(res, 200, plataformas.map((p) => ({ ...p, rom_count: roms.filter((r) => r.platform_id === p.id).length })));
  }
  if (ruta === '/api/roms' && req.method === 'GET') {
    const ids = url.searchParams.getAll('rom_ids').map(Number);
    if (ids.length) {
      const items = ids.map((i) => roms.find((r) => r.id === i)).filter(Boolean);
      return json(res, 200, { items, total: items.length, limit: 0, offset: 0 });
    }
    let l = [...roms];
    const p = url.searchParams.get('platform_ids');
    if (p) l = l.filter((r) => r.platform_id === Number(p));
    const b = url.searchParams.get('search_term')?.toLowerCase();
    if (b) l = l.filter((r) => r.name.toLowerCase().includes(b) || r.fs_name.toLowerCase().includes(b));
    const orden = url.searchParams.get('order_by') ?? 'name';
    const dir = url.searchParams.get('order_dir') === 'desc' ? -1 : 1;
    l.sort((a, c) => (a[orden] > c[orden] ? dir : a[orden] < c[orden] ? -dir : 0));
    const limit = Number(url.searchParams.get('limit') ?? 50);
    const offset = Number(url.searchParams.get('offset') ?? 0);
    return json(res, 200, { items: l.slice(offset, offset + limit), total: l.length, limit, offset });
  }
  m = ruta.match(/^\/api\/roms\/(\d+)$/);
  if (m) {
    const r = roms.find((x) => x.id === Number(m[1]));
    if (!r) return json(res, 404, { detail: 'Rom not found' });
    if (req.method === 'PUT') {
      const cuerpo = (await leer(req)).toString('latin1');
      const campo = (n) => cuerpo.match(new RegExp(`name="${n}"\\r\\n\\r\\n([^\\r]*)`))?.[1];
      if (campo('name')) r.name = campo('name');
      if (campo('summary') !== undefined) r.summary = campo('summary');
      if (campo('igdb_id')) r.igdb_id = Number(campo('igdb_id'));
    }
    return json(res, 200, { ...r, files: [{ id: r.id, file_name: r.fs_name, file_size_bytes: r.fs_size_bytes }] });
  }
  m = ruta.match(/^\/api\/roms\/(\d+)\/content\/(.+)$/);
  if (m) {
    res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': 1024 * 1024 });
    return res.end(Buffer.alloc(1024 * 1024, 7));
  }
  if (ruta === '/api/search/roms') {
    // SIN_METADATOS=1: como un RomM sin claves de IGDB ni ScreenScraper.
    if (process.env.SIN_METADATOS) return json(res, 400, { detail: 'No metadata providers enabled' });
    const t = url.searchParams.get('search_term') ?? '';
    return json(res, 200, [
      { igdb_id: 501, ss_id: 77, moby_id: null, platform_id: 1, name: t, summary: `${t}, la versión original.`, igdb_url_cover: '', ss_url_cover: '', moby_url_cover: '', launchbox_url_cover: '', is_identified: true, is_unidentified: false },
      { igdb_id: 502, ss_id: null, moby_id: null, platform_id: 1, name: `${t} HD`, summary: 'Remasterización.', igdb_url_cover: '', ss_url_cover: '', moby_url_cover: '', launchbox_url_cover: '', is_identified: true, is_unidentified: false },
    ]);
  }
  if (ruta === '/api/search/cover') return json(res, 500, { detail: 'No cover art providers enabled' });
  if (ruta === '/api/roms/upload/start') {
    const id = crypto.randomUUID();
    subidas.set(id, {
      plataforma: Number(req.headers['x-upload-platform']),
      nombre: decodeURIComponent(String(req.headers['x-upload-filename'])),
      total: Number(req.headers['x-upload-total-size']),
      trozos: new Map(),
    });
    await leer(req);
    return json(res, 201, { upload_id: id });
  }
  m = ruta.match(/^\/api\/roms\/upload\/([^/]+)(\/complete)?$/);
  if (m) {
    const s = subidas.get(m[1]);
    if (!s) return json(res, 404, { detail: 'Upload session not found' });
    if (!m[2]) {
      s.trozos.set(Number(req.headers['x-chunk-index']), (await leer(req)).length);
      return json(res, 200, { received: s.trozos.size });
    }
    const p = plataformas.find((x) => x.id === s.plataforma);
    const id = siguienteId++;
    roms.push({ ...roms[0], id, name: s.nombre.replace(/\.[^.]+$/, ''), fs_name: s.nombre, platform_id: p.id, platform_slug: p.slug, platform_display_name: p.display_name, fs_size_bytes: s.total, created_at: new Date().toISOString(), path_cover_small: `/assets/portada/${id}.svg`, path_cover_large: `/assets/portada/${id}.svg` });
    subidas.delete(m[1]);
    res.writeHead(201);
    return res.end();
  }
  if (ruta === '/api/tasks/scan') return json(res, 202, { task_id: 'x', status: 'queued' });
  json(res, 404, { detail: 'Not Found' });
}).listen(PUERTO, () => console.log(`RomM de prueba en http://127.0.0.1:${PUERTO} (reenvía /extra a ${SERVICIO})`));
