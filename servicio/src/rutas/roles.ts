// Roles que lleva el servicio además de los de RomM. Por ahora solo
// "colaborador": casi todo lo de un admin menos las cuentas, los roles y las
// invitaciones. Solo un admin los pone o los quita.
import { Hono } from 'hono';
import type { DB } from '../db.ts';
import { registrarActividad } from '../db.ts';
import { requiere, type Variables } from '../auth.ts';
import { cuerpo, entero, error, texto } from '../util.ts';

export const ROLES = ['colaborador'] as const;

export function rolDe(db: DB, usuarioId: number): string | null {
  const f = db.prepare('SELECT nivel FROM roles WHERE usuario_id = ?').get(usuarioId) as { nivel: string } | undefined;
  return f?.nivel ?? null;
}

export function rutasRoles(db: DB, alCambiar: () => void) {
  const r = new Hono<{ Variables: Variables }>();
  r.use('*', requiere('admin'));

  r.get('/', (c) => c.json(db.prepare('SELECT usuario_id, usuario, nivel, puesto_por, puesto_en FROM roles ORDER BY usuario').all()));

  // Cuerpo: { usuario: "lucia", nivel: "colaborador" | null }
  r.put('/:usuarioId', async (c) => {
    const id = entero(c.req.param('usuarioId'), 'usuarioId');
    const b = await cuerpo(c);
    const usuario = texto(b.usuario, 'usuario', 255)!;
    const nivel = b.nivel === null ? null : texto(b.nivel, 'nivel', 20)!;
    if (nivel !== null && !(ROLES as readonly string[]).includes(nivel)) error(400, `nivel tiene que ser uno de: ${ROLES.join(', ')} o null`);
    const quien = c.get('usuario').nombre;
    const antes = rolDe(db, id);
    if (antes === nivel) return c.json({ usuario_id: id, usuario, nivel });
    if (nivel) {
      db.prepare(
        `INSERT INTO roles (usuario_id, usuario, nivel, puesto_por) VALUES (?, ?, ?, ?)
         ON CONFLICT(usuario_id) DO UPDATE SET usuario = excluded.usuario, nivel = excluded.nivel, puesto_por = excluded.puesto_por, puesto_en = datetime('now')`,
      ).run(id, usuario, nivel, quien);
    } else {
      db.prepare('DELETE FROM roles WHERE usuario_id = ?').run(id);
    }
    registrarActividad(db, 'rol', quien, null, { usuario, nivel });
    alCambiar();
    return c.json({ usuario_id: id, usuario, nivel });
  });

  return r;
}
