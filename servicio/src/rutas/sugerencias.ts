// Sugerencias: los amigos piden juegos, los demás votan y comentan, y un
// colaborador o admin las acepta, las rechaza o las marca como subidas
// enlazando el juego.
import { Hono } from 'hono';
import type { DB } from '../db.ts';
import { registrarActividad } from '../db.ts';
import { requiere, type Variables } from '../auth.ts';
import { cuerpo, entero, error, texto } from '../util.ts';

export const ESTADOS = ['abierta', 'aceptada', 'rechazada', 'subida'] as const;
const CONSOLA = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const ORDEN_COLABORADOR = new Set(['colaborador', 'admin']);

interface Fila {
  id: number;
  titulo: string;
  consola: string | null;
  comentario: string | null;
  usuario_id: number;
  usuario: string;
  estado: string;
  respuesta: string | null;
  respondida_por: string | null;
  rom_id: number | null;
  creada_en: string;
  actualizada_en: string;
  votos: number;
  votada: number;
  comentarios: number;
}

/** Para comparar títulos: sin mayúsculas, acentos ni signos. */
export function normalizar(t: string): string {
  return t
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function rutasSugerencias(db: DB) {
  const r = new Hono<{ Variables: Variables }>();
  const SELECT = `SELECT s.*,
      (SELECT COUNT(*) FROM sugerencia_votos v WHERE v.sugerencia_id = s.id) AS votos,
      EXISTS (SELECT 1 FROM sugerencia_votos v WHERE v.sugerencia_id = s.id AND v.usuario_id = ?) AS votada,
      (SELECT COUNT(*) FROM sugerencia_comentarios k WHERE k.sugerencia_id = s.id) AS comentarios
    FROM sugerencias s`;
  const forma = (f: Fila) => ({ ...f, votada: !!f.votada });
  const una = (id: number, yo: number) => {
    const f = db.prepare(`${SELECT} WHERE s.id = ?`).get(yo, id) as unknown as Fila | undefined;
    if (!f) error(404, 'No existe esa sugerencia');
    return f;
  };

  // ?estado=abierta (por defecto todas). Las más votadas primero.
  r.get('/', (c) => {
    const estado = c.req.query('estado');
    if (estado && !(ESTADOS as readonly string[]).includes(estado)) error(400, `estado tiene que ser uno de: ${ESTADOS.join(', ')}`);
    const yo = c.get('usuario').id;
    const filas = (
      estado
        ? db.prepare(`${SELECT} WHERE s.estado = ? ORDER BY votos DESC, s.id DESC`).all(yo, estado)
        : db.prepare(`${SELECT} ORDER BY votos DESC, s.id DESC`).all(yo)
    ) as unknown as Fila[];
    const cuentas = Object.fromEntries(ESTADOS.map((e) => [e, 0]));
    for (const f of db.prepare('SELECT estado, COUNT(*) AS n FROM sugerencias GROUP BY estado').all() as Array<{ estado: string; n: number }>) cuentas[f.estado] = f.n;
    return c.json({ sugerencias: filas.map(forma), cuentas });
  });

  r.post('/', async (c) => {
    const b = await cuerpo(c);
    const titulo = texto(b.titulo, 'titulo', 120)!;
    const consola = texto(b.consola, 'consola', 40, true);
    if (consola && !CONSOLA.test(consola)) error(400, 'consola no es válida');
    const comentario = texto(b.comentario, 'comentario', 1000, true);
    const yo = c.get('usuario');
    // Si ya está pedido (y no rechazado), se dice cuál para votarlo en vez de repetirlo.
    const clave = normalizar(titulo);
    const iguales = db.prepare("SELECT id, titulo, consola FROM sugerencias WHERE estado != 'rechazada'").all() as Array<{ id: number; titulo: string; consola: string | null }>;
    const repetida = iguales.find((s) => normalizar(s.titulo) === clave && (!consola || !s.consola || s.consola === consola));
    if (repetida) return c.json({ error: 'Ese juego ya está pedido: vótalo', id: repetida.id }, 409);
    const res = db
      .prepare('INSERT INTO sugerencias (titulo, consola, comentario, usuario_id, usuario) VALUES (?, ?, ?, ?, ?)')
      .run(titulo, consola, comentario, yo.id, yo.nombre);
    const id = Number(res.lastInsertRowid);
    // Quien lo pide, lo vota.
    db.prepare('INSERT INTO sugerencia_votos (sugerencia_id, usuario_id, usuario) VALUES (?, ?, ?)').run(id, yo.id, yo.nombre);
    registrarActividad(db, 'sugerencia', yo.nombre, null, { sugerencia: id, nombre: titulo });
    return c.json(forma(una(id, yo.id)), 201);
  });

  r.put('/:id/voto', (c) => {
    const id = entero(c.req.param('id'), 'id');
    const yo = c.get('usuario');
    una(id, yo.id);
    db.prepare('INSERT OR IGNORE INTO sugerencia_votos (sugerencia_id, usuario_id, usuario) VALUES (?, ?, ?)').run(id, yo.id, yo.nombre);
    return c.json(forma(una(id, yo.id)));
  });

  r.delete('/:id/voto', (c) => {
    const id = entero(c.req.param('id'), 'id');
    const yo = c.get('usuario');
    db.prepare('DELETE FROM sugerencia_votos WHERE sugerencia_id = ? AND usuario_id = ?').run(id, yo.id);
    return c.json(forma(una(id, yo.id)));
  });

  r.get('/:id/comentarios', (c) => {
    const id = entero(c.req.param('id'), 'id');
    una(id, c.get('usuario').id);
    return c.json(db.prepare('SELECT id, usuario, texto, creada_en FROM sugerencia_comentarios WHERE sugerencia_id = ? ORDER BY id').all(id));
  });

  r.post('/:id/comentarios', async (c) => {
    const id = entero(c.req.param('id'), 'id');
    const yo = c.get('usuario');
    una(id, yo.id);
    const t = texto((await cuerpo(c)).texto, 'texto', 1000)!;
    const res = db.prepare('INSERT INTO sugerencia_comentarios (sugerencia_id, usuario, texto) VALUES (?, ?, ?)').run(id, yo.nombre, t);
    return c.json(db.prepare('SELECT id, usuario, texto, creada_en FROM sugerencia_comentarios WHERE id = ?').get(Number(res.lastInsertRowid)), 201);
  });

  r.delete('/comentarios/:cid', (c) => {
    const cid = entero(c.req.param('cid'), 'cid');
    const yo = c.get('usuario');
    const k = db.prepare('SELECT usuario FROM sugerencia_comentarios WHERE id = ?').get(cid) as { usuario: string } | undefined;
    if (!k) error(404, 'No existe ese comentario');
    if (k.usuario !== yo.nombre && !ORDEN_COLABORADOR.has(yo.nivel)) error(403, 'Solo quien lo escribió o un colaborador puede borrarlo');
    db.prepare('DELETE FROM sugerencia_comentarios WHERE id = ?').run(cid);
    return c.body(null, 204);
  });

  // Colaboradores y admin: { estado, respuesta?, rom_id? }. "subida" pide rom_id.
  r.patch('/:id', requiere('colaborador'), async (c) => {
    const id = entero(c.req.param('id'), 'id');
    const yo = c.get('usuario');
    const antes = una(id, yo.id);
    const b = await cuerpo(c);
    const estado = texto(b.estado, 'estado', 20)!;
    if (!(ESTADOS as readonly string[]).includes(estado)) error(400, `estado tiene que ser uno de: ${ESTADOS.join(', ')}`);
    const respuesta = texto(b.respuesta, 'respuesta', 1000, true);
    let romId: number | null = null;
    if (estado === 'subida') {
      if (typeof b.rom_id !== 'number' || !Number.isInteger(b.rom_id) || b.rom_id <= 0) error(400, 'Para marcarla como subida hace falta rom_id');
      romId = b.rom_id;
    }
    db.prepare("UPDATE sugerencias SET estado = ?, respuesta = ?, respondida_por = ?, rom_id = ?, actualizada_en = datetime('now') WHERE id = ?").run(
      estado,
      respuesta,
      estado === 'abierta' ? null : yo.nombre,
      romId,
      id,
    );
    if (antes.estado !== estado) registrarActividad(db, 'sugerencia-estado', yo.nombre, romId, { sugerencia: id, nombre: antes.titulo, estado });
    return c.json(forma(una(id, yo.id)));
  });

  // Quien la pidió puede cambiarla o borrarla mientras está abierta; un colaborador, siempre.
  r.delete('/:id', (c) => {
    const id = entero(c.req.param('id'), 'id');
    const yo = c.get('usuario');
    const s = una(id, yo.id);
    const esColaborador = ORDEN_COLABORADOR.has(yo.nivel);
    if (!esColaborador && (s.usuario_id !== yo.id || s.estado !== 'abierta')) error(403, 'Solo quien la pidió (mientras está abierta) o un colaborador puede borrarla');
    db.prepare('DELETE FROM sugerencias WHERE id = ?').run(id);
    return c.body(null, 204);
  });

  return r;
}
