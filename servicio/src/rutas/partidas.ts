// Partidas guardadas de cada persona, por emulador, para tenerlas en todos sus
// equipos. La app empaqueta la carpeta de partidas del emulador en un ZIP y lo
// sube al cerrar el juego; antes de jugar en otro equipo baja el más reciente.
//
// Cada subida es una versión nueva. Para no pisar partidas, la app dice sobre
// qué versión trabajó (?base=N): si en el servidor ya hay otra más nueva, se
// contesta 409 y la app pregunta cuál quedarse. Se guardan las últimas
// versiones como copia de seguridad.
import { Hono } from 'hono';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { DB } from '../db.ts';
import type { Variables } from '../auth.ts';
import { error } from '../util.ts';

export const MAX_PARTIDA = 4 * 1024 * 1024 * 1024;
export const VERSIONES_GUARDADAS = 10;

interface Fila {
  emulador: string;
  version: number;
  tamano: number;
  sha256: string;
  equipo: string | null;
  creada_en: string;
}

function emuladorValido(e: string): string {
  if (!/^[a-z0-9][a-z0-9_-]{0,39}$/.test(e)) error(400, 'emulador no es válido');
  return e;
}

export function rutasPartidas(db: DB, dir: string) {
  const r = new Hono<{ Variables: Variables }>();
  const subiendo = new Set<string>();
  const archivo = (usuario: number, emulador: string, version: number) => join(dir, String(usuario), emulador, `${version}.zip`);
  const ultima = (usuario: number, emulador: string) =>
    db
      .prepare('SELECT emulador, version, tamano, sha256, equipo, creada_en FROM partidas WHERE usuario_id = ? AND emulador = ? ORDER BY version DESC LIMIT 1')
      .get(usuario, emulador) as Fila | undefined;

  // La última versión de cada emulador.
  r.get('/', (c) => {
    const filas = db
      .prepare(
        `SELECT p.emulador, p.version, p.tamano, p.sha256, p.equipo, p.creada_en FROM partidas p
          WHERE p.usuario_id = ? AND p.version = (SELECT MAX(version) FROM partidas q WHERE q.usuario_id = p.usuario_id AND q.emulador = p.emulador)
          ORDER BY p.emulador`,
      )
      .all(c.get('usuario').id);
    return c.json({ partidas: filas });
  });

  r.get('/:emulador/versiones', (c) => {
    const emulador = emuladorValido(c.req.param('emulador'));
    const filas = db
      .prepare('SELECT emulador, version, tamano, sha256, equipo, creada_en FROM partidas WHERE usuario_id = ? AND emulador = ? ORDER BY version DESC')
      .all(c.get('usuario').id, emulador);
    return c.json({ versiones: filas });
  });

  // Baja una versión (o la última con "ultima").
  r.get('/:emulador/:version', async (c) => {
    const emulador = emuladorValido(c.req.param('emulador'));
    const yo = c.get('usuario').id;
    const v = c.req.param('version');
    const fila =
      v === 'ultima'
        ? ultima(yo, emulador)
        : (db
            .prepare('SELECT emulador, version, tamano, sha256, equipo, creada_en FROM partidas WHERE usuario_id = ? AND emulador = ? AND version = ?')
            .get(yo, emulador, Number(v)) as Fila | undefined);
    if (!fila) error(404, 'No hay partidas guardadas de ese emulador');
    const ruta = archivo(yo, emulador, fila.version);
    const s = await stat(ruta).catch(() => null);
    if (!s) error(404, 'Esa versión ya no está en el servidor');
    return new Response(Readable.toWeb(createReadStream(ruta)) as ReadableStream, {
      headers: {
        'content-type': 'application/zip',
        'content-length': String(s.size),
        'x-partida-version': String(fila.version),
        'x-partida-sha256': fila.sha256,
      },
    });
  });

  // Sube una versión nueva. ?base=N es la versión de la que partía el equipo (0 si ninguna).
  r.put('/:emulador', async (c) => {
    const emulador = emuladorValido(c.req.param('emulador'));
    const yo = c.get('usuario').id;
    const base = Number(c.req.query('base') ?? 0);
    if (!Number.isSafeInteger(base) || base < 0) error(400, 'base no es válida');
    let equipo: string | null = c.req.header('x-equipo') ?? '';
    try {
      equipo = decodeURIComponent(equipo);
    } catch {
      /* se queda tal cual */
    }
    equipo = equipo.slice(0, 80) || null;
    const largo = Number(c.req.header('content-length') ?? NaN);
    if (Number.isFinite(largo) && largo > MAX_PARTIDA) error(400, 'Las partidas ocupan demasiado');
    const actual = ultima(yo, emulador)?.version ?? 0;
    if (actual !== base) return c.json({ error: 'Hay partidas más nuevas de otro equipo', version: actual }, 409);
    const body = c.req.raw.body;
    if (!body) error(400, 'Falta el archivo de partidas');
    const clave = `${yo}/${emulador}`;
    if (subiendo.has(clave)) return c.json({ error: 'Otro equipo está subiendo partidas de este emulador ahora mismo', version: actual }, 409);
    subiendo.add(clave);
    try {
      return await guardar(c, yo, emulador, base, equipo, body);
    } finally {
      subiendo.delete(clave);
    }
  });

  async function guardar(
    c: import('hono').Context<{ Variables: Variables }>,
    yo: number,
    emulador: string,
    base: number,
    equipo: string | null,
    body: ReadableStream,
  ) {

    const carpeta = join(dir, String(yo), emulador);
    await mkdir(carpeta, { recursive: true });
    const tmp = join(carpeta, `subiendo-${process.pid}-${Date.now()}.tmp`);
    const hash = createHash('sha256');
    let tamano = 0;
    const contar = new Transform({
      transform(trozo: Buffer, _e, sigue) {
        tamano += trozo.length;
        if (tamano > MAX_PARTIDA) return sigue(new Error('demasiado'));
        hash.update(trozo);
        sigue(null, trozo);
      },
    });
    try {
      await pipeline(Readable.fromWeb(body as import('node:stream/web').ReadableStream), contar, createWriteStream(tmp));
    } catch (e) {
      await rm(tmp, { force: true });
      if ((e as Error).message === 'demasiado') error(400, 'Las partidas ocupan demasiado');
      throw e;
    }
    if (tamano === 0) {
      await rm(tmp, { force: true });
      error(400, 'El archivo de partidas está vacío');
    }
    // Otra subida pudo terminar mientras llegaba esta.
    const ahora = ultima(yo, emulador)?.version ?? 0;
    if (ahora !== base) {
      await rm(tmp, { force: true });
      return c.json({ error: 'Hay partidas más nuevas de otro equipo', version: ahora }, 409);
    }
    const version = ahora + 1;
    const sha256 = hash.digest('hex');
    await rename(tmp, archivo(yo, emulador, version));
    db.prepare('INSERT INTO partidas (usuario_id, usuario, emulador, version, tamano, sha256, equipo) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
      yo,
      c.get('usuario').nombre,
      emulador,
      version,
      tamano,
      sha256,
      equipo,
    );
    // Se quedan las últimas versiones; las demás se borran.
    const viejas = db
      .prepare('SELECT version FROM partidas WHERE usuario_id = ? AND emulador = ? ORDER BY version DESC LIMIT -1 OFFSET ?')
      .all(yo, emulador, VERSIONES_GUARDADAS) as Array<{ version: number }>;
    for (const v of viejas) {
      await rm(archivo(yo, emulador, v.version), { force: true });
      db.prepare('DELETE FROM partidas WHERE usuario_id = ? AND emulador = ? AND version = ?').run(yo, emulador, v.version);
    }
    return c.json({ emulador, version, tamano, sha256 }, 201);
  }

  return r;
}
