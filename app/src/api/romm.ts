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

// Nombres que el grupo ha puesto a sus consolas (Administrar → Editar consola).
let nombresPropios: Record<string, string> = {};
export function fijarNombresConsolas(n: Record<string, string>) {
  nombresPropios = n;
}
export const nombrePlataforma = (p: Plataforma) => nombresPropios[p.fs_slug] || p.custom_name || p.display_name || p.name;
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

// --- Administración (solo cuentas admin: ámbitos users.* y platforms.write) ---

export interface UsuarioRomm {
  id: number;
  username: string;
  enabled: boolean;
  role: 'admin' | 'user';
  permission_group_id: number | null;
  last_active: string | null;
  created_at: string;
}

export interface GrupoPermisos {
  id: number;
  name: string;
  system_key: 'viewer' | 'editor' | null;
  is_default: boolean;
}

/** Consolas que RomM sabe reconocer, para añadir una nueva. */
export const plataformasSoportadas = () => pedir<Array<{ slug: string; fs_slug: string; name: string }>>('/api/platforms/supported');
/** Crea la carpeta roms/<fs_slug> en el servidor y la registra en RomM. */
export const anadirPlataforma = (fs_slug: string) => pedir<Plataforma>('/api/platforms', { metodo: 'POST', cuerpo: { fs_slug } });

export const usuarios = () => pedir<UsuarioRomm[]>('/api/users');
export const gruposPermisos = () => pedir<GrupoPermisos[]>('/api/permissions/groups');
export const crearUsuario = (username: string, password: string, admin: boolean) =>
  pedir<UsuarioRomm>('/api/users', { metodo: 'POST', cuerpo: { username, password, email: '', role: admin ? 'admin' : 'user' } });
export const ponerGrupo = (usuario: number, grupo: number | null) =>
  pedir(`/api/permissions/users/${usuario}`, { metodo: 'PUT', cuerpo: { set_group: true, permission_group_id: grupo } });
export function activarUsuario(id: number, activo: boolean) {
  const f = new FormData();
  f.set('enabled', String(activo));
  return pedir<UsuarioRomm>(`/api/users/${id}`, { metodo: 'PUT', cuerpo: f });
}
export function cambiarRolRomm(id: number, role: 'admin' | 'user') {
  const f = new FormData();
  f.set('role', role);
  return pedir<UsuarioRomm>(`/api/users/${id}`, { metodo: 'PUT', cuerpo: f });
}
export const borrarPlataforma = (id: number) => pedir(`/api/platforms/${id}`, { metodo: 'DELETE' });
