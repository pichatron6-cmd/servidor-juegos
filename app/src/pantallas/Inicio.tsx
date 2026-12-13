// Inicio estilo consola: una fila de tarjetas grandes (lo que tienes en este
// PC y las consolas), la elegida más grande y con su imagen de fondo, y debajo
// los detalles y lo último que ha subido el grupo. Se maneja con ratón o teclado.
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import * as romm from '../api/romm.ts';
import { nombrePlataforma, tituloRom, type Plataforma, type Rom } from '../api/romm.ts';
import * as servicio from '../api/servicio.ts';
import { useFondo } from '../componentes/Fondo.tsx';
import { Cargando, Fallo, Icono, Imagen, estiloConsola } from '../componentes/piezas.tsx';
import { emuladorPreferido, useApp, useConsolas, useEmuladores, useLocales, usePlataformas } from '../estado/contexto.tsx';
import { colorDe } from '../util/formato.ts';
import { useAjustes } from '../estado/ajustes.ts';
import { describirActividad } from './Novedades.tsx';

type Elegido = { tipo: 'juego'; rom: Rom; local: boolean } | { tipo: 'consola'; p: Plataforma } | null;

const portadaDe = (r: Rom) => r.path_cover_large || r.path_cover_small || null;

export function Inicio() {
  const { ir } = useApp();
  const plataformas = usePlataformas();
  const consolas = useConsolas();
  const emuladores = useEmuladores();
  const locales = useLocales();
  const novedades = useQuery({ queryKey: ['novedades'], queryFn: servicio.novedades, staleTime: 30_000 });
  const [texto, setTexto] = useState('');
  const [elegido, setElegido] = useState<Elegido>(null);

  const todas = plataformas.data ?? [];
  const conJuegos = todas.filter((p) => p.rom_count > 0);
  const total = conJuegos.reduce((s, p) => s + p.rom_count, 0);

  // Lo que hay en este PC, lo último primero.
  const enEstePC = [...(locales.data?.juegos ?? [])].sort((a, b) => b.descargado_en - a.descargado_en).slice(0, 8);
  const idsLocales = enEstePC.map((j) => j.rom_id);
  const juegosLocales = useQuery({
    queryKey: ['roms-ids', idsLocales.join(',')],
    queryFn: () => romm.roms({ ids: idsLocales }),
    enabled: idsLocales.length > 0,
  });
  const locs = idsLocales.map((id) => juegosLocales.data?.items.find((r) => r.id === id)).filter((r): r is Rom => !!r);
  const { nuevoEnElBaul } = useAjustes();
  const recientes = useQuery({ queryKey: ['roms-recientes'], queryFn: () => romm.roms({ orden: 'created_at', dir: 'desc', limite: 14 }), staleTime: 30_000 });

  // Lo elegido por defecto: lo primero de la fila.
  const actual: Elegido = elegido ?? (locs[0] ? { tipo: 'juego', rom: locs[0], local: true } : todas[0] ? { tipo: 'consola', p: todas[0] } : null);

  useFondo(
    actual?.tipo === 'juego'
      ? { imagen: portadaDe(actual.rom), color: colorDe(actual.rom.fs_name) }
      : actual?.tipo === 'consola'
        ? { imagen: consolas.data?.[actual.p.fs_slug]?.imagen ?? null, color: estiloConsola(actual.p.fs_slug, actual.p.name).color }
        : {},
  );

  function estadoEmulador(slug: string): { texto: string; clase: string } {
    if (slug === 'win') return { texto: 'Juego de PC: no necesita emulador', clase: 'tenue' };
    const id = emuladorPreferido(slug, consolas.data?.[slug]?.emuladores ?? []);
    if (!id) return { texto: 'Sin emulador en el catálogo', clase: 'tenue' };
    const nombre = emuladores.data?.find((e) => e.id === id)?.nombre ?? id;
    const instalado = locales.data?.emuladores.some((e) => e.id === id && e.ejecutable);
    return instalado ? { texto: `${nombre} instalado`, clase: 'bien' } : { texto: `${nombre} sin instalar`, clase: 'aviso' };
  }

  const nombreConsola = (id: number) => {
    const p = plataformas.data?.find((x) => x.id === id);
    return p ? nombrePlataforma(p) : '';
  };

  const ultima = novedades.data?.actividad.slice(0, 2) ?? [];
  const nombres = new Map(recientes.data?.items.map((r) => [r.id, tituloRom(r)]) ?? []);
  const esElegido = (clave: string) => (actual?.tipo === 'juego' ? `j${actual.rom.id}` : actual?.tipo === 'consola' ? `c${actual.p.id}` : '') === clave;

  return (
    <div className="inicio-consola">
      <div className="fila entre final">
        <div className="col" style={{ gap: 2 }}>
          <h1>¿A qué jugamos hoy?</h1>
          <span className="tenue">{plataformas.data ? `${total} juegos en ${conJuegos.length} consolas${todas.length > conJuegos.length ? ` (y ${todas.length - conJuegos.length} sin juegos aún)` : ''}` : ' '}</span>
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
      {plataformas.data && conJuegos.length === 0 && <div className="vacio">Todavía no hay juegos en la biblioteca. Sube el primero desde «Subir juego».</div>}

      {/* Fila principal */}
      <div className="fila-tarjetas" role="list">
        {locs.map((r, i) => (
          <button
            key={`j${r.id}`}
            role="listitem"
            data-teclado-inicio={i === 0 ? '' : undefined}
            className={`tarjeta-grande juego-t${esElegido(`j${r.id}`) ? ' elegida' : ''}`}
            style={{ background: colorDe(r.fs_name) }}
            onFocus={() => setElegido({ tipo: 'juego', rom: r, local: true })}
            onMouseEnter={() => setElegido({ tipo: 'juego', rom: r, local: true })}
            onClick={() => ir({ p: 'ficha', rom: r.id })}
            aria-label={`${tituloRom(r)}, en este PC`}
          >
            <span className="sin-imagen">{tituloRom(r)}</span>
            <Imagen ruta={portadaDe(r)} alt="" />
            <span className="sello">En este PC</span>
          </button>
        ))}
        {locs.length > 0 && todas.length > 0 && <span className="separador-v" aria-hidden="true" />}
        {todas.map((p, i) => {
          const e = estiloConsola(p.fs_slug, p.name);
          const img = consolas.data?.[p.fs_slug]?.imagen;
          return (
            <button
              key={`c${p.id}`}
              role="listitem"
              data-teclado-inicio={locs.length === 0 && i === 0 ? '' : undefined}
              className={`tarjeta-grande consola-t${esElegido(`c${p.id}`) ? ' elegida' : ''}`}
              style={{ background: `linear-gradient(160deg, ${e.color}, color-mix(in srgb, ${e.color} 55%, #0f1115))` }}
              onFocus={() => setElegido({ tipo: 'consola', p })}
              onMouseEnter={() => setElegido({ tipo: 'consola', p })}
              onClick={() => ir({ p: 'catalogo', plataforma: p.id })}
              aria-label={`${nombrePlataforma(p)}, ${p.rom_count} juegos`}
            >
              {img && <Imagen ruta={img} alt="" className="fondo-tarjeta" />}
              <span className="corto">{e.corto}</span>
              <span className="cuenta">{p.rom_count}</span>
            </button>
          );
        })}
      </div>

      {/* Detalles de lo elegido */}
      {actual && (
        <div className="detalle-elegido">
          {actual.tipo === 'juego' ? (
            <>
              <h2>{tituloRom(actual.rom)}</h2>
              <span className="tenue">
                {nombreConsola(actual.rom.platform_id)}
                {actual.local ? ' · descargado en este PC' : ''}
              </span>
              <div className="fila">
                <button className="boton primario grande" onClick={() => ir({ p: 'ficha', rom: actual.rom.id })}>
                  <Icono n="jugar" /> Abrir
                </button>
              </div>
            </>
          ) : (
            <>
              <h2>{nombrePlataforma(actual.p)}</h2>
              <span className="tenue">
                {actual.p.rom_count} {actual.p.rom_count === 1 ? 'juego' : 'juegos'} · <span className={estadoEmulador(actual.p.fs_slug).clase}>{estadoEmulador(actual.p.fs_slug).texto}</span>
              </span>
              <div className="fila">
                <button className="boton primario grande" onClick={() => ir({ p: 'catalogo', plataforma: actual.p.id })}>
                  Ver sus juegos
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* Lo último del grupo */}
      {nuevoEnElBaul && !!recientes.data?.items.length && (
        <div className="col" style={{ gap: 10 }}>
          <h3>Nuevo en el baúl</h3>
          <div className="fila-pequena" role="list">
            {recientes.data.items.map((r) => (
              <button
                key={r.id}
                role="listitem"
                className={`tarjeta-pequena${esElegido(`j${r.id}`) ? ' elegida' : ''}`}
                style={{ background: colorDe(r.fs_name) }}
                onFocus={() => setElegido({ tipo: 'juego', rom: r, local: idsLocales.includes(r.id) })}
                onMouseEnter={() => setElegido({ tipo: 'juego', rom: r, local: idsLocales.includes(r.id) })}
                onClick={() => ir({ p: 'ficha', rom: r.id })}
                aria-label={tituloRom(r)}
              >
                <span className="sin-imagen">{tituloRom(r)}</span>
                <Imagen ruta={r.path_cover_small || r.path_cover_large} alt="" />
              </button>
            ))}
          </div>
        </div>
      )}

      {ultima.length > 0 && (
        <button className="franja" onClick={() => ir({ p: 'novedades' })}>
          <span className="punto" style={{ background: 'var(--acento)' }} />
          <span>
            <b style={{ color: '#fff' }}>Novedades:</b> {ultima.map((a) => describirActividad(a, nombres)).join(' · ')}
          </span>
          <span style={{ marginLeft: 'auto', color: 'var(--acento-claro)' }}>Ver novedades</span>
        </button>
      )}
    </div>
  );
}
