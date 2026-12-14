import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import * as nucleo from '../api/nucleo.ts';
import type { Locales, Transferencia } from '../api/nucleo.ts';
import { enTauri, type EstadoApp } from '../api/plataforma.ts';
import * as romm from '../api/romm.ts';
import * as servicio from '../api/servicio.ts';
import { fijarEstilosConsolas } from '../componentes/piezas.tsx';
import { ajustes } from './ajustes.ts';
import { registrar } from './registro.ts';

export type Vista =
  | { p: 'inicio' }
  | { p: 'catalogo'; plataforma: number }
  | { p: 'ficha'; rom: number }
  | { p: 'novedades' }
  | { p: 'sugerencias' }
  | { p: 'tablon' }
  | { p: 'guias'; emulador?: string }
  | { p: 'subir'; plataforma?: number }
  | { p: 'emuladores' }
  | { p: 'descargas' }
  | { p: 'perfil' }
  | { p: 'administrar' }
  | { p: 'ajustes' }
  | { p: 'consola-editar'; slug: string }
  | { p: 'buscar'; texto: string }
  | { p: 'todo'; que: 'pc' | 'consolas' | 'juegos' };

interface Contexto {
  vista: Vista;
  ir: (v: Vista) => void;
  atras: () => void;
  puedeAtras: boolean;
  yo: servicio.Yo;
  app: EstadoApp;
  salir: () => void;
}

const Ctx = createContext<Contexto | null>(null);

export function ProveedorApp({ yo, app, salir, children }: { yo: servicio.Yo; app: EstadoApp; salir: () => void; children: ReactNode }) {
  const [pila, setPila] = useState<Vista[]>(() => [{ p: ajustes().alAbrir }]);
  const ir = useCallback((v: Vista) => {
    setPila((p) => {
      // Las secciones del menú empiezan una pila nueva.
      if (['inicio', 'novedades', 'tablon', 'sugerencias', 'subir', 'emuladores', 'guias', 'descargas', 'perfil', 'administrar', 'ajustes'].includes(v.p)) return [v];
      return [...p, v];
    });
    document.querySelector('.principal')?.scrollTo(0, 0);
  }, []);
  const atras = useCallback(() => setPila((p) => (p.length > 1 ? p.slice(0, -1) : p)), []);
  const valor = useMemo(
    () => ({ vista: pila[pila.length - 1], ir, atras, puedeAtras: pila.length > 1, yo, app, salir }),
    [pila, ir, atras, yo, app, salir],
  );
  return <Ctx.Provider value={valor}>{children}</Ctx.Provider>;
}

export function useApp() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useApp fuera del proveedor');
  return c;
}

// ---- Datos compartidos ----

export const usePlataformas = () =>
  useQuery({ queryKey: ['plataformas'], queryFn: romm.plataformas, staleTime: 60_000, select: (l) => [...l].sort((a, b) => b.rom_count - a.rom_count) });

export const useConsolas = () =>
  useQuery({
    queryKey: ['consolas'],
    queryFn: async () => {
      const c = await servicio.consolas();
      fijarEstilosConsolas(c);
      return c;
    },
    staleTime: 10 * 60_000,
  });

export const useEmuladores = () => useQuery({ queryKey: ['emuladores'], queryFn: servicio.emuladores, staleTime: 10 * 60_000 });

export const useEtiquetas = () => useQuery({ queryKey: ['etiquetas'], queryFn: servicio.etiquetas, staleTime: 60_000 });

const VACIO: Locales = { juegos: [], emuladores: [], carpeta_juegos: null };
export const useLocales = () =>
  useQuery({ queryKey: ['locales'], queryFn: () => (enTauri ? nucleo.locales() : Promise.resolve(VACIO)), staleTime: 5_000 });

/** Emulador que cada uno prefiere para una consola, entre los que el grupo ha puesto. */
const CLAVE_PREFERIDO = (slug: string) => `sidape.emulador.${slug}`;
export function emuladorPreferido(slug: string, opciones: string[]): string | null {
  const guardado = localStorage.getItem(CLAVE_PREFERIDO(slug));
  return guardado && opciones.includes(guardado) ? guardado : (opciones[0] ?? null);
}
export function fijarEmuladorPreferido(slug: string, id: string | null) {
  if (id) localStorage.setItem(CLAVE_PREFERIDO(slug), id);
  else localStorage.removeItem(CLAVE_PREFERIDO(slug));
}

/** Emulador con el que se juega a una consola (el preferido o el recomendado) y si está instalado en este equipo. */
export function useEmuladorDe(slug: string | undefined) {
  const consolas = useConsolas();
  const emuladores = useEmuladores();
  const locales = useLocales();
  if (!slug) return null;
  const id = emuladorPreferido(slug, consolas.data?.[slug]?.emuladores ?? []);
  const info = emuladores.data?.find((e) => e.id === id) ?? null;
  const local = locales.data?.emuladores.find((e) => e.id === id) ?? null;
  return { id, info, local, bios: consolas.data?.[slug]?.bios ?? false, conocida: !!consolas.data?.[slug] };
}

/** Lista de transferencias que se mantiene al día con los avisos del núcleo. */
export function useTransferencias() {
  const [lista, setLista] = useState<Record<string, Transferencia>>({});
  const qc = useQueryClient();
  useEffect(() => {
    if (!enTauri) return;
    nucleo.transferencias().then((l) => setLista(Object.fromEntries(l.map((t) => [t.id, t]))));
    return nucleo.alCambiarTransferencia((t) => {
      setLista((prev) => {
        const antes = prev[t.id];
        if (antes?.estado !== t.estado) {
          const que = { descarga: 'Descarga', subida: 'Subida', emulador: 'Instalación' }[t.tipo] ?? t.tipo;
          if (t.estado === 'hecha') registrar('info', `${que} terminada: ${t.titulo}`);
          else if (t.estado === 'error') registrar('error', `${que} fallida: ${t.titulo}${t.mensaje ? ` (${t.mensaje})` : ''}`);
          else if (t.estado === 'cancelada') registrar('info', `${que} cancelada: ${t.titulo}`);
          else if (t.estado === 'en_curso' && !antes) registrar('info', `${que} empezada: ${t.titulo}`);
        }
        return { ...prev, [t.id]: t };
      });
      if (t.estado === 'hecha') qc.invalidateQueries({ queryKey: ['locales'] });
    });
  }, [qc]);
  const quitar = useCallback((id: string) => {
    setLista((prev) => {
      const { [id]: _, ...resto } = prev;
      return resto;
    });
    nucleo.quitar(id).catch(() => {});
  }, []);
  return { lista: Object.values(lista), quitar };
}

const CtxTransferencias = createContext<ReturnType<typeof useTransferencias> | null>(null);
export function ProveedorTransferencias({ children }: { children: ReactNode }) {
  const t = useTransferencias();
  return <CtxTransferencias.Provider value={t}>{children}</CtxTransferencias.Provider>;
}
export function useCola() {
  const c = useContext(CtxTransferencias);
  if (!c) throw new Error('useCola fuera del proveedor');
  return c;
}
