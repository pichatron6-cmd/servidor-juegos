// Datos de cada juego que RomM no guarda: etiquetas del grupo, emulador
// recomendado con sus ajustes, quién lo subió y las notas compartidas.
// El juego se identifica por su id en RomM (rom_id).
import { Hono } from 'hono';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { DB } from '../db.ts';
import { enTransaccion, registrarActividad } from '../db.ts';
import { requiere, type Variables } from '../auth.ts';
import { cuerpo, entero, error, listaEnteros, marcadores, texto } from '../util.ts';

export function rutasJuegos(
  db: DB,
  emuladoresValidos: () => Set<string>,
  romm: { url: string; fetcher: typeof fetch },
  dirPartidas: string,
) {
  const r = new Hono<{ Variables: Variables }>();

  // Filtros del catálogo: ids de RomM que tienen TODAS las etiquetas pedidas
  // y, si se pide, que subió una persona concreta.
  r.get('/', (c) => {
    const etiquetas = listaEnteros(c.req.query('etiquetas'), 'etiquetas', 20);
    const subidoPor = c.req.query('subido_por');
    if (!etiquetas.length && !subidoPor) error(400, 'Indica etiquetas o subido_por');
    const condiciones: string[] = [];
    const params: Array<string | number> = [];
    let sql: string;
    if (etiquetas.length) {
      sql = `SELECT je.rom_id FROM juego_etiquetas je
             ${subidoPor ? 'JOIN juego_info ji ON ji.rom_id = je.rom_id' : ''}
             WHERE je.etiqueta_id IN (${marcadores(etiquetas.length)})`;
      params.push(...etiquetas);
      if (subidoPor) {
        condiciones.push('ji.subido_por = ?');
        params.push(subidoPor);
      }
      sql += condiciones.map((x) => ` AND ${x}`).join('');
      sql += ` GROUP BY je.rom_id HAVING COUNT(DISTINCT je.etiqueta_id) = ${etiquetas.length}`;
    } else {
      sql = 'SELECT rom_id FROM juego_info WHERE subido_por = ?';
      params.push(subidoPor!);
    }
    const filas = db.prepare(sql + ' ORDER BY 1').all(...params) as Array<{ rom_id: number }>;
    return c.json({ roms: filas.map((f) => f.rom_id) });
  });

  // Resumen para pintar la rejilla del catálogo de una vez.
  r.get('/resumen', (c) => {
    const roms = listaEnteros(c.req.query('roms'), 'roms');
    const salida: Record<number, { etiquetas: number[]; emulador: string | null; subido_por: string | null; notas: number }> = {};
    if (!roms.length) return c.json(salida);
    for (const id of roms) salida[id] = { etiquetas: [], emulador: null, subido_por: null, notas: 0 };
    const m = marcadores(roms.length);
    for (const f of db.prepare(`SELECT rom_id, etiqueta_id FROM juego_etiquetas WHERE rom_id IN (${m})`).all(...roms) as Array<{ rom_id: number; etiqueta_id: number }>)
      salida[f.rom_id].etiquetas.push(f.etiqueta_id);
    for (const f of db.prepare(`SELECT rom_id, emulador, subido_por FROM juego_info WHERE rom_id IN (${m})`).all(...roms) as Array<{ rom_id: number; emulador: string | null; subido_por: string | null }>) {
      salida[f.rom_id].emulador = f.emulador;
      salida[f.rom_id].subido_por = f.subido_por;
    }
    for (const f of db.prepare(`SELECT rom_id, COUNT(*) AS n FROM notas WHERE rom_id IN (${m}) GROUP BY rom_id`).all(...roms) as Array<{ rom_id: number; n: number }>)
      salida[f.rom_id].notas = f.n;
    return c.json(salida);
  });

  // Ajuste de portada de todos los juegos que lo tienen (es poco: se pide de una vez).
  r.get('/portadas', (c) => {
    const filas = db.prepare('SELECT rom_id, modo, zoom, x, y FROM juego_portada').all() as Array<{ rom_id: number; modo: string; zoom: number; x: number; y: number }>;
    return c.json(Object.fromEntries(filas.map((f) => [f.rom_id, { modo: f.modo, zoom: f.zoom, x: f.x, y: f.y }])));
  });

  // ---- Notas (antes que /:romId para que no choquen las rutas) ----
  r.patch('/notas/:id', async (c) => {
    const id = entero(c.req.param('id'), 'id');
    const nota = db.prepare('SELECT autor FROM notas WHERE id = ?').get(id) as { autor: string } | undefined;
    if (!nota) error(404, 'No existe esa nota');
    if (nota.autor !== c.get('usuario').nombre) error(403, 'Solo puedes editar tus notas');
    const t = texto((await cuerpo(c)).texto, 'texto', 4000)!;
    db.prepare("UPDATE notas SET texto = ?, editada_en = datetime('now') WHERE id = ?").run(t, id);
    return c.json(db.prepare('SELECT * FROM notas WHERE id = ?').get(id));
  });

  r.delete('/notas/:id', (c) => {
    const id = entero(c.req.param('id'), 'id');
    const u = c.get('usuario');
    const nota = db.prepare('SELECT autor FROM notas WHERE id = ?').get(id) as { autor: string } | undefined;
    if (!nota) error(404, 'No existe esa nota');
    if (nota.autor !== u.nombre && u.nivel !== 'admin') error(403, 'Solo puedes borrar tus notas');
    db.prepare('DELETE FROM notas WHERE id = ?').run(id);
    return c.body(null, 204);
  });

  // ---- Ficha de un juego ----
  r.get('/:romId', (c) => {
    const romId = entero(c.req.param('romId'), 'romId');
    const info = db.prepare('SELECT emulador, ajustes, subido_por, actualizado_por, actualizado_en FROM juego_info WHERE rom_id = ?').get(romId) ?? null;
    const etiquetas = db
      .prepare(
        `SELECT e.id, e.nombre, e.categoria, e.color, je.marcada_por
           FROM juego_etiquetas je JOIN etiquetas e ON e.id = je.etiqueta_id
          WHERE je.rom_id = ? ORDER BY e.categoria, e.nombre`,
      )
      .all(romId);
    const notas = db.prepare('SELECT id, autor, texto, creada_en, editada_en FROM notas WHERE rom_id = ? ORDER BY creada_en').all(romId);
    return c.json({ rom_id: romId, info, etiquetas, notas });
  });

  // Marcar etiquetas: se manda la lista completa que debe quedar.
  r.put('/:romId/etiquetas', async (c) => {
    const romId = entero(c.req.param('romId'), 'romId');
    const b = await cuerpo(c);
    if (!Array.isArray(b.etiquetas)) error(400, 'etiquetas tiene que ser una lista de ids');
    const ids = [...new Set((b.etiquetas as unknown[]).map((x) => entero(String(x), 'etiquetas')))];
    if (ids.length) {
      const n = (db.prepare(`SELECT COUNT(*) AS n FROM etiquetas WHERE id IN (${marcadores(ids.length)})`).get(...ids) as { n: number }).n;
      if (n !== ids.length) error(400, 'Alguna etiqueta no existe');
    }
    const usuario = c.get('usuario').nombre;
    const antes = new Set((db.prepare('SELECT etiqueta_id FROM juego_etiquetas WHERE rom_id = ?').all(romId) as Array<{ etiqueta_id: number }>).map((f) => f.etiqueta_id));
    const nuevas = ids.filter((id) => !antes.has(id));
    enTransaccion(db, () => {
      db.prepare(`DELETE FROM juego_etiquetas WHERE rom_id = ? ${ids.length ? `AND etiqueta_id NOT IN (${marcadores(ids.length)})` : ''}`).run(romId, ...ids);
      const ins = db.prepare('INSERT OR IGNORE INTO juego_etiquetas (rom_id, etiqueta_id, marcada_por) VALUES (?, ?, ?)');
      for (const id of ids) ins.run(romId, id, usuario);
      if (nuevas.length) registrarActividad(db, 'etiquetas', usuario, romId, { añadidas: nuevas });
    });
    return c.json({ rom_id: romId, etiquetas: ids });
  });

  // Emulador recomendado y ajustes que funcionan (editores).
  r.put('/:romId/emulador', requiere('editor'), async (c) => {
    const romId = entero(c.req.param('romId'), 'romId');
    const b = await cuerpo(c);
    const emulador = texto(b.emulador, 'emulador', 40, true);
    if (emulador && !emuladoresValidos().has(emulador)) error(400, 'Ese emulador no está en el catálogo');
    const ajustes = texto(b.ajustes, 'ajustes', 4000, true);
    const usuario = c.get('usuario').nombre;
    db.prepare(
      `INSERT INTO juego_info (rom_id, emulador, ajustes, actualizado_por) VALUES (?, ?, ?, ?)
       ON CONFLICT(rom_id) DO UPDATE SET emulador = excluded.emulador, ajustes = excluded.ajustes,
         actualizado_por = excluded.actualizado_por, actualizado_en = datetime('now')`,
    ).run(romId, emulador, ajustes, usuario);
    return c.json({ rom_id: romId, emulador, ajustes });
  });

  // Cómo se coloca la portada en su recuadro: entera (encajar) o llenándolo
  // (rellenar), con zoom y punto de enfoque. Lo ve todo el grupo (editores).
  r.put('/:romId/portada', requiere('editor'), async (c) => {
    const romId = entero(c.req.param('romId'), 'romId');
    const b = await cuerpo(c);
    if (b.modo !== 'encajar' && b.modo !== 'rellenar') error(400, 'modo tiene que ser encajar o rellenar');
    const num = (v: unknown, nombre: string, min: number, max: number, def: number) => {
      if (v === undefined || v === null) return def;
      const n = Number(v);
      if (!Number.isFinite(n) || n < min || n > max) error(400, `${nombre} tiene que estar entre ${min} y ${max}`);
      return n;
    };
    const zoom = num(b.zoom, 'zoom', 1, 3, 1);
    const x = num(b.x, 'x', 0, 100, 50);
    const y = num(b.y, 'y', 0, 100, 50);
    db.prepare(
      `INSERT INTO juego_portada (rom_id, modo, zoom, x, y, actualizado_por) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(rom_id) DO UPDATE SET modo = excluded.modo, zoom = excluded.zoom, x = excluded.x, y = excluded.y,
         actualizado_por = excluded.actualizado_por, actualizado_en = datetime('now')`,
    ).run(romId, b.modo as string, zoom, x, y, c.get('usuario').nombre);
    return c.json({ rom_id: romId, modo: b.modo, zoom, x, y });
  });

  r.delete('/:romId/portada', requiere('editor'), (c) => {
    const romId = entero(c.req.param('romId'), 'romId');
    db.prepare('DELETE FROM juego_portada WHERE rom_id = ?').run(romId);
    return c.body(null, 204);
  });

  // La app lo llama al terminar el asistente de subida.
  r.post('/:romId/subido', requiere('editor'), async (c) => {
    const romId = entero(c.req.param('romId'), 'romId');
    const b = await cuerpo(c).catch(() => ({}) as Record<string, unknown>);
    const nombre = texto(b.nombre, 'nombre', 200, true);
    const consola = texto(b.consola, 'consola', 40, true);
    const usuario = c.get('usuario').nombre;
    enTransaccion(db, () => {
      db.prepare(
        `INSERT INTO juego_info (rom_id, subido_por, actualizado_por) VALUES (?, ?, ?)
         ON CONFLICT(rom_id) DO UPDATE SET subido_por = COALESCE(juego_info.subido_por, excluded.subido_por)`,
      ).run(romId, usuario, usuario);
      registrarActividad(db, 'subida', usuario, romId, { nombre, consola });
    });
    return c.json({ rom_id: romId, subido_por: usuario }, 201);
  });

  r.get('/:romId/notas', (c) => {
    const romId = entero(c.req.param('romId'), 'romId');
    return c.json(db.prepare('SELECT id, autor, texto, creada_en, editada_en FROM notas WHERE rom_id = ? ORDER BY creada_en').all(romId));
  });

  r.post('/:romId/notas', async (c) => {
    const romId = entero(c.req.param('romId'), 'romId');
    const t = texto((await cuerpo(c)).texto, 'texto', 4000)!;
    const usuario = c.get('usuario').nombre;
    const id = enTransaccion(db, () => {
      const res = db.prepare('INSERT INTO notas (rom_id, autor, texto) VALUES (?, ?, ?)').run(romId, usuario, t);
      registrarActividad(db, 'nota', usuario, romId, { nota: Number(res.lastInsertRowid) });
      return Number(res.lastInsertRowid);
    });
    return c.json(db.prepare('SELECT id, autor, texto, creada_en, editada_en FROM notas WHERE id = ?').get(id), 201);
  });

  // Borrar un juego por completo: en RomM (archivo, ficha, portada y capturas)
  // y aquí (etiquetas, emulador, notas, ajuste de portada, destacados,
  // actividad y partidas subidas para ese juego). Puede quien lo subió o un admin.
  // A RomM se le pide con la misma sesión de quien borra.
  r.delete('/:romId', async (c) => {
    const romId = entero(c.req.param('romId'), 'romId');
    const yo = c.get('usuario');
    const info = db.prepare('SELECT subido_por FROM juego_info WHERE rom_id = ?').get(romId) as { subido_por: string | null } | undefined;
    if (yo.nivel !== 'admin' && (!info?.subido_por || info.subido_por !== yo.nombre))
      error(403, 'Solo quien subió el juego o un admin puede borrarlo');

    const res = await romm.fetcher(`${romm.url}/api/roms/delete`, {
      method: 'POST',
      headers: { authorization: c.req.header('authorization')!, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ roms: [romId], delete_from_fs: [romId] }),
    }).catch(() => null);
    if (!res) error(502, 'No se pudo hablar con RomM para borrar el juego');
    if (res.status === 401 || res.status === 403) error(403, 'RomM no te deja borrar juegos (hace falta estar en el grupo Editor)');
    if (!res.ok) error(502, `RomM respondió ${res.status} al borrar el juego`);
    const resultado = (await res.json().catch(() => ({}))) as { failed_ids?: number[]; errors?: string[] };
    // Si RomM ya no lo tenía, seguimos y limpiamos lo nuestro.
    const fallo = (resultado.errors ?? []).find((e) => !/not found/i.test(e));
    if (resultado.failed_ids?.includes(romId) && fallo) error(502, `RomM no pudo borrar el juego: ${fallo}`);

    const partidas = (db.prepare('SELECT id FROM partidas_juego WHERE rom_id = ?').all(romId) as Array<{ id: number }>).map((f) => f.id);
    enTransaccion(db, () => {
      for (const t of ['juego_etiquetas', 'juego_info', 'juego_portada', 'notas', 'destacados', 'actividad', 'partidas_juego'])
        db.prepare(`DELETE FROM ${t} WHERE rom_id = ?`).run(romId);
      // Las sugerencias que se marcaron como subidas con este juego vuelven a "aceptada".
      db.prepare("UPDATE sugerencias SET estado = 'aceptada', rom_id = NULL, actualizada_en = datetime('now') WHERE rom_id = ?").run(romId);
    });
    for (const id of partidas) await rm(join(dirPartidas, 'juegos', `${id}.bin`), { force: true });
    return c.body(null, 204);
  });

  return r;
}
