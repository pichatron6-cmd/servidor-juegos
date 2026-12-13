// Inicio de sesión: el servicio no tiene cuentas propias. La app manda la misma
// cabecera Authorization que usa con RomM (token OAuth2 o usuario y contraseña)
// y el servicio pregunta a RomM quién es con GET /api/users/me.
import { createHash } from 'node:crypto';
import type { MiddlewareHandler } from 'hono';

export type Nivel = 'lector' | 'editor' | 'colaborador' | 'admin';

export interface Usuario {
  id: number;
  nombre: string;
  nivel: Nivel;
}

export type Variables = { usuario: Usuario };

interface RespuestaRomm {
  id: number;
  username: string;
  enabled?: boolean;
  role?: string;
  oauth_scopes?: string[];
}

// RomM 5.5 tiene dos roles (admin y user) y grupos de permisos: un usuario del
// grupo "Editor" recibe el ámbito roms.write. Las versiones anteriores usaban
// los roles viewer / editor / admin. Miramos el rol y los ámbitos para que
// funcione con las dos (comprobado con RomM 5.5.2).
export function nivelDe(r: RespuestaRomm): Nivel {
  const rol = (r.role ?? '').toLowerCase();
  if (rol === 'admin') return 'admin';
  if (rol === 'editor' || (r.oauth_scopes ?? []).includes('roms.write')) return 'editor';
  return 'lector';
}

const CACHE_MS = 60_000;

/**
 * Lo que RomM dice, más el rol colaborador que guarda el servicio. Un
 * colaborador tiene que estar en el grupo Editor de RomM para poder subir
 * juegos y añadir consolas; aquí se le suben los permisos del servicio.
 */
export function nivelFinal(romm: Nivel, rolServicio: string | null): Nivel {
  if (romm === 'admin') return 'admin';
  if (rolServicio === 'colaborador') return 'colaborador';
  return romm;
}

export function crearAutenticador(rommUrl: string, fetcher: typeof fetch = fetch, rolDe: (id: number) => string | null = () => null) {
  const cache = new Map<string, { usuario: Usuario; hasta: number }>();

  async function quienEs(authorization: string): Promise<Usuario | null> {
    const clave = createHash('sha256').update(authorization).digest('hex');
    const enCache = cache.get(clave);
    if (enCache && enCache.hasta > Date.now()) return enCache.usuario;

    const res = await fetcher(`${rommUrl}/api/users/me`, {
      headers: { authorization, accept: 'application/json' },
    });
    if (res.status === 401 || res.status === 403) return null;
    if (!res.ok) throw new Error(`RomM respondió ${res.status} en /api/users/me`);
    const datos = (await res.json()) as RespuestaRomm;
    if (datos.enabled === false) return null;
    const usuario: Usuario = { id: datos.id, nombre: datos.username, nivel: nivelFinal(nivelDe(datos), rolDe(datos.id)) };
    cache.set(clave, { usuario, hasta: Date.now() + CACHE_MS });
    if (cache.size > 500) {
      for (const [k, v] of cache) if (v.hasta <= Date.now()) cache.delete(k);
    }
    return usuario;
  }

  const middleware: MiddlewareHandler<{ Variables: Variables }> = async (c, next) => {
    const authorization = c.req.header('authorization');
    if (!authorization) return c.json({ error: 'Falta iniciar sesión' }, 401);
    let usuario: Usuario | null;
    try {
      usuario = await quienEs(authorization);
    } catch (e) {
      console.error('[auth]', e);
      return c.json({ error: 'No se pudo comprobar la sesión con RomM' }, 502);
    }
    if (!usuario) return c.json({ error: 'Sesión no válida' }, 401);
    c.set('usuario', usuario);
    await next();
  };

  return { middleware, quienEs, olvidar: () => cache.clear() };
}

const ORDEN: Record<Nivel, number> = { lector: 0, editor: 1, colaborador: 2, admin: 3 };

export function requiere(nivel: Nivel): MiddlewareHandler<{ Variables: Variables }> {
  return async (c, next) => {
    if (ORDEN[c.get('usuario').nivel] < ORDEN[nivel]) {
      return c.json({ error: `Hace falta ser ${nivel}` }, 403);
    }
    await next();
  };
}
