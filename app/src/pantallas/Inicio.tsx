// Inicio en tres bloques: lo que tienes en este PC, las consolas y los juegos
// del servidor (lo último primero). Cada bloque enseña los primeros y lleva a
// «Ver todos», que abre la lista completa. Se maneja con ratón o teclado.
import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import * as romm from '../api/romm.ts';
import { nombrePlataforma, tituloRom, type Plataforma, type Rom } from '../api/romm.ts';
import * as servicio from '../api/servicio.ts';
import { useFondo } from '../componentes/Fondo.tsx';
import { Cargando, Fallo, Icono, Imagen, Portada, estiloConsola } from '../componentes/piezas.tsx';
import { emuladorPreferido, useApp, useConsolas, useEmuladores, useLocales, usePlataformas } from '../estado/contexto.tsx';
import { colorDe } from '../util/formato.ts';
import { useAjustes } from '../estado/ajustes.ts';
import { describirActividad } from './Novedades.tsx';

/** Cuántos se enseñan en cada fila antes de «Ver todos». */
const EN_FILA = 10;

type Fondo = { tipo: 'juego'; rom: Rom } | { tipo: 'consola'; p: Plataforma } | null;

const portadaDe = (r: Rom) => r.path_cover_large || r.path_cover_small || null;

export function Inicio() {
  const { ir } = useApp();
  const plataformas = usePlataformas();
  const consolas = useConsolas();
  const locales = useLocales();
  const novedades = useQuery({ queryKey: ['novedades'], queryFn: servicio.novedades, staleTime: 30_000 });
  const [texto, setTexto] = useState('');
  const [fondo, setFondo] = useState<Fondo>(null);
  const { nuevoEnElBaul } = useAjustes();

  const todas = plataformas.data ?? [];
  const conJuegos = todas.filter((p) => p.rom_count > 0);
  const total = conJuegos.reduce((s, p) => s + p.rom_count, 0);

  // Lo que hay en este PC, lo último primero.
  const enEstePC = [...(locales.data?.juegos ?? [])].sort((a, b) => b.descargado_en - a.descargado_en);
  const idsLocales = enEstePC.slice(0, EN_FILA).map((j) => j.rom_id);
  const juegosLocales = useQuery({
    queryKey: ['roms-ids', idsLocales.join(',')],
    queryFn: () => romm.roms({ ids: idsLocales }),
    enabled: idsLocales.length > 0,
  });
  const locs = idsLocales.map((id) => juegosLocales.data?.items.find((r) => r.id === id)).filter((r): r is Rom => !!r);
  const recientes = useQuery({ queryKey: ['roms-recientes'], queryFn: () => romm.roms({ orden: 'created_at', dir: 'desc', limite: EN_FILA }), staleTime: 30_000 });
  const todosLocales = new Set(enEstePC.map((j) => j.rom_id));

  // Fondo: lo que tenga el ratón o el foco; si no, lo primero que hay.
  const actual: Fondo = fondo ?? (locs[0] ? { tipo: 'juego', rom: locs[0] } : todas[0] ? { tipo: 'consola', p: todas[0] } : null);
  useFondo(
    actual?.tipo === 'juego'
      ? { imagen: portadaDe(actual.rom), color: colorDe(actual.rom.fs_name) }
      : actual?.tipo === 'consola'
        ? { imagen: consolas.data?.[actual.p.fs_slug]?.imagen ?? null, color: estiloConsola(actual.p.fs_slug, actual.p.name).color }
        : {},
  );

  const estadoEmulador = useEstadoEmulador();

  const ultima = novedades.data?.actividad.slice(0, 2) ?? [];
  const nombres = new Map(recientes.data?.items.map((r) => [r.id, tituloRom(r)]) ?? []);
  const primero = locs.length ? 'pc' : todas.length ? 'consolas' : 'servidor';

  const juego = (r: Rom, i: number, bloque: string, local: boolean, subtitulo: string) => (
    <button
      key={r.id}
      role="listitem"
      className="juego"
      data-teclado-inicio={bloque === primero && i === 0 ? '' : undefined}
      onFocus={() => setFondo({ tipo: 'juego', rom: r })}
      onMouseEnter={() => setFondo({ tipo: 'juego', rom: r })}
      onClick={() => ir({ p: 'ficha', rom: r.id })}
    >
      <Portada rom={r} local={local} />
      <span className="titulo" title={tituloRom(r)}>
        {tituloRom(r)}
      </span>
      <span className="pequeno tenue">{subtitulo}</span>
    </button>
  );

  return (
    <div className="inicio-consola">
      <div className="fila entre final">
        <div className="col" style={{ gap: 2 }}>
          <h1>¿A qué jugamos hoy?</h1>
          <span className="tenue">
            {plataformas.data ? `${total} juegos en ${conJuegos.length} consolas${enEstePC.length ? ` · ${enEstePC.length} en este PC` : ''}` : ' '}
          </span>
        </div>
        <form
          className="buscador"
          style={{ width: 320 }}
          onSubmit={(e) => {
            e.preventDefault();
            if (texto.trim()) ir({ p: 'buscar', texto: texto.trim() });
          }}
        >
          <Icono n="buscar" />
          <input type="search" placeholder="Buscar en todas las consolas" aria-label="Buscar juegos" value={texto} onChange={(e) => setTexto(e.target.value)} />
        </form>
      </div>

      {plataformas.isLoading && <Cargando />}
      {plataformas.error && <Fallo error={plataformas.error} reintentar={() => plataformas.refetch()} />}

      <Bloque titulo="En este PC" cuenta={enEstePC.length ? `${enEstePC.length} ${enEstePC.length === 1 ? 'juego' : 'juegos'}` : undefined} verTodos={enEstePC.length ? () => ir({ p: 'todo', que: 'pc' }) : undefined}>
        {enEstePC.length === 0 ? (
          <span className="tenue pequeno">Aún no has descargado ningún juego en este PC. Abre uno y pulsa «Descargar».</span>
        ) : (
          <div className="fila-juegos" role="list">
            {locs.map((r, i) => juego(r, i, 'pc', true, r.platform_display_name ?? ''))}
          </div>
        )}
      </Bloque>

      {todas.length > 0 && (
        <Bloque titulo="Consolas" cuenta={`${todas.length} ${todas.length === 1 ? 'consola' : 'consolas'}`} verTodos={() => ir({ p: 'todo', que: 'consolas' })}>
          <div className="fila-consolas" role="list">
            {todas.slice(0, EN_FILA).map((p, i) => (
              <TarjetaConsola
                key={p.id}
                p={p}
                imagen={consolas.data?.[p.fs_slug]?.imagen}
                estado={estadoEmulador(p.fs_slug)}
                primero={primero === 'consolas' && i === 0}
                alEnfocar={() => setFondo({ tipo: 'consola', p })}
                alAbrir={() => ir({ p: 'catalogo', plataforma: p.id })}
              />
            ))}
          </div>
        </Bloque>
      )}

      {nuevoEnElBaul && (
        <Bloque titulo="Juegos del servidor" cuenta={recientes.data ? `${recientes.data.total} juegos · lo último primero` : undefined} verTodos={() => ir({ p: 'todo', que: 'juegos' })}>
          {recientes.isLoading && <Cargando />}
          {recientes.data && recientes.data.items.length === 0 && <span className="tenue pequeno">Todavía no hay juegos en la biblioteca. Sube el primero desde «Subir juego».</span>}
          <div className="fila-juegos" role="list">
            {recientes.data?.items.map((r, i) => juego(r, i, 'servidor', todosLocales.has(r.id), r.platform_display_name ?? ''))}
          </div>
        </Bloque>
      )}

      {ultima.length > 0 && (
        <button className="franja" onClick={() => ir({ p: 'tablon' })}>
          <span className="punto" style={{ background: 'var(--acento)' }} />
          <span>
            <b style={{ color: '#fff' }}>Novedades:</b> {ultima.map((a) => describirActividad(a, nombres)).join(' · ')}
          </span>
          <span style={{ marginLeft: 'auto', color: 'var(--acento-claro)' }}>Ir al tablón</span>
        </button>
      )}
    </div>
  );
}

function Bloque({ titulo, cuenta, verTodos, children }: { titulo: string; cuenta?: string; verTodos?: () => void; children: ReactNode }) {
  return (
    <section className="col bloque-inicio" aria-label={titulo}>
      <div className="cabeza-bloque">
        <h2>{titulo}</h2>
        {cuenta && <span className="tenue pequeno">{cuenta}</span>}
        {verTodos && (
          <button className="boton texto ver-todos" onClick={verTodos}>
            Ver todos ›
          </button>
        )}
      </div>
      {children}
    </section>
  );
}

/** Texto corto del emulador de una consola: «DeSmuME instalado», «sin emulador»… */
export function useEstadoEmulador() {
  const consolas = useConsolas();
  const emuladores = useEmuladores();
  const locales = useLocales();
  return (slug: string): string => {
    if (slug === 'win') return 'no necesita emulador';
    const id = emuladorPreferido(slug, consolas.data?.[slug]?.emuladores ?? []);
    if (!id) return 'sin emulador';
    const nombre = emuladores.data?.find((e) => e.id === id)?.nombre ?? id;
    const instalado = locales.data?.emuladores.some((e) => e.id === id && e.ejecutable);
    return instalado ? `${nombre} instalado` : `${nombre} sin instalar`;
  };
}

export function TarjetaConsola({
  p,
  imagen,
  estado,
  primero,
  alEnfocar,
  alAbrir,
}: {
  p: Plataforma;
  imagen?: string | null;
  estado: string;
  primero?: boolean;
  alEnfocar?: () => void;
  alAbrir: () => void;
}) {
  const e = estiloConsola(p.fs_slug, p.name);
  return (
    <button
      role="listitem"
      data-teclado-inicio={primero ? '' : undefined}
      className="tarjeta-consola-inicio"
      onFocus={alEnfocar}
      onMouseEnter={alEnfocar}
      onClick={alAbrir}
      aria-label={`${nombrePlataforma(p)}, ${p.rom_count} juegos, ${estado}`}
    >
      <span className="tarjeta-grande consola-t" style={{ background: `linear-gradient(160deg, ${e.color}, color-mix(in srgb, ${e.color} 55%, #0f1115))` }}>
        {imagen && <Imagen ruta={imagen} alt="" className="fondo-tarjeta" />}
        <span className="corto">{e.corto}</span>
        <span className="cuenta">{p.rom_count}</span>
      </span>
      <span className="titulo">{nombrePlataforma(p)}</span>
      <span className="pequeno tenue">{estado}</span>
    </button>
  );
}
