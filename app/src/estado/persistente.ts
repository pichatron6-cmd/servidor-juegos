// Estado que sobrevive al cambiar de pantalla (mientras la app esté abierta).
// Funciona como useState, pero el valor vive aquí y no en la pantalla: si te
// vas a otra ventana y vuelves, sigue igual. Lo usa el asistente de subida.
import { useCallback, useSyncExternalStore } from 'react';

const valores = new Map<string, unknown>();
const oyentes = new Set<() => void>();
let version = 0;

function avisar() {
  version++;
  for (const o of oyentes) o();
}

function suscribir(o: () => void) {
  oyentes.add(o);
  return () => oyentes.delete(o);
}

export function leer<T>(clave: string): T | undefined {
  return valores.get(clave) as T | undefined;
}

export function escribir<T>(clave: string, valor: T) {
  if (Object.is(valores.get(clave), valor)) return;
  valores.set(clave, valor);
  avisar();
}

/** Borra todas las claves que empiezan por `prefijo`. */
export function olvidar(prefijo: string) {
  let cambio = false;
  for (const k of [...valores.keys()]) {
    if (k.startsWith(prefijo)) {
      valores.delete(k);
      cambio = true;
    }
  }
  if (cambio) avisar();
}

export function usePersistente<T>(clave: string, inicial: T | (() => T)): [T, (v: T | ((previo: T) => T)) => void] {
  useSyncExternalStore(suscribir, () => version);
  if (!valores.has(clave)) valores.set(clave, typeof inicial === 'function' ? (inicial as () => T)() : inicial);
  const valor = valores.get(clave) as T;
  const poner = useCallback(
    (v: T | ((previo: T) => T)) => {
      const previo = valores.get(clave) as T;
      escribir(clave, typeof v === 'function' ? (v as (p: T) => T)(previo) : v);
    },
    [clave],
  );
  return [valor, poner];
}

/** Para avisos fuera de la pantalla (p. ej. el menú): se repinta cuando cambia algo. */
export function useVersionPersistente() {
  return useSyncExternalStore(suscribir, () => version);
}
