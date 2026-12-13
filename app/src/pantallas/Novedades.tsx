import { useQuery } from '@tanstack/react-query';
import * as romm from '../api/romm.ts';
import * as servicio from '../api/servicio.ts';
import type { Actividad } from '../api/servicio.ts';
import { Avatar, Cargando, Fallo, Icono, Portada } from '../componentes/piezas.tsx';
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

export function Novedades() {
  const { ir, yo } = useApp();
  const datos = useQuery({ queryKey: ['novedades'], queryFn: servicio.novedades, staleTime: 30_000 });
  const recientes = useQuery({ queryKey: ['recientes'], queryFn: () => romm.roms({ orden: 'created_at', dir: 'desc', limite: 12 }) });
  const ids = [...new Set([datos.data?.destacado?.rom_id, ...(datos.data?.actividad.map((a) => a.rom_id) ?? [])].filter((x): x is number => !!x))];
  const juegos = useQuery({
    queryKey: ['roms-ids', ids.join(',')],
    queryFn: () => romm.roms({ ids }),
    enabled: ids.length > 0,
  });
  const nombres = new Map(juegos.data?.items.map((r) => [r.id, romm.tituloRom(r)]) ?? []);
  const destacado = juegos.data?.items.find((r) => r.id === datos.data?.destacado?.rom_id) ?? null;
  const subidoPor = new Map(datos.data?.subidas.map((s) => [s.rom_id, s.usuario]) ?? []);

  return (
    <>
      <div className="fila entre final">
        <div className="col" style={{ gap: 4 }}>
          <h1>Novedades</h1>
          <span className="tenue">Lo último que ha pasado en la biblioteca del grupo</span>
        </div>
        {yo.nivel !== 'lector' && (
          <button className="boton primario" onClick={() => ir({ p: 'subir' })}>
            <Icono n="subir" t={16} /> Subir juego
          </button>
        )}
      </div>
      {datos.error && <Fallo error={datos.error} reintentar={() => datos.refetch()} />}

      {destacado && (
        <div className="destacado">
          <Portada rom={destacado} grande />
          <div className="col" style={{ gap: 10, justifyContent: 'center' }}>
            <span className="pequeno" style={{ color: 'var(--acento-claro)', fontWeight: 600 }}>
              Destacado de la semana
            </span>
            <h2 style={{ fontSize: 28 }}>{romm.tituloRom(destacado)}</h2>
            <span className="tenue">
              {destacado.platform_display_name}
              {romm.anio(destacado) ? ` · ${romm.anio(destacado)}` : ''} · {bytes(destacado.fs_size_bytes)} · puesto por {datos.data?.destacado?.puesto_por}
            </span>
            {(datos.data?.destacado?.texto || destacado.summary) && (
              <p style={{ margin: 0, color: 'var(--texto-2)', maxWidth: 640 }}>{datos.data?.destacado?.texto || destacado.summary?.slice(0, 280)}</p>
            )}
            <div className="fila">
              <button className="boton primario" onClick={() => ir({ p: 'ficha', rom: destacado.id })}>
                Ver ficha
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="dos">
        <div className="col" style={{ gap: 14 }}>
          <div className="fila entre">
            <h2>Subidos recientemente</h2>
          </div>
          {recientes.isLoading && <Cargando />}
          <div className="rejilla-juegos">
            {recientes.data?.items.map((j) => (
              <button key={j.id} className="juego" onClick={() => ir({ p: 'ficha', rom: j.id })}>
                <Portada rom={j} />
                <span className="titulo">{romm.tituloRom(j)}</span>
                <span className="pequeno tenue">
                  {j.platform_display_name}
                  {subidoPor.get(j.id) ? ` · ${subidoPor.get(j.id)}` : ''}
                </span>
              </button>
            ))}
          </div>
        </div>
        <div className="tarjeta col" style={{ gap: 4 }}>
          <h2 style={{ marginBottom: 6 }}>Actividad del grupo</h2>
          {datos.isLoading && <Cargando />}
          {datos.data?.actividad.length === 0 && <span className="tenue pequeno">Aún no hay actividad.</span>}
          {datos.data?.actividad.slice(0, 20).map((a) => (
            <div key={a.id} className="actividad">
              <Avatar nombre={a.usuario} />
              <div className="col" style={{ gap: 2 }}>
                {a.rom_id ? (
                  <a
                    href="#"
                    style={{ color: 'var(--texto)' }}
                    onClick={(e) => {
                      e.preventDefault();
                      ir({ p: 'ficha', rom: a.rom_id! });
                    }}
                  >
                    {describirActividad(a, nombres)}
                  </a>
                ) : (
                  <span>{describirActividad(a, nombres)}</span>
                )}
                <span className="pequeno tenue">{haceCuanto(a.creada_en)}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
