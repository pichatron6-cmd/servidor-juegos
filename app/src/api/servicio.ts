// Servicio propio de la biblioteca (/extra): etiquetas, notas, emuladores,
// novedades e invitaciones. Ver la tabla de la API en el README del repo.
import { consulta, pedir } from './http.ts';

export type Nivel = 'lector' | 'editor' | 'colaborador' | 'admin';

const ORDEN_NIVEL: Record<Nivel, number> = { lector: 0, editor: 1, colaborador: 2, admin: 3 };
/** ¿Llega este usuario al nivel pedido? Cada nivel puede lo de los de debajo. */
export const puede = (yo: { nivel: Nivel }, nivel: Nivel) => ORDEN_NIVEL[yo.nivel] >= ORDEN_NIVEL[nivel];

export interface Yo {
  id: number;
  nombre: string;
  nivel: Nivel;
}

export interface Guia {
  titulo: string;
  texto: string;
  enlace?: string | null;
}

export interface Consola {
  nombre: string;
  /** El recomendado: el primero de `emuladores`. */
  emulador: string | null;
  /** Emuladores con los que se puede jugar, el recomendado primero. */
  emuladores: string[];
  bios: boolean;
  corto: string | null;
  color: string | null;
  descripcion: string | null;
  guias: Guia[];
  imagen: string | null;
  editada: boolean;
}

export type CambiosConsola = Partial<Pick<Consola, 'nombre' | 'corto' | 'color' | 'descripcion' | 'guias' | 'emuladores' | 'bios'>>;

export interface Descarga {
  sistema: 'windows' | 'linux' | 'macos';
  nombre: string;
  url: string;
  tamano: number;
}

export interface Emulador {
  id: string;
  nombre: string;
  web: string;
  sistemas: string[];
  necesita: string | null;
  consolas: string[];
  version: string | null;
  publicada_en: string | null;
  pagina_version: string | null;
  descargas: Descarga[];
  comprobado_en: string | null;
  error: string | null;
  /** Añadido por el grupo (no viene en el catálogo). */
  propio?: boolean;
  /** Repositorio de GitHub de un emulador propio. */
  github?: string | null;
  /** Cómo se le pasa el juego; `{juego}` es la ruta. */
  argumentos?: string | null;
  nota?: string | null;
}

export interface DatosEmulador {
  nombre: string;
  web: string | null;
  github: string | null;
  sistemas: string[];
  argumentos: string | null;
  nota: string | null;
  consolas?: string[];
}

export interface Etiqueta {
  id: number;
  nombre: string;
  categoria: string;
  color: string | null;
  juegos?: number;
}

export interface Nota {
  id: number;
  autor: string;
  texto: string;
  creada_en: string;
  editada_en: string | null;
}

export interface Ficha {
  rom_id: number;
  info: { emulador: string | null; ajustes: string | null; subido_por: string | null } | null;
  etiquetas: Array<Etiqueta & { marcada_por: string }>;
  notas: Nota[];
}

export interface Resumen {
  etiquetas: number[];
  emulador: string | null;
  subido_por: string | null;
  notas: number;
}

export interface Actividad {
  id: number;
  tipo: 'subida' | 'nota' | 'etiquetas' | 'destacado' | string;
  usuario: string;
  rom_id: number | null;
  detalle: Record<string, unknown> | null;
  creada_en: string;
}

export interface Novedades {
  destacado: { rom_id: number; texto: string | null; puesto_por: string; desde: string } | null;
  subidas: Array<{ rom_id: number; usuario: string; creada_en: string }>;
  actividad: Actividad[];
}

export interface Invitacion {
  id: number;
  para: string;
  creada_por: string;
  creada_en: string;
  expira_en: string | null;
  origen: string;
  estado: string;
}

export const salud = () => pedir<{ ok: boolean; nombre: string; version: string }>('/extra/salud', { anonimo: true });
export const yo = () => pedir<Yo>('/extra/yo');
export const consolas = () => pedir<Record<string, Consola>>('/extra/consolas');
export const guardarConsola = (slug: string, cambios: { [K in keyof CambiosConsola]: CambiosConsola[K] | null }) =>
  pedir<Consola>(`/extra/consolas/${slug}`, { metodo: 'PUT', cuerpo: cambios });
export const restablecerConsola = (slug: string) => pedir<Consola>(`/extra/consolas/${slug}`, { metodo: 'DELETE' });
export const subirImagenConsola = (slug: string, imagen: Blob) => pedir<Consola>(`/extra/consolas/${slug}/imagen`, { metodo: 'PUT', cuerpo: imagen, cabeceras: { 'content-type': imagen.type } });
export const quitarImagenConsola = (slug: string) => pedir<Consola>(`/extra/consolas/${slug}/imagen`, { metodo: 'DELETE' });
export const borrarCarpetaConsola = (slug: string) => pedir(`/extra/consolas/${slug}/carpeta`, { metodo: 'DELETE' });
export const emuladores = () => pedir<Emulador[]>('/extra/emuladores');
export const comprobarEmuladores = () => pedir<Emulador[]>('/extra/emuladores/comprobar', { metodo: 'POST' });
export const crearEmulador = (d: DatosEmulador) => pedir<Emulador>('/extra/emuladores', { metodo: 'POST', cuerpo: d });
export const cambiarEmulador = (id: string, d: Partial<DatosEmulador>) => pedir<Emulador>(`/extra/emuladores/${encodeURIComponent(id)}`, { metodo: 'PATCH', cuerpo: d });
export const borrarEmulador = (id: string) => pedir(`/extra/emuladores/${encodeURIComponent(id)}`, { metodo: 'DELETE' });

export const etiquetas = () => pedir<{ categorias: string[]; etiquetas: Etiqueta[] }>('/extra/etiquetas');
export const crearEtiqueta = (nombre: string, categoria: string) =>
  pedir<Etiqueta>('/extra/etiquetas', { metodo: 'POST', cuerpo: { nombre, categoria } });

export const juegosFiltrados = (p: { etiquetas?: number[]; subido_por?: string }) =>
  pedir<{ roms: number[] }>('/extra/juegos' + consulta({ etiquetas: p.etiquetas?.join(','), subido_por: p.subido_por }));
export const resumen = (roms: number[]) =>
  roms.length
    ? pedir<Record<string, Resumen>>('/extra/juegos/resumen' + consulta({ roms: roms.join(',') }))
    : Promise.resolve({} as Record<string, Resumen>);
export const ficha = (romId: number) => pedir<Ficha>(`/extra/juegos/${romId}`);
export const ponerEtiquetas = (romId: number, ids: number[]) =>
  pedir(`/extra/juegos/${romId}/etiquetas`, { metodo: 'PUT', cuerpo: { etiquetas: ids } });
export const ponerEmulador = (romId: number, emulador: string | null, ajustes: string | null) =>
  pedir(`/extra/juegos/${romId}/emulador`, { metodo: 'PUT', cuerpo: { emulador, ajustes } });
export const marcarSubido = (romId: number, nombre: string, consola: string) =>
  pedir(`/extra/juegos/${romId}/subido`, { metodo: 'POST', cuerpo: { nombre, consola } });
export type ModoPortada = 'encajar' | 'rellenar';
export interface AjustePortada {
  modo: ModoPortada;
  zoom: number;
  x: number;
  y: number;
}
export const portadas = () => pedir<Record<string, AjustePortada>>('/extra/juegos/portadas');
export const ponerPortada = (romId: number, a: AjustePortada) => pedir<AjustePortada>(`/extra/juegos/${romId}/portada`, { metodo: 'PUT', cuerpo: a });
export const quitarAjustePortada = (romId: number) => pedir(`/extra/juegos/${romId}/portada`, { metodo: 'DELETE' });
export const crearNota = (romId: number, texto: string) => pedir<Nota>(`/extra/juegos/${romId}/notas`, { metodo: 'POST', cuerpo: { texto } });
export const borrarNota = (id: number) => pedir(`/extra/juegos/notas/${id}`, { metodo: 'DELETE' });
/** Borra el juego del servidor por completo: archivo, ficha, portada, etiquetas, notas y novedades. Quien lo subió o un admin. */
export const borrarJuego = (romId: number) => pedir(`/extra/juegos/${romId}`, { metodo: 'DELETE' });
/** Quién puede borrar un juego del servidor: quien lo subió o un admin (lo mismo que comprueba el servicio). */
export const puedeBorrarJuego = (yo: { nombre: string; nivel: string }, subidoPor: string | null | undefined) =>
  yo.nivel === 'admin' || (!!subidoPor && subidoPor === yo.nombre);

export const novedades = () => pedir<Novedades>('/extra/novedades');
export const destacar = (romId: number, texto: string) => pedir('/extra/novedades/destacado', { metodo: 'PUT', cuerpo: { rom_id: romId, texto } });

export const invitaciones = () => pedir<{ tailscale_configurado: boolean; invitaciones: Invitacion[] }>('/extra/invitaciones');
export const crearInvitacion = (para: string, clave?: string) =>
  pedir<{ id: number; codigo: string }>('/extra/invitaciones', { metodo: 'POST', cuerpo: clave ? { para, clave } : { para, dias: 7 } });
export const revocarInvitacion = (id: number) => pedir(`/extra/invitaciones/${id}`, { metodo: 'DELETE' });

export const editarEtiqueta = (id: number, cambios: { nombre?: string; categoria?: string; color?: string | null }) =>
  pedir<Etiqueta>(`/extra/etiquetas/${id}`, { metodo: 'PATCH', cuerpo: cambios });
export const borrarEtiqueta = (id: number) => pedir(`/extra/etiquetas/${id}`, { metodo: 'DELETE' });

export interface Rol {
  usuario_id: number;
  usuario: string;
  nivel: 'colaborador';
}
export const roles = () => pedir<Rol[]>('/extra/roles');
export const ponerRol = (usuarioId: number, usuario: string, nivel: 'colaborador' | null, permiso?: 'jugar' | 'subir' | 'colaborador' | 'admin') =>
  pedir(`/extra/roles/${usuarioId}`, { metodo: 'PUT', cuerpo: { usuario, nivel, permiso } });

export interface PaginaActividad {
  entradas: Actividad[];
  hay_mas: boolean;
  tipos: string[];
  usuarios: string[];
}
export const actividad = (p: { tipo?: string; usuario?: string; antes_de?: number; limite?: number }) =>
  pedir<PaginaActividad>('/extra/actividad' + consulta(p));

// ---- Sugerencias de juegos ----

export type EstadoSugerencia = 'abierta' | 'aceptada' | 'rechazada' | 'subida';
export interface Sugerencia {
  id: number;
  titulo: string;
  consola: string | null;
  comentario: string | null;
  usuario_id: number;
  usuario: string;
  estado: EstadoSugerencia;
  respuesta: string | null;
  respondida_por: string | null;
  rom_id: number | null;
  creada_en: string;
  votos: number;
  votada: boolean;
  comentarios: number;
}
export interface ComentarioSugerencia {
  id: number;
  usuario: string;
  texto: string;
  creada_en: string;
}
export const sugerencias = (estado?: EstadoSugerencia) =>
  pedir<{ sugerencias: Sugerencia[]; cuentas: Record<EstadoSugerencia, number> }>('/extra/sugerencias' + consulta({ estado }));
export const sugerir = (titulo: string, consola: string | null, comentario: string | null) =>
  pedir<Sugerencia>('/extra/sugerencias', { metodo: 'POST', cuerpo: { titulo, consola, comentario } });
export const votarSugerencia = (id: number, si: boolean) => pedir<Sugerencia>(`/extra/sugerencias/${id}/voto`, { metodo: si ? 'PUT' : 'DELETE' });
export const comentariosSugerencia = (id: number) => pedir<ComentarioSugerencia[]>(`/extra/sugerencias/${id}/comentarios`);
export const comentarSugerencia = (id: number, texto: string) =>
  pedir<ComentarioSugerencia>(`/extra/sugerencias/${id}/comentarios`, { metodo: 'POST', cuerpo: { texto } });
export const borrarComentarioSugerencia = (id: number) => pedir(`/extra/sugerencias/comentarios/${id}`, { metodo: 'DELETE' });
export const responderSugerencia = (id: number, estado: EstadoSugerencia, respuesta: string | null, rom_id?: number) =>
  pedir<Sugerencia>(`/extra/sugerencias/${id}`, { metodo: 'PATCH', cuerpo: { estado, respuesta, rom_id } });
export const borrarSugerencia = (id: number) => pedir(`/extra/sugerencias/${id}`, { metodo: 'DELETE' });

// ---- Partidas subidas a mano para un juego ----

export interface PartidaJuego {
  id: number;
  rom_id: number;
  usuario_id: number;
  usuario: string;
  nombre: string;
  tamano: number;
  nota: string | null;
  compartida: boolean;
  creada_en: string;
}
export const partidasJuego = (romId: number) => pedir<PartidaJuego[]>(`/extra/partidas-juego/${romId}`);
export const subirPartidaJuego = (romId: number, archivo: File, nota: string | null, compartida: boolean) =>
  pedir<PartidaJuego>(`/extra/partidas-juego/${romId}` + consulta({ nombre: archivo.name, nota, compartida: compartida ? 1 : undefined }), {
    metodo: 'POST',
    cuerpo: archivo,
    cabeceras: { 'content-type': 'application/octet-stream' },
  });
export const cambiarPartidaJuego = (id: number, c: { nota?: string | null; compartida?: boolean }) =>
  pedir<PartidaJuego>(`/extra/partidas-juego/archivo/${id}`, { metodo: 'PATCH', cuerpo: c });
export const borrarPartidaJuego = (id: number) => pedir(`/extra/partidas-juego/archivo/${id}`, { metodo: 'DELETE' });
export const rutaPartidaJuego = (id: number) => `/extra/partidas-juego/archivo/${id}`;

export const NOMBRES_CATEGORIA: Record<string, string> = {
  'como-se-juega': 'Cómo se juega',
  'estado-emulador': 'Estado en el emulador',
  grupo: 'Del grupo',
};

// ---------------------------------------------------------------- Tablón

export interface MensajeTablon {
  id: number;
  usuario_id: number;
  usuario: string;
  texto: string;
  fijado: boolean;
  fijado_por: string | null;
  creado_en: string;
  editado_en: string | null;
}

export interface Tablon {
  mensajes: MensajeTablon[];
  hay_mas: boolean;
  fijados: MensajeTablon[];
  ultimo: number;
}

export const tablon = (limite = 50) => pedir<Tablon>(`/extra/tablon?limite=${limite}`);
export const tablonUltimo = () => pedir<{ ultimo: number }>('/extra/tablon/ultimo');
export const escribirTablon = (texto: string) => pedir<MensajeTablon>('/extra/tablon', { metodo: 'POST', cuerpo: { texto } });
export const editarTablon = (id: number, texto: string) => pedir<MensajeTablon>(`/extra/tablon/${id}`, { metodo: 'PATCH', cuerpo: { texto } });
export const fijarTablon = (id: number, si: boolean) => pedir<MensajeTablon>(`/extra/tablon/${id}/fijado`, { metodo: si ? 'PUT' : 'DELETE' });
export const borrarTablon = (id: number) => pedir(`/extra/tablon/${id}`, { metodo: 'DELETE' });

// ---------------------------------------------------------------- Guías de emuladores

export type TipoConsejo = 'configuracion' | 'controles' | 'bios' | 'rendimiento' | 'problemas' | 'otros';

export interface ResumenGuia {
  emulador: string;
  tiene_guia: boolean;
  del_grupo: boolean;
  editado_por: string | null;
  editado_en: string | null;
  consejos: number;
}

export interface Consejo {
  id: number;
  emulador: string;
  tipo: TipoConsejo;
  texto: string;
  usuario_id: number;
  usuario: string;
  creado_en: string;
  utiles: number;
  util: boolean;
}

export interface GuiaEmulador {
  emulador: string;
  texto: string;
  base: string | null;
  del_grupo: boolean;
  editado_por: string | null;
  editado_en: string | null;
  ediciones: number;
  tipos: TipoConsejo[];
  consejos: Consejo[];
}

const emu = (id: string) => encodeURIComponent(id);
export const guias = () => pedir<ResumenGuia[]>('/extra/guias');
export const guia = (id: string) => pedir<GuiaEmulador>(`/extra/guias/${emu(id)}`);
export const guardarGuia = (id: string, texto: string) => pedir(`/extra/guias/${emu(id)}`, { metodo: 'PUT', cuerpo: { texto } });
export const restablecerGuia = (id: string) => pedir(`/extra/guias/${emu(id)}`, { metodo: 'DELETE' });
export const darConsejo = (id: string, tipo: TipoConsejo, texto: string) => pedir<{ id: number }>(`/extra/guias/${emu(id)}/consejos`, { metodo: 'POST', cuerpo: { tipo, texto } });
export const consejoUtil = (id: number, si: boolean) => pedir(`/extra/guias/consejos/${id}/util`, { metodo: si ? 'PUT' : 'DELETE' });
export const borrarConsejo = (id: number) => pedir(`/extra/guias/consejos/${id}`, { metodo: 'DELETE' });
