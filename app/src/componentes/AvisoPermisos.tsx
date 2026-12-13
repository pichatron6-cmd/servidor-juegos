// RomM guarda los permisos dentro del token al iniciar sesión y, al renovarlo,
// copia los del token anterior. Si un admin te da (o te quita) permisos, la
// sesión sigue con los viejos hasta que vuelves a entrar: por eso «Puede subir
// juegos» no dejaba subir. Aquí se compara y se avisa.
import { useQuery } from '@tanstack/react-query';
import { pedir } from '../api/http.ts';
import { token } from '../api/plataforma.ts';
import { useApp } from '../estado/contexto.tsx';

/** Ámbitos (scopes) que lleva un token JWT de RomM, o null si no se puede leer. */
export function ambitosDelToken(jwt: string): Set<string> | null {
  try {
    const parte = jwt.split('.')[1];
    if (!parte) return null;
    const b64 = parte.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(parte.length / 4) * 4, '=');
    const datos = JSON.parse(atob(b64)) as { scopes?: unknown };
    if (typeof datos.scopes === 'string') return new Set(datos.scopes.split(/\s+/).filter(Boolean));
    if (Array.isArray(datos.scopes)) return new Set(datos.scopes.map(String));
    return null;
  } catch {
    return null;
  }
}

/** ¿Tiene la cuenta permisos que el token no lleva, o al revés? */
export function permisosCambiados(token: Set<string>, cuenta: string[]): boolean {
  const c = new Set(cuenta);
  return [...c].some((a) => !token.has(a)) || [...token].some((a) => !c.has(a));
}

export function AvisoPermisos() {
  const { salir } = useApp();
  const cambiados = useQuery({
    queryKey: ['permisos-sesion'],
    queryFn: async () => {
      const t = ambitosDelToken(await token());
      if (!t) return false;
      const yo = await pedir<{ oauth_scopes?: string[] }>('/api/users/me');
      return permisosCambiados(t, yo.oauth_scopes ?? []);
    },
    refetchInterval: 5 * 60_000,
    retry: false,
  });
  if (!cambiados.data) return null;
  return (
    <button className="aviso-partidas aviso" onClick={() => void salir()} title="Cerrar sesión para volver a entrar">
      Te han cambiado los permisos. Pulsa aquí y vuelve a iniciar sesión para que se apliquen.
    </button>
  );
}
