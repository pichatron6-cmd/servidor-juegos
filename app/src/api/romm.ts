// API de RomM 5.5 que usa la app (comprobada contra el código de la 5.5.2).
import { consulta, pedir } from './http.ts';

export interface Plataforma {
  id: number;
  slug: string;
  fs_slug: string;
  name: string;
  custom_name?: string | null;
  display_name?: string;
  rom_count: number;
}

export interface ArchivoRom {
  id: number;
  file_name: string;
  file_size_bytes: number;
}

export interface Rom {
  id: number;
  name: string | null;
  fs_name: string;
  platform_id: number;
  platform_slug: string;
  platform_display_name: string;
  fs_size_bytes: number;
  summary: string | null;
  path_cover_small: string | null;
  path_cover_large: string | null;
  url_cover: string | null;
  regions: string[];
  languages: string[];
  has_multiple_files: boolean;
  created_at: string;
  igdb_id: number | null;
  ss_id: number | null;
  metadatum: { genres: string[]; first_release_date: number | null };
  merged_screenshots?: string[];
  files?: ArchivoRom[];
}

export interface Pagina<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}

export interface Coincidencia {
  igdb_id: number | null;
  ss_id: number | null;
  moby_id: number | null;
  platform_id: number;
  name: string;
  summary: string;
  igdb_url_cover: string;
  ss_url_cover: string;
  moby_url_cover: string;
  launchbox_url_cover: string;
}

export interface PortadaBuscada {
  provider: string;
  name: string;
  resources: Array<{ thumb: string; url: string; type: string }>;
}

export const nombrePlataforma = (p: Plataforma) => p.custom_name || p.display_name || p.name;
export const tituloRom = (r: Rom) => r.name || r.fs_name;
export const anio = (r: Rom) => (r.metadatum?.first_release_date ? new Date(r.metadatum.first_release_date).getUTCFullYear() : null);

export const plataformas = () => pedir<Plataforma[]>('/api/platforms');

export function roms(p: {
  plataforma?: number;
  buscar?: string;
  ids?: number[];
  orden?: 'name' | 'created_at' | 'fs_size_bytes';
  dir?: 'asc' | 'desc';
  limite?: number;
  desde?: number;
}) {
  return pedir<Pagina<Rom>>(
    '/api/roms' +
      consulta({
        platform_ids: p.plataforma,
        search_term: p.buscar,
        rom_ids: p.ids,
        order_by: p.orden ?? 'name',
        order_dir: p.dir ?? 'asc',
        limit: p.limite ?? 60,
        offset: p.desde ?? 0,
        with_char_index: false,
      }),
  );
}

export const rom = (id: number) => pedir<Rom>(`/api/roms/${id}`);

export const buscarCoincidencias = (romId: number, termino: string) =>
  pedir<Coincidencia[]>('/api/search/roms' + consulta({ rom_id: romId, search_term: termino, search_by: 'name' }));

export const buscarPortadas = (termino: string) => pedir<PortadaBuscada[]>('/api/search/cover' + consulta({ search_term: termino }));

/** Cambia los datos de un juego. Con igdb_id o ss_id, RomM vuelve a traer sus metadatos. */
export function actualizarRom(
  id: number,
  datos: { name?: string; summary?: string; igdb_id?: number | null; ss_id?: number | null; moby_id?: number | null; url_cover?: string },
  portada?: File,
) {
  const f = new FormData();
  for (const [k, v] of Object.entries(datos)) if (v !== undefined && v !== null) f.append(k, String(v));
  if (portada) f.append('artwork', portada, portada.name);
  return pedir<Rom>(`/api/roms/${id}`, { metodo: 'PUT', cuerpo: f });
}

/** Busca el juego que acaba de crear el escaneo a partir del nombre de su archivo. */
export async function buscarPorArchivo(plataforma: number, archivo: string): Promise<Rom | null> {
  const sinExt = archivo.replace(/\.[^.]+$/, '');
  const termino = sinExt.replace(/\s*[([].*$/, '').trim() || sinExt;
  const r = await roms({ plataforma, buscar: termino, orden: 'created_at', dir: 'desc', limite: 50 });
  return r.items.find((x) => x.fs_name === archivo || x.fs_name === sinExt) ?? null;
}
