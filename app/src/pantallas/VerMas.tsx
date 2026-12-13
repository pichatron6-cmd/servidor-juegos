// «Ver todos» desde Inicio: la lista completa de una de sus tres filas
// (lo que hay en este PC, todas las consolas o todos los juegos del servidor).
import { Cargando, Fallo, Icono } from '../componentes/piezas.tsx';
import { useApp, useConsolas, usePlataformas } from '../estado/contexto.tsx';
import { Catalogo } from './Catalogo.tsx';
import { TarjetaConsola, useEstadoEmulador } from './Inicio.tsx';

export type QueVer = 'pc' | 'consolas' | 'juegos';

const PESTANAS: Array<[QueVer, string]> = [
  ['pc', 'En este PC'],
  ['consolas', 'Consolas'],
  ['juegos', 'Todos los juegos'],
];

export function VerMas({ que }: { que: QueVer }) {
  const { ir, atras, puedeAtras } = useApp();
  return (
    <>
      <div className="fila" style={{ gap: 12, flexWrap: 'wrap' }}>
        {puedeAtras && (
          <button className="boton texto" onClick={atras}>
            <Icono n="atras" t={16} /> Inicio
          </button>
        )}
        <div className="pestanas" role="tablist" aria-label="Qué ver">
          {PESTANAS.map(([q, texto]) => (
            <button
              key={q}
              role="tab"
              aria-selected={q === que}
              className={`chip${q === que ? ' activa' : ''}`}
              onClick={() => q !== que && (atras(), ir({ p: 'todo', que: q }))}
            >
              {texto}
            </button>
          ))}
        </div>
      </div>
      {que === 'consolas' ? (
        <TodasLasConsolas />
      ) : que === 'pc' ? (
        <Catalogo key="pc" titulo="En este PC" enPC sinVolver />
      ) : (
        <Catalogo key="juegos" titulo="Todos los juegos del servidor" sinVolver />
      )}
    </>
  );
}

function TodasLasConsolas() {
  const { ir } = useApp();
  const plataformas = usePlataformas();
  const consolas = useConsolas();
  const estadoEmulador = useEstadoEmulador();
  const todas = plataformas.data ?? [];
  return (
    <>
      <div className="col" style={{ gap: 4 }}>
        <h1>Consolas</h1>
        <span className="tenue">
          {todas.length} {todas.length === 1 ? 'consola' : 'consolas'} · {todas.reduce((s, p) => s + p.rom_count, 0)} juegos
        </span>
      </div>
      {plataformas.isLoading && <Cargando />}
      {plataformas.error && <Fallo error={plataformas.error} reintentar={() => plataformas.refetch()} />}
      <div className="rejilla-tarjetas-consola" role="list">
        {todas.map((p, i) => (
          <TarjetaConsola
            key={p.id}
            p={p}
            imagen={consolas.data?.[p.fs_slug]?.imagen}
            estado={estadoEmulador(p.fs_slug)}
            primero={i === 0}
            alAbrir={() => ir({ p: 'catalogo', plataforma: p.id })}
          />
        ))}
      </div>
    </>
  );
}
