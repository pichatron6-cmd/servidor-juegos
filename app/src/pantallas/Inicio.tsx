import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import * as romm from '../api/romm.ts';
import { nombrePlataforma } from '../api/romm.ts';
import * as servicio from '../api/servicio.ts';
import { Cargando, CajaConsola, Fallo, Icono } from '../componentes/piezas.tsx';
import { useApp, useConsolas, useEmuladores, useLocales, usePlataformas } from '../estado/contexto.tsx';
import { describirActividad } from './Novedades.tsx';

export function Inicio() {
  const { ir } = useApp();
  const plataformas = usePlataformas();
  const consolas = useConsolas();
  const emuladores = useEmuladores();
  const locales = useLocales();
  const novedades = useQuery({ queryKey: ['novedades'], queryFn: servicio.novedades, staleTime: 30_000 });
  const [texto, setTexto] = useState('');

  const conJuegos = plataformas.data?.filter((p) => p.rom_count > 0) ?? [];
  const total = conJuegos.reduce((s, p) => s + p.rom_count, 0);

  // Juegos nuevos por consola en la última semana, según la actividad del grupo.
  const semana = Date.now() - 7 * 86400_000;
  const nuevos: Record<string, number> = {};
  for (const a of novedades.data?.actividad ?? []) {
    const consola = a.detalle?.consola;
    if (a.tipo === 'subida' && typeof consola === 'string' && Date.parse(a.creada_en.replace(' ', 'T') + 'Z') > semana) nuevos[consola] = (nuevos[consola] ?? 0) + 1;
  }

  function estadoEmulador(slug: string): { texto: string; clase: string } {
    if (slug === 'win') return { texto: 'No necesita emulador', clase: 'tenue' };
    const id = consolas.data?.[slug]?.emulador;
    if (!id) return { texto: 'Sin emulador en el catálogo', clase: 'tenue' };
    const nombre = emuladores.data?.find((e) => e.id === id)?.nombre ?? id;
    const instalado = locales.data?.emuladores.some((e) => e.id === id && e.ejecutable);
    return instalado ? { texto: `${nombre} instalado`, clase: 'bien' } : { texto: `${nombre} sin instalar`, clase: 'aviso' };
  }

  const ultima = novedades.data?.actividad.slice(0, 2) ?? [];
  const idsUltima = ultima.map((a) => a.rom_id).filter((x): x is number => !!x);
  const juegosUltima = useQuery({ queryKey: ['roms-ids', idsUltima.join(',')], queryFn: () => romm.roms({ ids: idsUltima }), enabled: idsUltima.length > 0 });
  const nombres = new Map(juegosUltima.data?.items.map((r) => [r.id, romm.tituloRom(r)]) ?? []);

  return (
    <>
      <div className="fila entre final">
        <div className="col" style={{ gap: 4 }}>
          <h1>¿A qué jugamos hoy?</h1>
          <span className="tenue">{plataformas.data ? `Elige una consola para ver sus juegos · ${total} juegos en ${conJuegos.length} consolas` : 'Elige una consola para ver sus juegos'}</span>
        </div>
        <form
          className="buscador"
          style={{ width: 340 }}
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
      {plataformas.data && conJuegos.length === 0 && (
        <div className="vacio">Todavía no hay juegos en la biblioteca. Sube el primero desde «Subir juego».</div>
      )}

      <div className="rejilla-consolas">
        {conJuegos.map((p) => {
          const emu = estadoEmulador(p.slug);
          const n = nuevos[p.slug] ?? 0;
          return (
            <button key={p.id} className="consola" onClick={() => ir({ p: 'catalogo', plataforma: p.id })}>
              <CajaConsola slug={p.slug} nombre={nombrePlataforma(p)} />
              <div className="col">
                <span className="nombre">{nombrePlataforma(p)}</span>
                <span style={{ fontSize: 13, color: 'var(--texto-2)' }}>
                  {p.rom_count} {p.rom_count === 1 ? 'juego' : 'juegos'} · {n ? `${n} ${n === 1 ? 'nuevo' : 'nuevos'}` : 'sin novedades'}
                </span>
                <span className={`pequeno ${emu.clase}`}>{emu.texto}</span>
              </div>
            </button>
          );
        })}
      </div>

      {ultima.length > 0 && (
        <button className="franja" onClick={() => ir({ p: 'novedades' })}>
          <span className="punto" style={{ background: 'var(--acento)' }} />
          <span>
            <b style={{ color: '#fff' }}>Novedades:</b> {ultima.map((a) => describirActividad(a, nombres)).join(' · ')}
          </span>
          <span style={{ marginLeft: 'auto', color: 'var(--acento-claro)' }}>Ver novedades</span>
        </button>
      )}
    </>
  );
}
