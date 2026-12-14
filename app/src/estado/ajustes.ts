// Ajustes de cada uno en este equipo: tema, color, tamaño y comportamiento.
// Se guardan en el navegador de la app (localStorage) y se aplican al <html>.
import { useSyncExternalStore } from 'react';

export type Tema = 'noche' | 'medianoche' | 'pizarra' | 'bosque' | 'vino';
export type Vista = 'inicio' | 'novedades' | 'descargas';

export interface Ajustes {
  tema: Tema;
  acento: string;
  /** Tamaño de toda la interfaz, 0.9 a 1.25 */
  escala: number;
  tarjetas: 'normales' | 'grandes';
  fondoDinamico: boolean;
  animaciones: boolean;
  reloj24: boolean;
  segundos: boolean;
  alAbrir: Vista;
  nuevoEnSidape: boolean;
}

export const POR_DEFECTO: Ajustes = {
  tema: 'noche',
  acento: '#ff8a3d',
  escala: 1,
  tarjetas: 'normales',
  fondoDinamico: true,
  animaciones: true,
  reloj24: true,
  segundos: false,
  alAbrir: 'inicio',
  nuevoEnSidape: true,
};

export const TEMAS: Record<Tema, { nombre: string; vars: Record<string, string> }> = {
  noche: { nombre: 'Noche', vars: {} },
  medianoche: {
    nombre: 'Medianoche (negro puro)',
    vars: { '--fondo': '#000000', '--barra': '#000000', '--tarjeta': '#0d0e11', '--tarjeta-2': '#14161a', '--borde': '#1c1f25', '--borde-2': '#23272e' },
  },
  pizarra: {
    nombre: 'Pizarra',
    vars: { '--fondo': '#121821', '--barra': '#0c1118', '--tarjeta': '#1a2230', '--tarjeta-2': '#212b3b', '--borde': '#263143', '--borde-2': '#2f3b50' },
  },
  bosque: {
    nombre: 'Bosque',
    vars: { '--fondo': '#0c1a12', '--barra': '#07120b', '--lateral': '#0f1f16', '--tarjeta': '#14281c', '--tarjeta-2': '#1a3324', '--borde': '#22412e', '--borde-2': '#2b4e38' },
  },
  vino: {
    nombre: 'Vino',
    vars: { '--fondo': '#150f12', '--barra': '#0e0a0c', '--tarjeta': '#20161b', '--tarjeta-2': '#281c22', '--borde': '#33232b', '--borde-2': '#3d2b34' },
  },
};

export const ACENTOS: Array<[string, string]> = [
  ['Naranja', '#ff8a3d'],
  ['Azul', '#4d9fff'],
  ['Verde', '#3ecf8e'],
  ['Morado', '#a77bff'],
  ['Rosa', '#ff6fb1'],
  ['Rojo', '#ff5a5a'],
  ['Amarillo', '#f5c542'],
];

const CLAVE = 'sidape.ajustes';
let actuales: Ajustes = leer();
const oyentes = new Set<() => void>();

function leer(): Ajustes {
  try {
    const g = JSON.parse(localStorage.getItem(CLAVE) ?? '{}') as Partial<Ajustes>;
    return limpiar({ ...POR_DEFECTO, ...g });
  } catch {
    return { ...POR_DEFECTO };
  }
}

/** Deja los valores dentro de lo que la app entiende. */
export function limpiar(a: Ajustes): Ajustes {
  return {
    ...a,
    tema: a.tema in TEMAS ? a.tema : POR_DEFECTO.tema,
    acento: /^#[0-9a-f]{6}$/i.test(a.acento) ? a.acento : POR_DEFECTO.acento,
    escala: Math.min(1.25, Math.max(0.9, Number(a.escala) || 1)),
    tarjetas: a.tarjetas === 'grandes' ? 'grandes' : 'normales',
    alAbrir: ['inicio', 'novedades', 'descargas'].includes(a.alAbrir) ? a.alAbrir : 'inicio',
  };
}

export function ajustes(): Ajustes {
  return actuales;
}

export function cambiarAjustes(c: Partial<Ajustes>) {
  actuales = limpiar({ ...actuales, ...c });
  localStorage.setItem(CLAVE, JSON.stringify(actuales));
  aplicar(actuales);
  oyentes.forEach((f) => f());
}

export function restablecerAjustes() {
  localStorage.removeItem(CLAVE);
  actuales = { ...POR_DEFECTO };
  aplicar(actuales);
  oyentes.forEach((f) => f());
}

export function useAjustes(): Ajustes {
  return useSyncExternalStore(
    (f) => (oyentes.add(f), () => oyentes.delete(f)),
    () => actuales,
  );
}

/** Pone el tema y las opciones en el <html>. */
export function aplicar(a: Ajustes = actuales) {
  const raiz = document.documentElement;
  for (const t of Object.values(TEMAS)) for (const k of Object.keys(t.vars)) raiz.style.removeProperty(k);
  for (const [k, v] of Object.entries(TEMAS[a.tema].vars)) raiz.style.setProperty(k, v);
  raiz.style.setProperty('--acento', a.acento);
  raiz.style.setProperty('--acento-claro', `color-mix(in srgb, ${a.acento} 65%, white)`);
  raiz.style.setProperty('--acento-fondo', `color-mix(in srgb, ${a.acento} 16%, ${TEMAS[a.tema].vars['--fondo'] ?? '#0f1115'})`);
  raiz.style.setProperty('--escala', String(a.escala));
  raiz.dataset.tarjetas = a.tarjetas;
  raiz.dataset.animaciones = a.animaciones ? 'si' : 'no';
  raiz.dataset.tema = a.tema;
}
