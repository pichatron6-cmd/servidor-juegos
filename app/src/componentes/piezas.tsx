import { useQuery } from '@tanstack/react-query';
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { urlImagen } from '../api/http.ts';
import * as servicio from '../api/servicio.ts';
import type { AjustePortada } from '../api/servicio.ts';
import type { Rom } from '../api/romm.ts';
import { fijarNombresConsolas, tituloRom } from '../api/romm.ts';
import { colorDe, inicial, porcentaje } from '../util/formato.ts';

const RUTAS: Record<string, ReactNode> = {
  inicio: <path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />,
  novedades: <path d="M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6-4.5-4.2 6.1-.7z" />,
  subir: <path d="M12 16V4M6 10l6-6 6 6M4 20h16" />,
  emuladores: (
    <>
      <rect x="2" y="7" width="20" height="11" rx="5" />
      <path d="M7 11v3M5.5 12.5h3" />
      <circle cx="16" cy="12" r="1" />
      <circle cx="18" cy="14" r="1" />
    </>
  ),
  idea: (
    <>
      <path d="M9 18h6M10 21h4" />
      <path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z" />
    </>
  ),
  libro: <path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 21V5M8 7h7M8 11h7" />,
  tablon: <path d="M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9l-5 4V6a1 1 0 0 1 1-1zM8 9h8M8 13h5" />,
  fijar: <path d="M9 3h6l-1 6 4 4H6l4-4zM12 13v8" />,
  descargas: <path d="M12 4v12M6 10l6 6 6-6M4 20h16" />,
  perfil: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" />
    </>
  ),
  buscar: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-4-4" />
    </>
  ),
  atras: <path d="M15 18l-6-6 6-6" />,
  jugar: <path d="M7 4l13 8-13 8z" />,
  pausa: <path d="M8 5v14M16 5v14" />,
  cerrar: <path d="M6 6l12 12M18 6L6 18" />,
  admin: (
    <>
      <path d="M4 6h16M4 12h16M4 18h16" />
      <circle cx="15" cy="6" r="2" fill="currentColor" />
      <circle cx="8" cy="12" r="2" fill="currentColor" />
      <circle cx="17" cy="18" r="2" fill="currentColor" />
    </>
  ),
  ajustes: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
    </>
  ),
  carpeta: <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />,
  ok: <path d="M5 12l5 5 9-10" />,
  recargar: <path d="M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6" />,
};

export function Icono({ n, t = 18 }: { n: keyof typeof RUTAS | string; t?: number }) {
  return (
    <svg aria-hidden="true" width={t} height={t} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      {RUTAS[n]}
    </svg>
  );
}

// Colores y abreviaturas de las consolas, como en el prototipo.
const CONSOLAS: Record<string, [string, string]> = {
  psx: ['PS1', '#a0a8c0'],
  ps2: ['PS2', '#6b8fd4'],
  ps3: ['PS3', '#8a8fa8'],
  ps4: ['PS4', '#5a7fb0'],
  psp: ['PSP', '#c9ced6'],
  ngc: ['GC', '#9a7fd4'],
  wii: ['Wii', '#6aa0d4'],
  wiiu: ['Wii U', '#5ab0c4'],
  nds: ['DS', '#b8bcc8'],
  'nintendo-dsi': ['DSi', '#6ab4d4'],
  '3ds': ['3DS', '#d46a6a'],
  xbox: ['Xbox', '#7fae6a'],
  xbox360: ['360', '#9cc46a'],
  nes: ['NES', '#c48a6a'],
  snes: ['SNES', '#b49ad4'],
  n64: ['N64', '#6ac49a'],
  gba: ['GBA', '#8a7fd4'],
  win: ['PC', '#d4a06a'],
};

// Lo que el grupo ha cambiado (abreviatura y color) gana a lo de arriba.
let personalizadas: Record<string, { corto: string | null; color: string | null }> = {};
export function fijarEstilosConsolas(c: Record<string, { corto: string | null; color: string | null; nombre?: string; editada?: boolean }>) {
  personalizadas = c;
  fijarNombresConsolas(Object.fromEntries(Object.entries(c).filter(([, v]) => v.editada && v.nombre).map(([k, v]) => [k, v.nombre!])));
}

export function estiloConsola(slug: string, nombre?: string): { corto: string; color: string } {
  const c = CONSOLAS[slug];
  const p = personalizadas[slug];
  const base = c ? { corto: c[0], color: c[1] } : { corto: (nombre ?? slug).slice(0, 4).toUpperCase(), color: colorDe(slug) };
  return { corto: p?.corto || base.corto, color: p?.color || base.color };
}

export function CajaConsola({ slug, nombre }: { slug: string; nombre?: string }) {
  const e = estiloConsola(slug, nombre);
  return (
    <div className="caja-consola" style={{ background: e.color }}>
      {e.corto}
    </div>
  );
}

export function Imagen({ ruta, alt, className }: { ruta: string | null | undefined; alt: string; className?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    setUrl(null);
    if (ruta) urlImagen(ruta).then((u) => vivo && setUrl(u)).catch(() => {});
    return () => {
      vivo = false;
    };
  }, [ruta]);
  return url ? <img src={url} alt={alt} className={className} loading="lazy" /> : null;
}

/** Cómo se coloca la portada de cada juego en su recuadro (lo decide el grupo). */
export const usePortadas = () => useQuery({ queryKey: ['portadas'], queryFn: servicio.portadas, staleTime: 5 * 60_000, retry: false });

export const AJUSTE_POR_DEFECTO: AjustePortada = { modo: 'encajar', zoom: 1, x: 50, y: 50 };

/** Estilo de la imagen principal: entera o llenando el recuadro, con zoom y punto de enfoque. */
export function estiloAjuste(a: AjustePortada): CSSProperties {
  const origen = `${a.x}% ${a.y}%`;
  return {
    objectFit: a.modo === 'rellenar' ? 'cover' : 'contain',
    objectPosition: origen,
    transform: a.zoom !== 1 ? `scale(${a.zoom})` : undefined,
    transformOrigin: origen,
  };
}

/**
 * Imagen de portada dentro de un recuadro de forma fija: detrás va la misma
 * imagen difuminada, así una caja de DS o una captura cuadrada se ven enteras
 * sin dejar bandas vacías.
 */
export function ImagenPortada({ ruta, alt, ajuste }: { ruta: string | null | undefined; alt: string; ajuste: AjustePortada }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    setUrl(null);
    if (ruta) urlImagen(ruta).then((u) => vivo && setUrl(u)).catch(() => {});
    return () => {
      vivo = false;
    };
  }, [ruta]);
  if (!url) return null;
  return (
    <>
      <img src={url} alt="" aria-hidden="true" className="portada-difuminada" loading="lazy" />
      <img src={url} alt={alt} className="portada-principal" style={estiloAjuste(ajuste)} loading="lazy" />
    </>
  );
}

export function Portada({ rom, local, grande, ajuste }: { rom: Rom; local?: boolean; grande?: boolean; ajuste?: AjustePortada }) {
  const portadas = usePortadas();
  const ruta = (grande ? rom.path_cover_large : rom.path_cover_small) || rom.path_cover_large || rom.path_cover_small;
  const a = ajuste ?? portadas.data?.[rom.id] ?? AJUSTE_POR_DEFECTO;
  return (
    <div className="portada" style={{ background: colorDe(rom.fs_name) }}>
      <span className="sin-imagen">{tituloRom(rom)}</span>
      <ImagenPortada ruta={ruta} alt={`Portada de ${tituloRom(rom)}`} ajuste={a} />
      {local && <span className="marca-local">En este PC</span>}
    </div>
  );
}

export function Avatar({ nombre }: { nombre: string }) {
  return (
    <div className="avatar" style={{ background: colorDe(nombre) }} aria-hidden="true">
      {inicial(nombre)}
    </div>
  );
}

export function Progreso({ hechos, total, hecha }: { hechos: number; total: number; hecha?: boolean }) {
  const p = hecha ? 100 : porcentaje(hechos, total);
  return (
    <div className={`barra-progreso${hecha ? ' hecha' : ''}`} role="progressbar" aria-valuenow={p} aria-valuemin={0} aria-valuemax={100}>
      <div style={{ width: `${p}%` }} />
    </div>
  );
}

export function Cargando({ texto = 'Cargando…' }: { texto?: string }) {
  return <div className="cargando">{texto}</div>;
}

export function Fallo({ error, reintentar }: { error: unknown; reintentar?: () => void }) {
  const msg = error instanceof Error ? error.message : String(error);
  return (
    <div className="error-caja fila entre">
      <span>{msg}</span>
      {reintentar && (
        <button className="boton" onClick={reintentar}>
          Reintentar
        </button>
      )}
    </div>
  );
}
