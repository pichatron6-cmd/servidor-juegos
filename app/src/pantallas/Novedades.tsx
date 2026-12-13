import { useQuery } from '@tanstack/react-query';
import * as romm from '../api/romm.ts';
import * as servicio from '../api/servicio.ts';
import type { Actividad } from '../api/servicio.ts';
import { Avatar, Cargando, Fallo, Portada } from '../componentes/piezas.tsx';
import { useApp } from '../estado/contexto.tsx';
import { bytes, haceCuanto } from '../util/formato.ts';

const PERMISOS: Record<string, string> = { jugar: 'Solo jugar', subir: 'Puede subir juegos', colaborador: 'Colaborador', admin: 'Administrador' };
const nombreConsola = (a: Actividad) => String(a.detalle?.consola ?? '?');

export function describirActividad(a: Actividad, nombres?: Map<number, string>): string {
  const juego = (a.rom_id && nombres?.get(a.rom_id)) || (typeof a.detalle?.nombre === 'string' ? a.detalle.nombre : null) || 'un juego';
  switch (a.tipo) {
    case 'subida':
      return `${a.usuario} subió ${juego}`;
    case 'nota':
      return `${a.usuario} añadió una nota a ${juego}`;
    case 'etiquetas':
      return `${a.usuario} etiquetó ${juego}`;
    case 'destacado':
      return `${a.usuario} destacó ${juego}`;
    case 'etiqueta-creada':
      return `${a.usuario} creó la etiqueta «${a.detalle?.nombre ?? '?'}»`;
    case 'etiqueta-editada':
      return `${a.usuario} cambió la etiqueta «${a.detalle?.nombre ?? '?'}»`;
    case 'etiqueta-borrada':
      return `${a.usuario} borró una etiqueta`;
    case 'consola-editada':
      return `${a.usuario} cambió la consola ${nombreConsola(a)}`;
    case 'consola-restablecida':
      return `${a.usuario} dejó la consola ${nombreConsola(a)} como venía`;
    case 'consola-borrada':
      return `${a.usuario} quitó la consola ${nombreConsola(a)}`;
    case 'sugerencia':
      return `${a.usuario} pidió ${a.detalle?.nombre ?? 'un juego'}`;
    case 'sugerencia-estado': {
      const pedido = a.detalle?.nombre ?? 'un juego';
      if (a.detalle?.estado === 'aceptada') return `${a.usuario} aceptó la petición de ${pedido}`;
      if (a.detalle?.estado === 'rechazada') return `${a.usuario} rechazó la petición de ${pedido}`;
      if (a.detalle?.estado === 'subida') return `${a.usuario} marcó ${pedido} como ya subido`;
      return `${a.usuario} volvió a abrir la petición de ${pedido}`;
    }
    case 'emulador-anadido':
      return `${a.usuario} añadió el emulador ${a.detalle?.nombre ?? '?'}`;
    case 'emulador-editado':
      return `${a.usuario} cambió el emulador ${a.detalle?.nombre ?? '?'}`;
    case 'emulador-quitado':
      return `${a.usuario} quitó el emulador ${a.detalle?.nombre ?? '?'}`;
    case 'guia-editada':
      return `${a.usuario} mejoró la guía de ${a.detalle?.nombre ?? a.detalle?.emulador ?? 'un emulador'}`;
    case 'consejo':
      return `${a.usuario} dejó un consejo para ${a.detalle?.nombre ?? a.detalle?.emulador ?? 'un emulador'}`;
    case 'partida-compartida':
      return `${a.usuario} compartió una partida guardada de ${juego}`;
    case 'invitacion':
      return `${a.usuario} creó un código de invitación para ${a.detalle?.para ?? 'alguien'}`;
    case 'rol':
      if (a.detalle?.permiso) {
        const permiso = String(a.detalle.permiso);
        return `${a.usuario} cambió el permiso de ${a.detalle.usuario} a «${PERMISOS[permiso] ?? permiso}»`;
      }
      return a.detalle?.nivel ? `${a.usuario} hizo ${a.detalle.nivel} a ${a.detalle?.usuario}` : `${a.usuario} quitó el rol a ${a.detalle?.usuario}`;
    default:
      return `${a.usuario}: ${a.tipo}`;
  }
}

/** Columna del tablón: las 10 últimas novedades del grupo, cada una lleva a su juego. */
export function UltimasNovedades() {
  const { ir } = useApp();
  const datos = useQuery({ queryKey: ['novedades'], queryFn: servicio.novedades, staleTime: 30_000 });
  const ultimas = datos.data?.actividad.slice(0, 10) ?? [];
  const ids = [...new Set([datos.data?.destacado?.rom_id, ...ultimas.map((a) => a.rom_id)].filter((x): x is number => !!x))];
  const juegos = useQuery({
    queryKey: ['roms-ids', ids.join(',')],
    queryFn: () => romm.roms({ ids }),
    enabled: ids.length > 0,
  });
  const nombres = new Map(juegos.data?.items.map((r) => [r.id, romm.tituloRom(r)]) ?? []);
  const destacado = juegos.data?.items.find((r) => r.id === datos.data?.destacado?.rom_id) ?? null;

  return (
    <aside className="tarjeta col novedades-tablon" aria-label="Últimas novedades">
      <h2>Últimas 10 novedades</h2>
      {destacado && (
        <button className="destacado-mini" onClick={() => ir({ p: 'ficha', rom: destacado.id })}>
          <Portada rom={destacado} />
          <span className="col" style={{ gap: 2, minWidth: 0 }}>
            <span className="pequeno" style={{ color: 'var(--acento-claro)', fontWeight: 600 }}>
              Destacado de la semana
            </span>
            <b>{romm.tituloRom(destacado)}</b>
            <span className="pequeno tenue">
              {destacado.platform_display_name} · {bytes(destacado.fs_size_bytes)}
            </span>
          </span>
        </button>
      )}
      {datos.isLoading && <Cargando />}
      {datos.error && <Fallo error={datos.error} reintentar={() => datos.refetch()} />}
      {datos.data && ultimas.length === 0 && <span className="tenue pequeno">Aún no hay novedades.</span>}
      <ol className="lista-novedades">
        {ultimas.map((a) => {
          const contenido = (
            <>
              <Avatar nombre={a.usuario} />
              <span className="col" style={{ gap: 2, minWidth: 0 }}>
                <span>{describirActividad(a, nombres)}</span>
                <span className="pequeno tenue">{haceCuanto(a.creada_en)}</span>
              </span>
              {a.rom_id && <span className="ir-novedad" aria-hidden>›</span>}
            </>
          );
          return (
            <li key={a.id}>
              {a.rom_id ? (
                <button className="novedad enlace" onClick={() => ir({ p: 'ficha', rom: a.rom_id! })} title="Ir al juego">
                  {contenido}
                </button>
              ) : (
                <div className="novedad">{contenido}</div>
              )}
            </li>
          );
        })}
      </ol>
    </aside>
  );
}
