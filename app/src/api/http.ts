// Peticiones al servidor (RomM y el servicio propio) a través del conector.
import { conexion, ErrorApp, olvidarToken, reconectar, SIN_SESION, token } from './plataforma.ts';
import { registrar } from '../estado/registro.ts';

export interface Opciones {
  metodo?: string;
  cuerpo?: unknown;
  /** No mandar el token (rutas públicas como /extra/salud) */
  anonimo?: boolean;
  cabeceras?: Record<string, string>;
  /** Devolver la respuesta tal cual (imágenes, blobs) */
  crudo?: boolean;
}

let alPerderSesion: (() => void) | null = null;
let alCambiarServicio: (() => void) | null = null;
/** Se llama tras cada cambio que acepta el servicio (/extra/…), que puede haber anotado algo en el registro. */
export function avisarCambiosServicio(f: () => void) {
  alCambiarServicio = f;
}
export function avisarSinSesion(f: () => void) {
  alPerderSesion = f;
}

async function mensajeDeError(res: Response): Promise<string> {
  const texto = await res.text().catch(() => '');
  try {
    const j = JSON.parse(texto) as { detail?: unknown; error?: unknown };
    const d = j.detail ?? j.error;
    if (typeof d === 'string') return d;
    if (Array.isArray(d)) return d.map((x) => (x as { msg?: string }).msg ?? JSON.stringify(x)).join('; ');
  } catch {
    /* no es JSON */
  }
  return texto.slice(0, 200) || `Error ${res.status}`;
}

export async function pedir<T = unknown>(ruta: string, o: Opciones = {}, reintento = 0): Promise<T> {
  const c = await conexion();
  const cabeceras: Record<string, string> = { 'X-Conector-Clave': c.clave, accept: 'application/json', ...o.cabeceras };
  if (!o.anonimo) {
    try {
      cabeceras.authorization = `Bearer ${await token()}`;
    } catch (e) {
      if (e instanceof ErrorApp && e.message === SIN_SESION) alPerderSesion?.();
      throw e;
    }
  }
  let cuerpo: BodyInit | undefined;
  if (o.cuerpo instanceof FormData || o.cuerpo instanceof URLSearchParams || o.cuerpo instanceof Blob) {
    cuerpo = o.cuerpo;
  } else if (o.cuerpo !== undefined) {
    cuerpo = JSON.stringify(o.cuerpo);
    cabeceras['content-type'] = 'application/json';
  }

  let res: Response;
  try {
    res = await fetch(c.base + ruta, { method: o.metodo ?? 'GET', headers: cabeceras, body: cuerpo });
  } catch {
    // El conector se ha caído o ha cambiado de puerto: se arranca de nuevo una vez.
    if (reintento === 0) {
      await reconectar().catch(() => {});
      return pedir(ruta, o, 1);
    }
    registrar('error', `${o.metodo ?? 'GET'} ${ruta.split('?')[0]}: no se llega al servidor`);
    throw new ErrorApp('No se llega al servidor. Revisa tu conexión a internet.');
  }
  if (res.status === 401 && !o.anonimo && reintento === 0) {
    olvidarToken();
    return pedir(ruta, o, 1);
  }
  if (!res.ok) {
    if (res.status === 401) alPerderSesion?.();
    const m = await mensajeDeError(res);
    registrar(res.status >= 500 ? 'error' : 'aviso', `${o.metodo ?? 'GET'} ${ruta.split('?')[0]} → ${res.status}: ${m}`);
    throw new ErrorApp(m, res.status);
  }
  if ((o.metodo ?? 'GET') !== 'GET' && ruta.startsWith('/extra/')) alCambiarServicio?.();
  if (o.crudo) return res as T;
  if (res.status === 204) return undefined as T;
  const tipo = res.headers.get('content-type') ?? '';
  return (tipo.includes('json') ? res.json() : res.text()) as Promise<T>;
}

export function consulta(p: Record<string, string | number | boolean | undefined | null | Array<string | number>>): string {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(p)) {
    if (v === undefined || v === null || v === '') continue;
    if (Array.isArray(v)) v.forEach((x) => u.append(k, String(x)));
    else u.set(k, String(v));
  }
  const s = u.toString();
  return s ? `?${s}` : '';
}

// Imágenes de RomM: piden sesión, así que se bajan como blob y se cachean.
const imagenes = new Map<string, Promise<string>>();
export function urlImagen(ruta: string): Promise<string> {
  if (/^(https?:|data:|blob:)/.test(ruta)) return Promise.resolve(ruta);
  let p = imagenes.get(ruta);
  if (!p) {
    p = pedir<Response>(ruta, { crudo: true, cabeceras: { accept: 'image/*' } })
      .then((r) => r.blob())
      .then((b) => URL.createObjectURL(b));
    p.catch(() => imagenes.delete(ruta));
    imagenes.set(ruta, p);
  }
  return p;
}
