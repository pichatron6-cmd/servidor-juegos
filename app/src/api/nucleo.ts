// Órdenes del núcleo (Rust): transferencias, emuladores y juegos en este equipo.
import { escuchar, llamar } from './plataforma.ts';

export interface Transferencia {
  id: string;
  tipo: 'descarga' | 'subida' | 'emulador';
  titulo: string;
  hechos: number;
  total: number;
  estado: 'en_curso' | 'pausada' | 'hecha' | 'error' | 'cancelada';
  mensaje: string | null;
  rom_id: number | null;
  resultado: Record<string, unknown> | null;
}

export interface JuegoLocal {
  rom_id: number;
  nombre: string;
  consola: string;
  ruta: string;
  tamano: number;
  descargado_en: number;
}

export interface EmuladorLocal {
  id: string;
  version: string | null;
  carpeta: string;
  ejecutable: string | null;
}

export interface Locales {
  juegos: JuegoLocal[];
  emuladores: EmuladorLocal[];
  carpeta_juegos: string | null;
}

export const transferencias = () => llamar<Transferencia[]>('transferencias');
export const alCambiarTransferencia = (f: (t: Transferencia) => void) => escuchar<Transferencia>('transferencia', f);
export const pausar = (id: string) => llamar('pausar_transferencia', { id });
export const reanudar = (id: string) => llamar('reanudar_transferencia', { id });
export const cancelar = (id: string) => llamar('cancelar_transferencia', { id });
export const quitar = (id: string) => llamar('quitar_transferencia', { id });

export const descargarJuego = (p: { rom_id: number; archivo: string; nombre: string; consola: string; varios: boolean; tamano: number }) =>
  llamar<string>('descargar_juego', { peticion: p });
export const subirJuego = (p: { ruta: string; platform_id: number; consola: string; carpeta_consola: string }) => llamar<string>('subir_juego', { peticion: p });

export const instalarEmulador = (p: { id: string; nombre: string; version: string | null; url: string; archivo: string; tamano: number }) =>
  llamar<string>('instalar_emulador', { peticion: p });
export const fijarEjecutable = (id: string, ruta: string) => llamar('fijar_ejecutable_emulador', { id, ruta });
export const quitarEmulador = (id: string) => llamar('quitar_emulador', { id });

export const locales = () => llamar<Locales>('locales');
export const fijarCarpetaJuegos = (ruta: string) => llamar('fijar_carpeta_juegos', { ruta });
export const borrarJuegoLocal = (romId: number) => llamar('borrar_juego_local', { romId });
export const jugar = (romId: number, emulador: string | null, argumentos?: string | null) => llamar('jugar', { romId, emulador, argumentos: argumentos ?? null });

export interface InfoArchivo {
  ruta: string;
  nombre: string;
  tamano: number;
  carpeta: boolean;
  /** Consolas probables de una carpeta por lo que tiene dentro. */
  consolas: string[];
}
export const infoArchivo = (ruta: string) => llamar<InfoArchivo>('info_archivo', { ruta });

// Actualización de la app desde el servidor (ver src-tauri/src/actualizacion.rs)
export interface Novedad {
  version: string;
  actual: string;
  notas: string | null;
}
export const buscarActualizacion = () => llamar<Novedad | null>('buscar_actualizacion');
export const instalarActualizacion = () => llamar('instalar_actualizacion');
export const alAvanceActualizacion = (f: (a: { hechos: number; total: number | null }) => void) =>
  escuchar<{ hechos: number; total: number | null }>('actualizacion', f);

// Partidas guardadas en el servidor (ver src-tauri/src/partidas.rs)
export interface VersionPartidas {
  version: number;
  tamano: number;
  equipo: string | null;
  creada_en: string;
}
export interface EstadoPartidas {
  emulador: string;
  soportado: boolean;
  carpeta: string | null;
  carpeta_propia: boolean;
  hay_partidas: boolean;
  cambiadas: boolean;
  version_local: number;
  sincronizadas_en: number;
  conflicto: boolean;
  servidor: VersionPartidas | null;
}
export interface AntesDeJugar {
  estado: 'al_dia' | 'bajadas' | 'conflicto' | 'sin_soporte' | 'sin_conexion';
  mensaje?: string;
  servidor?: VersionPartidas;
}
export interface AvisoPartidas {
  emulador: string;
  estado: 'subidas' | 'sin_cambios' | 'sin_partidas' | 'conflicto' | 'error';
  mensaje?: string;
}
export const partidasEstado = () => llamar<EstadoPartidas[]>('partidas_estado');
export const partidasAntesDeJugar = (emulador: string) => llamar<AntesDeJugar>('partidas_antes_de_jugar', { emulador });
export const partidasSubir = (emulador: string, forzar: boolean) => llamar<{ estado: string }>('partidas_subir', { emulador, forzar });
export const partidasBajar = (emulador: string) => llamar('partidas_bajar', { emulador });
export const partidasFijarCarpeta = (emulador: string, carpeta: string | null) => llamar('partidas_fijar_carpeta', { emulador, carpeta });
export const partidasAbrirCopias = (emulador: string) => llamar('partidas_abrir_copias', { emulador });
export const alAvisoPartidas = (f: (a: AvisoPartidas) => void) => escuchar<AvisoPartidas>('partidas', f);
export const partidaJuegoBajar = (id: number, destino: string) => llamar('partida_juego_bajar', { id, destino });
