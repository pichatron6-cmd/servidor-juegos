// Partidas guardadas que cada uno sube a mano para un juego concreto (un
// archivo de guardado, una tarjeta de memoria, un ZIP...). Son de quien las
// sube; si las marca como compartidas, el resto del grupo las ve y las baja
// (por ejemplo, una partida al 100 %). Aparte de la sincronización automática
// por emulador de partidas.ts.
import { Hono } from 'hono';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { DB } from '../db.ts';
import { registrarActividad } from '../db.ts';
import type { Variables } from '../auth.ts';
import { cuerpo, entero, error, texto } from '../util.ts';

export const MAX_PARTIDA_JUEGO = 1024 * 1024 * 1024;
export const MAX_POR_JUEGO = 20;

interface Fila {
  id: number;
  rom_id: number;
  usuario_id: number;
  usuario: string;
  nombre: string;
  tamano: number;
  sha256: string;
  nota: string | null;
  compartida: number;
  creada_en: string;
}

/** Nombre de archivo sin rutas ni caracteres que den problemas en Windows. */
export function nombreSeguro(n: string): string {
  const base = n.split(/[\\/]/).pop() ?? '';
  const limpio = base.replace(/[\u0000-\u001f<>:"|?*]/g, '_').replace(/^[. ]+|[. ]+$/g, '').slice(0, 120);
  return limpio || 'partida';
}

export function rutasPartidasJuego(db: DB, dir: string) {
  const r = new Hono<{ Variables: Variables }>();
  const ruta = (id: number) => join(dir, 'juegos', `${id}.bin`);
  const forma = (f: Fila) => ({ ...f, compartida: !!f.compartida });
  const una = (id: number) => {
    const f = db.prepare('SELECT * FROM partidas_juego WHERE id = ?').get(id) as unknown as Fila | undefined;
    if (!f) error(404, 'No existe esa partida');
    return f;
  };
  const puedeVer = (f: Fila, yo: { id: number }) => f.usuario_id === yo.id || !!f.compartida;

  // Las mías y las compartidas por otros, de un juego.
  r.get('/:romId', (c) => {
    const romId = entero(c.req.param('romId'), 'romId');
    const yo = c.get('usuario');
    const filas = db
      .prepare('SELECT * FROM partidas_juego WHERE rom_id = ? AND (usuario_id = ? OR compartida = 1) ORDER BY id DESC')
      .all(romId, yo.id) as unknown as Fila[];
    return c.json(filas.map(forma));
  });

  // Cuerpo: el archivo tal cual. ?nombre=archivo.sav&nota=...&compartida=1
  r.post('/:romId', async (c) => {
    const romId = entero(c.req.param('romId'), 'romId');
    const yo = c.get('usuario');
    const nombre = nombreSeguro(c.req.query('nombre') ?? '');
    const nota = texto(c.req.query('nota'), 'nota', 300, true);
    const compartida = c.req.query('compartida') === '1' ? 1 : 0;
    const largo = Number(c.req.header('content-length') ?? NaN);
    if (Number.isFinite(largo) && largo > MAX_PARTIDA_JUEGO) error(400, 'La partida pasa de 1 GB');
    const n = (db.prepare('SELECT COUNT(*) AS n FROM partidas_juego WHERE rom_id = ? AND usuario_id = ?').get(romId, yo.id) as { n: number }).n;
    if (n >= MAX_POR_JUEGO) error(409, `Ya tienes ${MAX_POR_JUEGO} partidas de este juego: borra alguna antes`);
    const body = c.req.raw.body;
    if (!body) error(400, 'Falta el archivo');

    await mkdir(join(dir, 'juegos'), { recursive: true });
    const tmp = join(dir, 'juegos', `subiendo-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.tmp`);
    const hash = createHash('sha256');
    let tamano = 0;
    const contar = new Transform({
      transform(trozo: Buffer, _e, sigue) {
        tamano += trozo.length;
        if (tamano > MAX_PARTIDA_JUEGO) return sigue(new Error('demasiado'));
        hash.update(trozo);
        sigue(null, trozo);
      },
    });
    try {
      await pipeline(Readable.fromWeb(body as import('node:stream/web').ReadableStream), contar, createWriteStream(tmp));
    } catch (e) {
      await rm(tmp, { force: true });
      if ((e as Error).message === 'demasiado') error(400, 'La partida pasa de 1 GB');
      throw e;
    }
    if (tamano === 0) {
      await rm(tmp, { force: true });
      error(400, 'El archivo está vacío');
    }
    const res = db
      .prepare('INSERT INTO partidas_juego (rom_id, usuario_id, usuario, nombre, tamano, sha256, nota, compartida) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(romId, yo.id, yo.nombre, nombre, tamano, hash.digest('hex'), nota, compartida);
    const id = Number(res.lastInsertRowid);
    await rename(tmp, ruta(id));
    if (compartida) registrarActividad(db, 'partida-compartida', yo.nombre, romId, { partida: id });
    return c.json(forma(una(id)), 201);
  });

  r.get('/archivo/:id', async (c) => {
    const f = una(entero(c.req.param('id'), 'id'));
    if (!puedeVer(f, c.get('usuario'))) error(404, 'No existe esa partida');
    const s = await stat(ruta(f.id)).catch(() => null);
    if (!s) error(404, 'El archivo ya no está en el servidor');
    return new Response(Readable.toWeb(createReadStream(ruta(f.id))) as ReadableStream, {
      headers: {
        'content-type': 'application/octet-stream',
        'content-length': String(s.size),
        'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(f.nombre)}`,
        'x-partida-sha256': f.sha256,
      },
    });
  });

  // Quien la subió: { nota?, compartida? }
  r.patch('/archivo/:id', async (c) => {
    const f = una(entero(c.req.param('id'), 'id'));
    const yo = c.get('usuario');
    if (f.usuario_id !== yo.id) error(403, 'Solo quien la subió puede cambiarla');
    const b = await cuerpo(c);
    const nota = 'nota' in b ? texto(b.nota, 'nota', 300, true) : f.nota;
    if ('compartida' in b && typeof b.compartida !== 'boolean') error(400, 'compartida tiene que ser true o false');
    const compartida = 'compartida' in b ? (b.compartida ? 1 : 0) : f.compartida;
    db.prepare('UPDATE partidas_juego SET nota = ?, compartida = ? WHERE id = ?').run(nota, compartida, f.id);
    if (compartida && !f.compartida) registrarActividad(db, 'partida-compartida', yo.nombre, f.rom_id, { partida: f.id });
    return c.json(forma(una(f.id)));
  });

  // Quien la subió, o un admin.
  r.delete('/archivo/:id', async (c) => {
    const f = una(entero(c.req.param('id'), 'id'));
    const yo = c.get('usuario');
    if (f.usuario_id !== yo.id && yo.nivel !== 'admin') error(403, 'Solo quien la subió puede borrarla');
    db.prepare('DELETE FROM partidas_juego WHERE id = ?').run(f.id);
    await rm(ruta(f.id), { force: true });
    return c.body(null, 204);
  });

  return r;
}
