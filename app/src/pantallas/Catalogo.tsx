import { openUrl } from '@tauri-apps/plugin-opener';
import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import * as romm from '../api/romm.ts';
import { nombrePlataforma, type Rom } from '../api/romm.ts';
import * as servicio from '../api/servicio.ts';
import { enTauri } from '../api/plataforma.ts';
import { CajaConsola, Cargando, Fallo, Icono, Imagen, Portada, estiloConsola } from '../componentes/piezas.tsx';
import { useFondo } from '../componentes/Fondo.tsx';
import { colorDe } from '../util/formato.ts';
import { emuladorPreferido, fijarEmuladorPreferido, useApp, useConsolas, useEmuladorDe, useEmuladores, useEtiquetas, useLocales, usePlataformas } from '../estado/contexto.tsx';

type Orden = 'recientes' | 'nombre' | 'tamano';
const ORDEN: Record<Orden, { orden: 'created_at' | 'name' | 'fs_size_bytes'; dir: 'asc' | 'desc' }> = {
  recientes: { orden: 'created_at', dir: 'desc' },
  nombre: { orden: 'name', dir: 'asc' },
  tamano: { orden: 'fs_size_bytes', dir: 'desc' },
};
const PAGINA = 60;

export function Catalogo({
  plataforma,
  buscar: buscarInicial,
  titulo,
  enPC = false,
  sinVolver = false,
}: {
  plataforma?: number;
  buscar?: string;
  /** Título para la lista de todos los juegos (pantalla «Ver todos»). */
  titulo?: string;
  /** Empieza mostrando solo los juegos instalados en este PC. */
  enPC?: boolean;
  /** No pinta el botón de volver (lo pone la pantalla que lo contiene). */
  sinVolver?: boolean;
}) {
  const { ir, atras, puedeAtras, yo } = useApp();
  const plataformas = usePlataformas();
  const etiquetas = useEtiquetas();
  const locales = useLocales();
  const p = plataformas.data?.find((x) => x.id === plataforma);
  const emu = useEmuladorDe(p?.fs_slug);
  const consolas = useConsolas();
  const listaEmuladores = useEmuladores();
  const info = p ? consolas.data?.[p.fs_slug] : undefined;
  const [, refrescar] = useState(0);
  // Fondo: el juego que tiene el foco o, si no, el color de la consola.
  const [fondo, setFondo] = useState<Rom | null>(null);
  useFondo(
    fondo
      ? { imagen: fondo.path_cover_large || fondo.path_cover_small, color: colorDe(fondo.fs_name) }
      : { imagen: info?.imagen ?? null, color: p ? estiloConsola(p.fs_slug, p.name).color : undefined },
  );

  const [texto, setTexto] = useState(buscarInicial ?? '');
  const [busqueda, setBusqueda] = useState(buscarInicial ?? '');
  const [orden, setOrden] = useState<Orden>('recientes');
  const [marcadas, setMarcadas] = useState<number[]>([]);
  const [subidoPor, setSubidoPor] = useState('');
  const [soloLocales, setSoloLocales] = useState(enPC);

  // Espera un momento antes de buscar mientras se escribe.
  useEffect(() => {
    const t = setTimeout(() => setBusqueda(texto.trim()), 300);
    return () => clearTimeout(t);
  }, [texto]);

  const idsLocales = useMemo(() => new Set(locales.data?.juegos.map((j) => j.rom_id) ?? []), [locales.data]);
  const filtrando = marcadas.length > 0 || !!subidoPor || soloLocales;

  // Con filtros del grupo: el servicio da los ids y RomM los juegos.
  const filtrados = useQuery({
    queryKey: ['filtrados', plataforma, marcadas, subidoPor, soloLocales, [...idsLocales].join(',')],
    enabled: filtrando,
    placeholderData: keepPreviousData,
    queryFn: async () => {
      let ids: number[] | null = null;
      if (marcadas.length || subidoPor) ids = (await servicio.juegosFiltrados({ etiquetas: marcadas, subido_por: subidoPor || undefined })).roms;
      if (soloLocales) ids = ids ? ids.filter((i) => idsLocales.has(i)) : [...idsLocales];
      if (!ids?.length) return [] as Rom[];
      const r = await romm.roms({ ids: ids.slice(0, 500) });
      return r.items.filter((x) => (plataforma ? x.platform_id === plataforma : true));
    },
  });

  const paginas = useInfiniteQuery({
    queryKey: ['roms', plataforma, busqueda, orden],
    enabled: !filtrando,
    initialPageParam: 0,
    placeholderData: keepPreviousData,
    queryFn: ({ pageParam }) => romm.roms({ plataforma, buscar: busqueda || undefined, ...ORDEN[orden], limite: PAGINA, desde: pageParam }),
    getNextPageParam: (ultima, todas) => {
      const n = todas.reduce((s, x) => s + x.items.length, 0);
      return n < ultima.total ? n : undefined;
    },
  });

  let juegos: Rom[] = filtrando ? (filtrados.data ?? []) : (paginas.data?.pages.flatMap((x) => x.items) ?? []);
  if (filtrando && busqueda) {
    const b = busqueda.toLowerCase();
    juegos = juegos.filter((j) => (j.name ?? j.fs_name).toLowerCase().includes(b));
  }
  const total = filtrando ? juegos.length : (paginas.data?.pages[0]?.total ?? 0);
  const cargando = filtrando ? filtrados.isLoading : paginas.isLoading;
  const error = filtrando ? filtrados.error : paginas.error;

  // Quién subió los juegos visibles, para el filtro.
  const resumen = useQuery({
    queryKey: ['resumen', juegos.map((j) => j.id).join(',')],
    queryFn: () => servicio.resumen(juegos.slice(0, 200).map((j) => j.id)),
    enabled: juegos.length > 0,
    staleTime: 60_000,
  });
  const personas = useMemo(() => {
    const s = new Set<string>();
    for (const r of Object.values(resumen.data ?? {})) if (r.subido_por) s.add(r.subido_por);
    if (subidoPor) s.add(subidoPor);
    return [...s].sort();
  }, [resumen.data, subidoPor]);

  const nombreEmu = emu?.info?.nombre ?? emu?.id;
  const estadoEmu = !p
    ? null
    : p.slug === 'win'
      ? 'No necesita emulador'
      : !emu?.id
        ? 'Sin emulador en el catálogo'
        : emu.local?.ejecutable
          ? `${nombreEmu} instalado`
          : `${nombreEmu} sin instalar`;

  return (
    <>
      {puedeAtras && !sinVolver && (
        <button className="boton texto" style={{ alignSelf: 'flex-start' }} onClick={atras}>
          <Icono n="atras" t={16} /> {buscarInicial ? 'Volver' : 'Todas las consolas'}
        </button>
      )}
      <div className="fila entre final">
        {p ? (
          <div className="cabecera-consola">
            {info?.imagen ? (
              <div className="imagen-consola pequena" style={{ background: estiloConsola(p.fs_slug, p.name).color }}>
                <Imagen ruta={info.imagen} alt="" />
              </div>
            ) : (
              <CajaConsola slug={p.fs_slug} nombre={nombrePlataforma(p)} />
            )}
            <div className="col" style={{ gap: 4 }}>
              <h1>{nombrePlataforma(p)}</h1>
              <span className="tenue">
                {p.rom_count} juegos · {estadoEmu}
                {emu?.bios ? ` · necesita ${emu.info?.necesita ?? 'la BIOS de tu consola'}` : ''}
              </span>
            </div>
          </div>
        ) : (
          <div className="col" style={{ gap: 4 }}>
            <h1>{titulo && !buscarInicial ? titulo : 'Buscar en toda la biblioteca'}</h1>
            <span className="tenue">
              {total} {titulo && !buscarInicial ? (total === 1 ? 'juego' : 'juegos') : 'resultados'}
            </span>
          </div>
        )}
        <div className="fila">
          {p && emu?.id && !emu.local?.ejecutable && p.slug !== 'win' && (
            <button className="boton" onClick={() => ir({ p: 'emuladores' })}>
              Instalar {nombreEmu}
            </button>
          )}
          {p && servicio.puede(yo, 'colaborador') && (
            <button className="boton" onClick={() => ir({ p: 'consola-editar', slug: p.fs_slug })}>
              Editar consola
            </button>
          )}
          {p && yo.nivel !== 'lector' && (
            <button className="boton primario" onClick={() => ir({ p: 'subir', plataforma: p.id })}>
              <Icono n="subir" t={16} /> Subir juego de {nombrePlataforma(p)}
            </button>
          )}
        </div>
      </div>

      {p && info && (info.descripcion || info.guias.length > 0 || info.emuladores.length > 1) && (
        <div className="info-consola">
          {info.descripcion && <p className="descripcion-consola">{info.descripcion}</p>}
          {info.emuladores.length > 1 && (
            <label className="fila pequeno" style={{ gap: 8 }}>
              <span className="tenue">Jugar con</span>
              <select
                className="entrada"
                style={{ width: 220, height: 34 }}
                value={emuladorPreferido(p.fs_slug, info.emuladores) ?? ''}
                onChange={(e) => (fijarEmuladorPreferido(p.fs_slug, e.target.value), refrescar((n) => n + 1))}
              >
                {info.emuladores.map((id, i) => (
                  <option key={id} value={id}>
                    {listaEmuladores.data?.find((x) => x.id === id)?.nombre ?? id}
                    {i === 0 ? ' (recomendado)' : ''}
                  </option>
                ))}
              </select>
            </label>
          )}
          {info.guias.length > 0 && (
            <div className="guias">
              {info.guias.map((g, i) => (
                <details key={i} className="guia">
                  <summary>{g.titulo}</summary>
                  {g.texto && <p>{g.texto}</p>}
                  {g.enlace && (
                    <button className="boton texto" style={{ alignSelf: 'flex-start' }} onClick={() => (enTauri ? openUrl(g.enlace!) : window.open(g.enlace!, '_blank', 'noopener'))}>
                      Abrir enlace
                    </button>
                  )}
                </details>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="filtros">
        <label className="buscador" style={{ width: 300, height: 36 }}>
          <Icono n="buscar" t={16} />
          <input type="search" placeholder={p ? `Buscar en ${nombrePlataforma(p)}` : 'Buscar'} aria-label="Buscar" value={texto} onChange={(e) => setTexto(e.target.value)} />
        </label>
        <select aria-label="Subido por" value={subidoPor} onChange={(e) => setSubidoPor(e.target.value)}>
          <option value="">Subido por: todos</option>
          {personas.map((n) => (
            <option key={n} value={n}>
              Subido por {n}
            </option>
          ))}
        </select>
        <button className={`chip${soloLocales ? ' activa' : ''}`} onClick={() => setSoloLocales(!soloLocales)} aria-pressed={soloLocales}>
          Descargados en este PC
        </button>
        <select aria-label="Ordenar" value={orden} onChange={(e) => setOrden(e.target.value as Orden)} disabled={filtrando} style={{ marginLeft: 'auto' }}>
          <option value="recientes">Ordenar: más recientes</option>
          <option value="nombre">Ordenar: por nombre</option>
          <option value="tamano">Ordenar: más grandes</option>
        </select>
      </div>
      {!!etiquetas.data?.etiquetas.length && (
        <div className="chips" aria-label="Etiquetas del grupo">
          {etiquetas.data.etiquetas.map((t) => {
            const activa = marcadas.includes(t.id);
            return (
              <button key={t.id} className={`chip${activa ? ' activa' : ''}`} aria-pressed={activa} onClick={() => setMarcadas(activa ? marcadas.filter((x) => x !== t.id) : [...marcadas, t.id])}>
                {t.nombre}
              </button>
            );
          })}
        </div>
      )}

      {cargando && <Cargando />}
      {error && <Fallo error={error} />}
      {!cargando && !error && juegos.length === 0 && <div className="vacio">{filtrando || busqueda ? 'Ningún juego cumple esos filtros.' : 'Esta consola no tiene juegos todavía.'}</div>}

      <div className="rejilla-juegos">
        {juegos.map((j, i) => {
          const quien = resumen.data?.[j.id]?.subido_por;
          return (
            <button
              key={j.id}
              className="juego"
              data-teclado-inicio={i === 0 ? '' : undefined}
              onClick={() => ir({ p: 'ficha', rom: j.id })}
              onFocus={() => setFondo(j)}
              onMouseEnter={() => setFondo(j)}
            >
              <Portada rom={j} local={idsLocales.has(j.id)} />
              <span className="titulo" title={j.name ?? j.fs_name}>
                {j.name ?? j.fs_name}
              </span>
              <span className="pequeno tenue">{!p ? j.platform_display_name : quien ? `de ${quien}` : romm.anio(j) ?? ''}</span>
            </button>
          );
        })}
      </div>
      {!filtrando && paginas.hasNextPage && (
        <button className="boton" style={{ alignSelf: 'center' }} onClick={() => paginas.fetchNextPage()} disabled={paginas.isFetchingNextPage}>
          {paginas.isFetchingNextPage ? 'Cargando…' : `Ver más (${juegos.length} de ${total})`}
        </button>
      )}
    </>
  );
}
