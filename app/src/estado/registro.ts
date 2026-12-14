// Registro de la app en este equipo: errores y cosas importantes que pasan,
// para ver qué ha fallado o pasárselo a quien lleva el servidor.
import { useSyncExternalStore } from 'react';

export type Nivel = 'error' | 'aviso' | 'info';
export interface Entrada {
  t: number;
  nivel: Nivel;
  texto: string;
}

const CLAVE = 'sidape.registro';
export const MAXIMO = 400;
let entradas: Entrada[] = cargar();
const oyentes = new Set<() => void>();

function cargar(): Entrada[] {
  try {
    const e = JSON.parse(localStorage.getItem(CLAVE) ?? '[]');
    return Array.isArray(e) ? e.slice(-MAXIMO) : [];
  } catch {
    return [];
  }
}

let pendiente = false;
function guardar() {
  if (pendiente) return;
  pendiente = true;
  setTimeout(() => {
    pendiente = false;
    try {
      localStorage.setItem(CLAVE, JSON.stringify(entradas));
    } catch {
      /* lleno: se queda solo en memoria */
    }
  }, 300);
}

/** Quita lo que no debe quedar en un registro que se puede copiar: tokens, claves y contraseñas. */
export function sinSecretos(t: string): string {
  return t
    .replace(/(Bearer\s+)[\w.\-~+/]+=*/gi, '$1…')
    .replace(/tskey-[\w-]+/g, 'tskey-…')
    .replace(/BIBLIO1\.[\w-]+/g, 'BIBLIO1.…')
    .replace(/((?:password|contraseña|clave|token)\W{0,3}[:=]\s*)\S+/gi, '$1…');
}

export function registrar(nivel: Nivel, texto: string) {
  const t = sinSecretos(texto).slice(0, 2000);
  const ultima = entradas[entradas.length - 1];
  // El mismo error repetido muchas veces seguidas no llena el registro.
  if (ultima && ultima.texto === t && ultima.nivel === nivel && Date.now() - ultima.t < 2000) return;
  entradas = [...entradas.slice(-(MAXIMO - 1)), { t: Date.now(), nivel, texto: t }];
  guardar();
  oyentes.forEach((f) => f());
}

export function borrarRegistro() {
  entradas = [];
  localStorage.removeItem(CLAVE);
  oyentes.forEach((f) => f());
}

export function registroComoTexto(lista: Entrada[] = entradas): string {
  return lista.map((e) => `${new Date(e.t).toISOString()} [${e.nivel}] ${e.texto}`).join('\n');
}

export function useRegistro(): Entrada[] {
  return useSyncExternalStore(
    (f) => (oyentes.add(f), () => oyentes.delete(f)),
    () => entradas,
  );
}

let escuchando = false;
/** Apunta los errores que nadie ha recogido. Se llama una vez al arrancar. */
export function escucharErrores() {
  if (escuchando) return;
  escuchando = true;
  window.addEventListener('error', (e) => registrar('error', `${e.message}${e.filename ? ` (${e.filename.split('/').pop()}:${e.lineno})` : ''}`));
  window.addEventListener('unhandledrejection', (e) => {
    const r = e.reason;
    registrar('error', r instanceof Error ? r.message : String(r));
  });
}
