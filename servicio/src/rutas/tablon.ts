// Tablón del grupo: mensajes cortos para hablar de lo que sea (quedar para
// jugar, avisar de algo, pedir ayuda). Cualquiera escribe; cada uno edita o
// borra lo suyo; colaboradores y admin fijan arriba lo importante y pueden
// borrar cualquier mensaje.
import { Hono } from 'hono';
import type { DB } from '../db.ts';
import { requiere, type Variables } from '../auth.ts';
import { cuerpo, entero, error, texto } from '../util.ts';

const MAX_TEXTO = 2000;
const MAX_FIJADOS = 5;
const MODERA = new Set(['colaborador', 'admin']);

interface Mensaje {
  id: number;
  usuario_id: number;
  usuario: string;
  texto: string;
  fijado: number;
  fijado_por: string | null;
  creado_en: string;
  editado_en: string | null;
}

const salida = (m: Mensaje) => ({ ...m, fijado: !!m.fijado });

export function rutasTablon(db: DB) {
  const r = new Hono<{ Variables: Variables }>();
  const buscar = (id: number) => db.prepare('SELECT * FROM tablon WHERE id = ?').get(id) as unknown as Mensaje | undefined;

  // Los más nuevos primero, de 50 en 50 (?antes_de=<id> para seguir). Los fijados van aparte.
  r.get('/', (c) => {
    const limite = Math.min(100, Math.max(1, Number(c.req.query('limite') ?? 50) || 50));
    const antes = c.req.query('antes_de') ? entero(c.req.query('antes_de'), 'antes_de') : null;
    const filas = (
      antes
        ? db.prepare('SELECT * FROM tablon WHERE id < ? ORDER BY id DESC LIMIT ?').all(antes, limite + 1)
        : db.prepare('SELECT * FROM tablon ORDER BY id DESC LIMIT ?').all(limite + 1)
    ) as unknown as Mensaje[];
    const fijados = db.prepare('SELECT * FROM tablon WHERE fijado = 1 ORDER BY id DESC').all() as unknown as Mensaje[];
    const ultimo = db.prepare('SELECT MAX(id) AS id FROM tablon').get() as { id: number | null };
    return c.json({
      mensajes: filas.slice(0, limite).map(salida),
      hay_mas: filas.length > limite,
      fijados: fijados.map(salida),
      ultimo: ultimo.id ?? 0,
    });
  });

  // Solo el id del último mensaje: la app lo pide a menudo para el aviso de "hay mensajes nuevos".
  r.get('/ultimo', (c) => {
    const f = db.prepare('SELECT MAX(id) AS id FROM tablon').get() as { id: number | null };
    return c.json({ ultimo: f.id ?? 0 });
  });

  r.post('/', async (c) => {
    const b = await cuerpo(c);
    const t = texto(b.texto, 'texto', MAX_TEXTO)!;
    const yo = c.get('usuario');
    const id = Number(db.prepare('INSERT INTO tablon (usuario_id, usuario, texto) VALUES (?, ?, ?)').run(yo.id, yo.nombre, t).lastInsertRowid);
    return c.json(salida(buscar(id)!), 201);
  });

  r.patch('/:id', async (c) => {
    const m = buscar(entero(c.req.param('id'), 'id')) ?? error(404, 'No existe ese mensaje');
    if (m.usuario_id !== c.get('usuario').id) error(403, 'Solo quien lo escribió puede cambiarlo');
    const b = await cuerpo(c);
    const t = texto(b.texto, 'texto', MAX_TEXTO)!;
    db.prepare("UPDATE tablon SET texto = ?, editado_en = datetime('now') WHERE id = ?").run(t, m.id);
    return c.json(salida(buscar(m.id)!));
  });

  r.put('/:id/fijado', requiere('colaborador'), (c) => {
    const m = buscar(entero(c.req.param('id'), 'id')) ?? error(404, 'No existe ese mensaje');
    const n = (db.prepare('SELECT COUNT(*) AS n FROM tablon WHERE fijado = 1').get() as { n: number }).n;
    if (!m.fijado && n >= MAX_FIJADOS) error(409, `Como mucho ${MAX_FIJADOS} mensajes fijados: quita alguno antes`);
    db.prepare('UPDATE tablon SET fijado = 1, fijado_por = ? WHERE id = ?').run(c.get('usuario').nombre, m.id);
    return c.json(salida(buscar(m.id)!));
  });

  r.delete('/:id/fijado', requiere('colaborador'), (c) => {
    const m = buscar(entero(c.req.param('id'), 'id')) ?? error(404, 'No existe ese mensaje');
    db.prepare('UPDATE tablon SET fijado = 0, fijado_por = NULL WHERE id = ?').run(m.id);
    return c.json(salida(buscar(m.id)!));
  });

  r.delete('/:id', (c) => {
    const m = buscar(entero(c.req.param('id'), 'id')) ?? error(404, 'No existe ese mensaje');
    const yo = c.get('usuario');
    if (m.usuario_id !== yo.id && !MODERA.has(yo.nivel)) error(403, 'Solo quien lo escribió o un colaborador puede borrarlo');
    db.prepare('DELETE FROM tablon WHERE id = ?').run(m.id);
    return c.json({ ok: true });
  });

  return r;
}
