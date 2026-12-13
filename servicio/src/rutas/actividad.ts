// Registro de actividad completo, con filtros, para colaboradores y admin.
// Novedades enseña solo lo último; esto deja buscar hacia atrás.
import { Hono } from 'hono';
import type { DB } from '../db.ts';
import { requiere, type Variables } from '../auth.ts';
import { entero } from '../util.ts';

interface Fila {
  id: number;
  tipo: string;
  usuario: string;
  rom_id: number | null;
  detalle: string | null;
  creada_en: string;
}

export function rutasActividad(db: DB) {
  const r = new Hono<{ Variables: Variables }>();
  r.use('*', requiere('colaborador'));

  // ?tipo=subida&usuario=lucia&antes_de=<id>&limite=50
  r.get('/', (c) => {
    const q = c.req.query();
    const limite = Math.min(Math.max(Number(q.limite) || 50, 1), 200);
    const donde: string[] = [];
    const args: Array<string | number> = [];
    if (q.tipo) (donde.push('tipo = ?'), args.push(q.tipo));
    if (q.usuario) (donde.push('usuario = ?'), args.push(q.usuario));
    if (q.antes_de) (donde.push('id < ?'), args.push(entero(q.antes_de, 'antes_de')));
    const sql = `SELECT * FROM actividad ${donde.length ? 'WHERE ' + donde.join(' AND ') : ''} ORDER BY id DESC LIMIT ?`;
    const filas = (db.prepare(sql).all(...args, limite + 1) as unknown as Fila[]).map((f) => ({ ...f, detalle: f.detalle ? JSON.parse(f.detalle) : null }));
    const hay_mas = filas.length > limite;
    const tipos = (db.prepare('SELECT DISTINCT tipo FROM actividad ORDER BY tipo').all() as Array<{ tipo: string }>).map((f) => f.tipo);
    const usuarios = (db.prepare('SELECT DISTINCT usuario FROM actividad ORDER BY usuario').all() as Array<{ usuario: string }>).map((f) => f.usuario);
    return c.json({ entradas: filas.slice(0, limite), hay_mas, tipos, usuarios });
  });

  return r;
}
