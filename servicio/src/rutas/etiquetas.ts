// Etiquetas del grupo: lista cerrada que todos comparten. Cualquiera las marca
// en un juego; colaboradores y admin crean, renombran o borran etiquetas.
import { Hono } from 'hono';
import type { DB } from '../db.ts';
import { registrarActividad } from '../db.ts';
import { requiere, type Variables } from '../auth.ts';
import { cuerpo, entero, error, texto } from '../util.ts';

const CATEGORIAS = ['como-se-juega', 'estado-emulador', 'grupo'];

export function rutasEtiquetas(db: DB) {
  const r = new Hono<{ Variables: Variables }>();

  r.get('/', (c) => {
    const filas = db
      .prepare(
        `SELECT e.id, e.nombre, e.categoria, e.color,
                (SELECT COUNT(*) FROM juego_etiquetas je WHERE je.etiqueta_id = e.id) AS juegos
           FROM etiquetas e ORDER BY e.categoria, e.nombre`,
      )
      .all();
    return c.json({ categorias: CATEGORIAS, etiquetas: filas });
  });

  r.post('/', requiere('colaborador'), async (c) => {
    const b = await cuerpo(c);
    const nombre = texto(b.nombre, 'nombre', 40)!;
    const categoria = texto(b.categoria, 'categoria', 30, true) ?? 'grupo';
    if (!CATEGORIAS.includes(categoria)) error(400, `categoria tiene que ser una de: ${CATEGORIAS.join(', ')}`);
    const color = texto(b.color, 'color', 9, true);
    if (color && !/^#[0-9a-fA-F]{3,8}$/.test(color)) error(400, 'color tiene que ser como #ff8800');
    const existe = db.prepare('SELECT id FROM etiquetas WHERE nombre = ?').get(nombre);
    if (existe) error(409, 'Ya existe una etiqueta con ese nombre');
    const res = db
      .prepare('INSERT INTO etiquetas (nombre, categoria, color, creada_por) VALUES (?, ?, ?, ?)')
      .run(nombre, categoria, color, c.get('usuario').nombre);
    registrarActividad(db, 'etiqueta-creada', c.get('usuario').nombre, null, { nombre });
    return c.json({ id: Number(res.lastInsertRowid), nombre, categoria, color }, 201);
  });

  r.patch('/:id', requiere('colaborador'), async (c) => {
    const id = entero(c.req.param('id'), 'id');
    const b = await cuerpo(c);
    const actual = db.prepare('SELECT * FROM etiquetas WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!actual) error(404, 'No existe esa etiqueta');
    const nombre = texto(b.nombre, 'nombre', 40, true) ?? (actual.nombre as string);
    const categoria = texto(b.categoria, 'categoria', 30, true) ?? (actual.categoria as string);
    if (!CATEGORIAS.includes(categoria)) error(400, `categoria tiene que ser una de: ${CATEGORIAS.join(', ')}`);
    const color = b.color === undefined ? (actual.color as string | null) : texto(b.color, 'color', 9, true);
    try {
      db.prepare('UPDATE etiquetas SET nombre = ?, categoria = ?, color = ? WHERE id = ?').run(nombre, categoria, color, id);
    } catch {
      error(409, 'Ya existe una etiqueta con ese nombre');
    }
    registrarActividad(db, 'etiqueta-editada', c.get('usuario').nombre, null, { id, nombre });
    return c.json({ id, nombre, categoria, color });
  });

  r.delete('/:id', requiere('colaborador'), (c) => {
    const id = entero(c.req.param('id'), 'id');
    const res = db.prepare('DELETE FROM etiquetas WHERE id = ?').run(id);
    if (!res.changes) error(404, 'No existe esa etiqueta');
    registrarActividad(db, 'etiqueta-borrada', c.get('usuario').nombre, null, { id });
    return c.body(null, 204);
  });

  return r;
}
