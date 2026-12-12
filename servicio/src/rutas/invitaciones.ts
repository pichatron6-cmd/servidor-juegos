// Invitaciones: un código que el amigo pega en la app la primera vez.
// Dentro va una clave de Tailscale de un solo uso, preaprobada y con la
// etiqueta tag:amigos, y la dirección del servidor dentro de la red privada.
import { Hono } from 'hono';
import type { DB } from '../db.ts';
import { registrarActividad } from '../db.ts';
import { requiere, type Variables } from '../auth.ts';
import type { Tailscale } from '../tailscale.ts';
import { cuerpo, entero, error, texto } from '../util.ts';

export const PREFIJO_CODIGO = 'BIBLIO1.';

export interface ContenidoCodigo {
  v: 1;
  /** Clave de Tailscale (tskey-auth-...) */
  k: string;
  /** Nombre del servidor en la red privada (MagicDNS) */
  h: string;
  /** Puerto de Caddy en el servidor */
  p: number;
  /** Nombre de la biblioteca, para la pantalla de bienvenida */
  n: string;
  /** Para quién es la invitación */
  para: string;
}

export function codificar(c: ContenidoCodigo): string {
  return PREFIJO_CODIGO + Buffer.from(JSON.stringify(c)).toString('base64url');
}

export function decodificar(codigo: string): ContenidoCodigo {
  const limpio = codigo.trim();
  if (!limpio.startsWith(PREFIJO_CODIGO)) throw new Error('No es un código de invitación');
  const c = JSON.parse(Buffer.from(limpio.slice(PREFIJO_CODIGO.length), 'base64url').toString('utf8')) as ContenidoCodigo;
  if (c.v !== 1 || !c.k || !c.h) throw new Error('Código de invitación incompleto');
  return c;
}

export function rutasInvitaciones(
  db: DB,
  ts: Tailscale,
  servidor: { host: string; puerto: number; nombre: string },
) {
  const r = new Hono<{ Variables: Variables }>();
  r.use('*', requiere('admin'));

  r.get('/', (c) => {
    // Las claves nunca se guardan: solo se muestran una vez al crearlas.
    const filas = db
      .prepare(
        `SELECT id, para, creada_por, creada_en, expira_en, origen,
                CASE WHEN estado = 'activa' AND expira_en IS NOT NULL AND expira_en < datetime('now')
                     THEN 'caducada' ELSE estado END AS estado
           FROM invitaciones ORDER BY id DESC`,
      )
      .all();
    return c.json({ tailscale_configurado: ts.configurado, invitaciones: filas });
  });

  r.post('/', async (c) => {
    const b = await cuerpo(c);
    const para = texto(b.para, 'para', 60)!;
    const dias = b.dias === undefined ? 7 : entero(String(b.dias), 'dias');
    if (dias > 90) error(400, 'Como mucho 90 días');
    const manual = texto(b.clave, 'clave', 200, true);
    const usuario = c.get('usuario').nombre;

    let clave: string;
    let claveId: string | null = null;
    let expira: string | null = null;
    let origen: 'api' | 'manual';
    if (manual) {
      if (!manual.startsWith('tskey-')) error(400, 'La clave tiene que empezar por tskey-');
      clave = manual;
      origen = 'manual';
    } else {
      if (!ts.configurado)
        error(503, 'Configura TS_OAUTH_CLIENT_ID y TS_OAUTH_CLIENT_SECRET, o pega una clave creada en la consola de Tailscale en "clave"');
      try {
        const k = await ts.crearClave(`invitacion ${para}`, dias);
        clave = k.key;
        claveId = k.id;
        expira = k.expires ? new Date(k.expires).toISOString().replace('T', ' ').slice(0, 19) : null;
      } catch (e) {
        console.error('[invitaciones]', e);
        error(502, 'Tailscale no ha creado la clave; revisa el cliente OAuth y la etiqueta tag:amigos');
      }
      origen = 'api';
    }

    const res = db
      .prepare('INSERT INTO invitaciones (para, creada_por, expira_en, ts_clave_id, origen) VALUES (?, ?, ?, ?, ?)')
      .run(para, usuario, expira, claveId, origen);
    registrarActividad(db, 'invitacion', usuario, null, { para });
    const codigo = codificar({ v: 1, k: clave, h: servidor.host, p: servidor.puerto, n: servidor.nombre, para });
    return c.json({ id: Number(res.lastInsertRowid), para, expira_en: expira, codigo }, 201);
  });

  r.delete('/:id', async (c) => {
    const id = entero(c.req.param('id'), 'id');
    const inv = db.prepare('SELECT ts_clave_id, estado FROM invitaciones WHERE id = ?').get(id) as
      | { ts_clave_id: string | null; estado: string }
      | undefined;
    if (!inv) error(404, 'No existe esa invitación');
    if (inv.ts_clave_id) {
      try {
        await ts.revocarClave(inv.ts_clave_id);
      } catch (e) {
        console.error('[invitaciones]', e);
        error(502, 'Tailscale no ha revocado la clave');
      }
    }
    db.prepare("UPDATE invitaciones SET estado = 'revocada' WHERE id = ?").run(id);
    return c.json({ id, estado: 'revocada' });
  });

  return r;
}
