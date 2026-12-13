// Guías de los emuladores: un texto por emulador que cualquiera del grupo
// puede escribir o mejorar (empieza con la guía base del catálogo), y consejos
// cortos con votos de «me sirvió». Colaboradores y admin pueden devolver una
// guía a la de base y borrar cualquier consejo.
import { Hono } from 'hono';
import type { DB } from '../db.ts';
import { registrarActividad } from '../db.ts';
import { requiere, type Variables } from '../auth.ts';
import type { Catalogo } from '../emuladores.ts';
import { todosLosEmuladores } from '../emuladores.ts';
import { GUIAS_BASE } from '../guiasBase.ts';
import { cuerpo, entero, error, texto } from '../util.ts';

export const TIPOS_CONSEJO = ['configuracion', 'controles', 'bios', 'rendimiento', 'problemas', 'otros'] as const;
const MAX_GUIA = 20000;
const MAX_CONSEJO = 1000;
const MODERA = new Set(['colaborador', 'admin']);

interface FilaGuia {
  emulador: string;
  texto: string;
  editado_por: string;
  editado_en: string;
  ediciones: number;
}

export function rutasGuias(db: DB, catalogo: Catalogo) {
  const r = new Hono<{ Variables: Variables }>();
  const nombreDe = (id: string) => todosLosEmuladores(db, catalogo).find((e) => e.id === id)?.nombre ?? id;
  const existe = (id: string) => todosLosEmuladores(db, catalogo).some((e) => e.id === id);
  const comprobar = (id: string) => {
    if (!existe(id)) error(404, 'No existe ese emulador');
    return id;
  };

  // Resumen para la lista: si tiene guía escrita por el grupo y cuántos consejos.
  r.get('/', (c) => {
    const guias = new Map((db.prepare('SELECT emulador, editado_por, editado_en FROM emulador_guias').all() as Array<Pick<FilaGuia, 'emulador' | 'editado_por' | 'editado_en'>>).map((g) => [g.emulador, g]));
    const consejos = new Map((db.prepare('SELECT emulador, COUNT(*) AS n FROM emulador_consejos GROUP BY emulador').all() as Array<{ emulador: string; n: number }>).map((f) => [f.emulador, f.n]));
    return c.json(
      todosLosEmuladores(db, catalogo).map((e) => {
        const g = guias.get(e.id);
        return {
          emulador: e.id,
          tiene_guia: !!g || !!GUIAS_BASE[e.id],
          del_grupo: !!g,
          editado_por: g?.editado_por ?? null,
          editado_en: g?.editado_en ?? null,
          consejos: consejos.get(e.id) ?? 0,
        };
      }),
    );
  });

  r.get('/:emu', (c) => {
    const id = comprobar(c.req.param('emu'));
    const yo = c.get('usuario');
    const g = db.prepare('SELECT * FROM emulador_guias WHERE emulador = ?').get(id) as unknown as FilaGuia | undefined;
    const consejos = db
      .prepare(
        `SELECT k.*, (SELECT COUNT(*) FROM emulador_consejo_votos v WHERE v.consejo_id = k.id) AS utiles,
                EXISTS (SELECT 1 FROM emulador_consejo_votos v WHERE v.consejo_id = k.id AND v.usuario_id = ?) AS mio
           FROM emulador_consejos k WHERE k.emulador = ? ORDER BY utiles DESC, k.id DESC`,
      )
      .all(yo.id, id) as Array<Record<string, unknown>>;
    return c.json({
      emulador: id,
      texto: g?.texto ?? GUIAS_BASE[id] ?? '',
      base: GUIAS_BASE[id] ?? null,
      del_grupo: !!g,
      editado_por: g?.editado_por ?? null,
      editado_en: g?.editado_en ?? null,
      ediciones: g?.ediciones ?? 0,
      tipos: TIPOS_CONSEJO,
      consejos: consejos.map((k) => ({ ...k, util: !!k.mio, mio: undefined })),
    });
  });

  // Escribir o mejorar la guía: cualquiera del grupo.
  r.put('/:emu', async (c) => {
    const id = comprobar(c.req.param('emu'));
    const b = await cuerpo(c);
    const t = texto(b.texto, 'texto', MAX_GUIA)!;
    const yo = c.get('usuario');
    db.prepare(
      `INSERT INTO emulador_guias (emulador, texto, editado_por) VALUES (?, ?, ?)
       ON CONFLICT(emulador) DO UPDATE SET texto = excluded.texto, editado_por = excluded.editado_por,
         editado_en = datetime('now'), ediciones = ediciones + 1`,
    ).run(id, t, yo.nombre);
    registrarActividad(db, 'guia-editada', yo.nombre, null, { emulador: id, nombre: nombreDe(id) });
    return c.json({ ok: true });
  });

  // Volver a la guía de base.
  r.delete('/:emu', requiere('colaborador'), (c) => {
    const id = comprobar(c.req.param('emu'));
    db.prepare('DELETE FROM emulador_guias WHERE emulador = ?').run(id);
    return c.json({ ok: true });
  });

  r.post('/:emu/consejos', async (c) => {
    const id = comprobar(c.req.param('emu'));
    const b = await cuerpo(c);
    const t = texto(b.texto, 'texto', MAX_CONSEJO)!;
    const tipo = (texto(b.tipo, 'tipo', 20, true) ?? 'otros') as (typeof TIPOS_CONSEJO)[number];
    if (!TIPOS_CONSEJO.includes(tipo)) error(400, `tipo tiene que ser uno de: ${TIPOS_CONSEJO.join(', ')}`);
    const yo = c.get('usuario');
    const nuevo = Number(
      db.prepare('INSERT INTO emulador_consejos (emulador, tipo, texto, usuario_id, usuario) VALUES (?, ?, ?, ?, ?)').run(id, tipo, t, yo.id, yo.nombre).lastInsertRowid,
    );
    registrarActividad(db, 'consejo', yo.nombre, null, { emulador: id, nombre: nombreDe(id), consejo: nuevo });
    return c.json({ id: nuevo }, 201);
  });

  const consejo = (raw: string) => {
    const k = db.prepare('SELECT * FROM emulador_consejos WHERE id = ?').get(entero(raw, 'id')) as { id: number; usuario_id: number } | undefined;
    return k ?? error(404, 'No existe ese consejo');
  };

  r.put('/consejos/:id/util', (c) => {
    const k = consejo(c.req.param('id'));
    db.prepare('INSERT OR IGNORE INTO emulador_consejo_votos (consejo_id, usuario_id) VALUES (?, ?)').run(k.id, c.get('usuario').id);
    return c.json({ ok: true });
  });

  r.delete('/consejos/:id/util', (c) => {
    const k = consejo(c.req.param('id'));
    db.prepare('DELETE FROM emulador_consejo_votos WHERE consejo_id = ? AND usuario_id = ?').run(k.id, c.get('usuario').id);
    return c.json({ ok: true });
  });

  r.delete('/consejos/:id', (c) => {
    const k = consejo(c.req.param('id'));
    const yo = c.get('usuario');
    if (k.usuario_id !== yo.id && !MODERA.has(yo.nivel)) error(403, 'Solo quien lo escribió o un colaborador puede borrarlo');
    db.prepare('DELETE FROM emulador_consejos WHERE id = ?').run(k.id);
    return c.json({ ok: true });
  });

  return r;
}
