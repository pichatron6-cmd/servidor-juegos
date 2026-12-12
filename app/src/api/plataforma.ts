// Puente con el núcleo de la app (Rust). Dentro de Tauri, las peticiones van al
// conector local con su clave y el token lo da el núcleo. En el navegador
// (desarrollo con `npm run dev`) se usa el proxy /srv de Vite y la sesión se
// guarda en sessionStorage; descargas, subidas y emuladores no están.
import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';

export const enTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export interface Conexion {
  base: string;
  clave: string;
}

export interface Servidor {
  modo: 'tailscale' | 'directo';
  host: string;
  puerto: number;
  nombre: string;
  nombre_equipo: string;
}

export interface EstadoApp {
  servidor: Servidor | null;
  carpeta_juegos: string | null;
  version: string;
  sistema: 'windows' | 'linux' | 'macos';
  /** Si esta compilación sabe actualizarse sola desde el servidor */
  actualizable: boolean;
}

export class ErrorApp extends Error {
  constructor(
    message: string,
    public estado = 0,
  ) {
    super(message);
  }
}

export const SIN_SESION = 'SIN_SESION';
export const SIN_SERVIDOR = 'SIN_SERVIDOR';

function aError(e: unknown): ErrorApp {
  if (e instanceof ErrorApp) return e;
  return new ErrorApp(typeof e === 'string' ? e : e instanceof Error ? e.message : String(e));
}

export async function llamar<T>(orden: string, args?: Record<string, unknown>): Promise<T> {
  if (!enTauri) throw new ErrorApp('Esto solo funciona en la app instalada.');
  try {
    return await invoke<T>(orden, args);
  } catch (e) {
    throw aError(e);
  }
}

export function escuchar<T>(evento: string, f: (dato: T) => void): () => void {
  if (!enTauri) return () => {};
  let quitar: UnlistenFn | undefined;
  let cancelado = false;
  listen<T>(evento, (e) => f(e.payload)).then((u) => (cancelado ? u() : (quitar = u)));
  return () => {
    cancelado = true;
    quitar?.();
  };
}

// ---------------------------------------------------------------- Estado

const NAVEGADOR_SERVIDOR = 'estanteria-navegador-servidor';

export async function estadoApp(): Promise<EstadoApp> {
  if (enTauri) return llamar('estado_app');
  return {
    servidor: sessionStorage.getItem(NAVEGADOR_SERVIDOR)
      ? { modo: 'directo', host: '/srv', puerto: 0, nombre: 'Biblioteca (navegador)', nombre_equipo: '' }
      : null,
    carpeta_juegos: null,
    version: 'dev',
    sistema: 'windows',
    actualizable: false,
  };
}

// ------------------------------------------------------------- Conexión

let conexionActual: Promise<Conexion> | null = null;

export function conexion(): Promise<Conexion> {
  if (!enTauri) return Promise.resolve({ base: '/srv', clave: 'navegador' });
  conexionActual ??= llamar<Conexion>('conexion').catch((e) => {
    conexionActual = null;
    throw e;
  });
  return conexionActual;
}

export async function conectarInvitacion(codigo: string): Promise<Conexion> {
  conexionActual = llamar<Conexion>('conectar_invitacion', { codigo });
  return conexionActual;
}

export async function conectarDirecto(url: string): Promise<Conexion> {
  if (!enTauri) {
    sessionStorage.setItem(NAVEGADOR_SERVIDOR, url);
    return conexion();
  }
  conexionActual = llamar<Conexion>('conectar_directo', { url });
  return conexionActual;
}

export async function reconectar(): Promise<void> {
  conexionActual = null;
  if (enTauri) conexionActual = llamar<Conexion>('reconectar');
  await conexionActual;
}

export async function olvidarServidor(): Promise<void> {
  conexionActual = null;
  tokenCache = null;
  if (enTauri) return llamar('olvidar_servidor');
  sessionStorage.clear();
}

// --------------------------------------------------------------- Sesión

let tokenCache: { valor: string; hasta: number } | null = null;
const NAVEGADOR_TOKEN = 'estanteria-navegador-token';

export async function token(): Promise<string> {
  if (tokenCache && tokenCache.hasta > Date.now()) return tokenCache.valor;
  let valor: string;
  if (enTauri) {
    valor = await llamar<string>('token');
  } else {
    const t = sessionStorage.getItem(NAVEGADOR_TOKEN);
    if (!t) throw new ErrorApp(SIN_SESION);
    valor = t;
  }
  // El núcleo renueva el token; aquí solo se guarda un minuto.
  tokenCache = { valor, hasta: Date.now() + 60_000 };
  return valor;
}

export async function iniciarSesion(usuario: string, clave: string): Promise<unknown> {
  tokenCache = null;
  if (enTauri) return llamar('iniciar_sesion', { usuario, clave });

  // Navegador: el mismo baile que hace el núcleo.
  const basic = 'Basic ' + btoa(unescape(encodeURIComponent(`${usuario}:${clave}`)));
  const yoRes = await fetch('/srv/api/users/me', { headers: { authorization: basic } });
  if (!yoRes.ok) throw new ErrorApp('Usuario o contraseña incorrectos.', yoRes.status);
  const yo = (await yoRes.json()) as { oauth_scopes?: string[] };
  const form = new URLSearchParams({
    grant_type: 'password',
    username: usuario,
    password: clave,
    scope: (yo.oauth_scopes ?? []).join(' '),
  });
  const res = await fetch('/srv/api/token', { method: 'POST', body: form });
  if (!res.ok) throw new ErrorApp('Usuario o contraseña incorrectos.', res.status);
  const t = (await res.json()) as { access_token: string };
  sessionStorage.setItem(NAVEGADOR_TOKEN, t.access_token);
  return yo;
}

export async function cerrarSesion(): Promise<void> {
  tokenCache = null;
  if (enTauri) return llamar('cerrar_sesion');
  sessionStorage.removeItem(NAVEGADOR_TOKEN);
}

export function olvidarToken() {
  tokenCache = null;
}
