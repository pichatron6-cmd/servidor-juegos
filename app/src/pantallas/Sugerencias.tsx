// Sugerencias: pedir juegos para el baúl, votar y comentar los que piden los
// demás. Colaboradores y admin los aceptan, los rechazan o los marcan como
// subidos enlazando el juego.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import * as romm from '../api/romm.ts';
import * as servicio from '../api/servicio.ts';
import type { EstadoSugerencia, Sugerencia } from '../api/servicio.ts';
import { Avatar, Cargando, Fallo, Icono, estiloConsola } from '../componentes/piezas.tsx';
import { useApp, useConsolas, usePlataformas } from '../estado/contexto.tsx';
import { haceCuanto } from '../util/formato.ts';
import { confirmar } from '../util/confirmar.ts';

const PESTANAS: Array<[EstadoSugerencia, string]> = [
  ['abierta', 'Pedidas'],
  ['aceptada', 'Aceptadas'],
  ['subida', 'Ya en el baúl'],
  ['rechazada', 'Rechazadas'],
];

/** Igual que en el servidor: sin mayúsculas, acentos ni signos. */
export function normalizar(t: string): string {
  return t
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Con `incrustado` va dentro del tablón: sin título propio. */
export function Sugerencias({ incrustado = false }: { incrustado?: boolean }) {
  const qc = useQueryClient();
  const plataformas = usePlataformas();
  const consolas = useConsolas();
  const [pestana, setPestana] = useState<EstadoSugerencia>('abierta');
  const todas = useQuery({ queryKey: ['sugerencias'], queryFn: () => servicio.sugerencias() });
  const [titulo, setTitulo] = useState('');
  const [consola, setConsola] = useState('');
  const [comentario, setComentario] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  // Consolas que se pueden elegir: las del baúl y las que tienen emulador preparado.
  const opcionesConsola = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of plataformas.data ?? []) m.set(p.fs_slug, romm.nombrePlataforma(p));
    for (const [slug, c] of Object.entries(consolas.data ?? {})) if (!m.has(slug)) m.set(slug, c.nombre);
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1], 'es'));
  }, [plataformas.data, consolas.data]);
  const nombreConsola = (slug: string | null) => (slug ? (opcionesConsola.find(([s]) => s === slug)?.[1] ?? slug) : null);

  // Mientras se escribe, avisa si ya está pedido.
  const parecida = useMemo(() => {
    const t = normalizar(titulo);
    if (t.length < 3) return null;
    return todas.data?.sugerencias.find((s) => s.estado !== 'rechazada' && normalizar(s.titulo) === t) ?? null;
  }, [titulo, todas.data]);

  const recargar = () => qc.invalidateQueries({ queryKey: ['sugerencias'] });

  async function pedirJuego() {
    setError(null);
    setAviso(null);
    try {
      await servicio.sugerir(titulo.trim(), consola || null, comentario.trim() || null);
      setTitulo('');
      setComentario('');
      setAviso('Pedido. Los demás ya pueden votarlo.');
      setPestana('abierta');
      recargar();
    } catch (e) {
      setError(msg(e));
    }
  }

  const lista = (todas.data?.sugerencias ?? []).filter((s) => s.estado === pestana);
  const cuentas = todas.data?.cuentas;

  return (
    <div className="col" style={{ gap: 18, maxWidth: incrustado ? undefined : 980 }}>
      {incrustado ? (
        <span className="tenue">Pide los juegos que quieras en el baúl y vota los que piden los demás. Los más votados salen primero.</span>
      ) : (
        <div>
          <h1>Sugerencias</h1>
          <span className="tenue">Pide los juegos que quieras en el baúl y vota los que piden los demás. Los más votados salen primero.</span>
        </div>
      )}

      <section className="tarjeta col" style={{ gap: 10 }}>
        <h2>Pedir un juego</h2>
        <div className="fila" style={{ flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <label className="campo crece" style={{ minWidth: 240 }}>
            <span>Juego</span>
            <input className="entrada" value={titulo} maxLength={120} placeholder="por ejemplo, Okami" onChange={(e) => setTitulo(e.target.value)} />
          </label>
          <label className="campo" style={{ width: 220 }}>
            <span>Consola</span>
            <select className="entrada" value={consola} onChange={(e) => setConsola(e.target.value)}>
              <option value="">Me da igual</option>
              {opcionesConsola.map(([slug, nombre]) => (
                <option key={slug} value={slug}>
                  {nombre}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="campo">
          <span>Por qué (opcional)</span>
          <input className="entrada" value={comentario} maxLength={1000} placeholder="Para jugarlo a dobles, versión en español…" onChange={(e) => setComentario(e.target.value)} />
        </label>
        {parecida && (
          <div className="aviso-caja fila entre" style={{ flexWrap: 'wrap' }}>
            <span>
              «{parecida.titulo}» ya lo pidió {parecida.usuario}
              {parecida.estado !== 'abierta' ? ` (${PESTANAS.find(([e]) => e === parecida.estado)?.[1].toLowerCase()})` : ''}.
              {parecida.votada ? ' Ya lo has votado.' : ' Mejor vótalo.'}
            </span>
            {!parecida.votada && (
              <button className="boton" onClick={async () => (await servicio.votarSugerencia(parecida.id, true).catch((e) => setError(msg(e))), setTitulo(''), recargar())}>
                Votarlo
              </button>
            )}
          </div>
        )}
        <button className="boton primario" style={{ alignSelf: 'flex-start' }} disabled={!titulo.trim() || !!parecida} onClick={pedirJuego}>
          Pedir
        </button>
        {error && <div className="error-caja">{error}</div>}
        {aviso && <div className="aviso-caja">{aviso}</div>}
      </section>

      <div className="chips" role="tablist">
        {PESTANAS.map(([e, nombre]) => (
          <button key={e} role="tab" aria-selected={pestana === e} className={`chip${pestana === e ? ' activa' : ''}`} onClick={() => setPestana(e)}>
            {nombre} {cuentas ? `(${cuentas[e] ?? 0})` : ''}
          </button>
        ))}
      </div>

      {todas.isLoading && <Cargando />}
      {todas.error && <Fallo error={todas.error} reintentar={() => todas.refetch()} />}
      {todas.isSuccess && lista.length === 0 && (
        <div className="vacio">{pestana === 'abierta' ? 'Nadie ha pedido nada todavía. ¡Pide el primero!' : 'Nada por aquí.'}</div>
      )}
      <div className="lista">
        {lista.map((s) => (
          <TarjetaSugerencia key={s.id} s={s} consola={nombreConsola(s.consola)} alCambiar={recargar} />
        ))}
      </div>
    </div>
  );
}

function TarjetaSugerencia({ s, consola, alCambiar }: { s: Sugerencia; consola: string | null; alCambiar: () => void }) {
  const { yo, ir } = useApp();
  const colaborador = servicio.puede(yo, 'colaborador');
  const [verComentarios, setVerComentarios] = useState(false);
  const [respondiendo, setRespondiendo] = useState<null | 'aceptada' | 'rechazada' | 'subida'>(null);
  const [error, setError] = useState<string | null>(null);

  async function hacer(f: () => Promise<unknown>) {
    setError(null);
    try {
      await f();
      alCambiar();
      return true;
    } catch (e) {
      setError(msg(e));
      return false;
    }
  }

  return (
    <div className="sugerencia">
      <button
        className={`voto${s.votada ? ' votada' : ''}`}
        aria-pressed={s.votada}
        aria-label={s.votada ? `Quitar mi voto a ${s.titulo}` : `Votar ${s.titulo}`}
        title={s.votada ? 'Quitar mi voto' : 'Votar'}
        onClick={() => hacer(() => servicio.votarSugerencia(s.id, !s.votada))}
      >
        <span aria-hidden="true">▲</span>
        <b>{s.votos}</b>
      </button>
      <div className="col crece" style={{ gap: 6, minWidth: 0 }}>
        <div className="fila" style={{ gap: 8, flexWrap: 'wrap' }}>
          <b className="titulo-sugerencia">{s.titulo}</b>
          {consola && s.consola && (
            <span className="chip-consola" style={{ background: estiloConsola(s.consola, consola).color }}>
              {estiloConsola(s.consola, consola).corto}
            </span>
          )}
        </div>
        <span className="pequeno tenue fila" style={{ gap: 6 }}>
          <Avatar nombre={s.usuario} /> {s.usuario} · {haceCuanto(s.creada_en)}
        </span>
        {s.comentario && <span>{s.comentario}</span>}
        {s.respuesta && (
          <span className="respuesta pequeno">
            <b>{s.respondida_por}:</b> {s.respuesta}
          </span>
        )}
        <div className="fila" style={{ gap: 6, flexWrap: 'wrap' }}>
          {s.rom_id && (
            <button className="boton primario" onClick={() => ir({ p: 'ficha', rom: s.rom_id! })}>
              <Icono n="jugar" t={14} /> Ver juego
            </button>
          )}
          <button className="boton texto" onClick={() => setVerComentarios(!verComentarios)} aria-expanded={verComentarios}>
            {s.comentarios ? `${s.comentarios} comentarios` : 'Comentar'}
          </button>
          {colaborador && s.estado !== 'aceptada' && s.estado !== 'subida' && (
            <button className="boton texto" onClick={() => setRespondiendo('aceptada')}>
              Aceptar
            </button>
          )}
          {colaborador && s.estado !== 'subida' && (
            <button className="boton texto" onClick={() => setRespondiendo('subida')}>
              Ya está subido
            </button>
          )}
          {colaborador && s.estado !== 'rechazada' && (
            <button className="boton texto" onClick={() => setRespondiendo('rechazada')}>
              Rechazar
            </button>
          )}
          {colaborador && s.estado !== 'abierta' && (
            <button className="boton texto" onClick={() => hacer(() => servicio.responderSugerencia(s.id, 'abierta', null))}>
              Volver a abrir
            </button>
          )}
          {(colaborador || (s.usuario_id === yo.id && s.estado === 'abierta')) && (
            <button className="boton texto peligro" onClick={async () => (await confirmar(`¿Borrar la sugerencia «${s.titulo}»?`)) && hacer(() => servicio.borrarSugerencia(s.id))}>
              Borrar
            </button>
          )}
        </div>
        {respondiendo && (
          <Respuesta
            s={s}
            estado={respondiendo}
            cancelar={() => setRespondiendo(null)}
            enviar={async (respuesta, romId) => (await hacer(() => servicio.responderSugerencia(s.id, respondiendo, respuesta, romId))) && setRespondiendo(null)}
          />
        )}
        {verComentarios && <Comentarios id={s.id} alCambiar={alCambiar} />}
        {error && <div className="error-caja">{error}</div>}
      </div>
    </div>
  );
}

function Respuesta({ s, estado, cancelar, enviar }: { s: Sugerencia; estado: 'aceptada' | 'rechazada' | 'subida'; cancelar: () => void; enviar: (respuesta: string | null, romId?: number) => void }) {
  const [texto, setTexto] = useState('');
  const [busqueda, setBusqueda] = useState(s.titulo);
  const [termino, setTermino] = useState(s.titulo);
  const [elegido, setElegido] = useState<romm.Rom | null>(null);
  useEffect(() => {
    const t = setTimeout(() => setTermino(busqueda.trim()), 300);
    return () => clearTimeout(t);
  }, [busqueda]);
  const juegos = useQuery({ queryKey: ['buscar-sugerencia', termino], queryFn: () => romm.roms({ buscar: termino, limite: 8 }), enabled: estado === 'subida' && termino.length >= 2 });
  const titulo = { aceptada: 'Aceptar', rechazada: 'Rechazar', subida: 'Marcar como subido' }[estado];

  return (
    <div className="respuesta-caja col" style={{ gap: 8 }}>
      <b>{titulo}</b>
      {estado === 'subida' && (
        <>
          <input className="entrada" value={busqueda} onChange={(e) => (setBusqueda(e.target.value), setElegido(null))} placeholder="Busca el juego en el baúl" aria-label="Buscar el juego subido" />
          <div className="col" style={{ gap: 4 }}>
            {juegos.data?.items.map((r) => (
              <label key={r.id} className="fila pequeno" style={{ gap: 8 }}>
                <input type="radio" name={`rom-${s.id}`} checked={elegido?.id === r.id} onChange={() => setElegido(r)} />
                {romm.tituloRom(r)} <span className="tenue">· {r.platform_display_name}</span>
              </label>
            ))}
            {juegos.isSuccess && juegos.data.items.length === 0 && <span className="pequeno tenue">No hay ningún juego con ese nombre. Súbelo primero.</span>}
          </div>
        </>
      )}
      <input
        className="entrada"
        value={texto}
        maxLength={1000}
        onChange={(e) => setTexto(e.target.value)}
        placeholder={estado === 'rechazada' ? 'Por qué (opcional): no cabe, no funciona en el emulador…' : 'Mensaje (opcional)'}
      />
      <div className="fila">
        <button className="boton primario" disabled={estado === 'subida' && !elegido} onClick={() => enviar(texto.trim() || null, elegido?.id)}>
          {titulo}
        </button>
        <button className="boton texto" onClick={cancelar}>
          Cancelar
        </button>
      </div>
    </div>
  );
}

function Comentarios({ id, alCambiar }: { id: number; alCambiar: () => void }) {
  const { yo } = useApp();
  const qc = useQueryClient();
  const lista = useQuery({ queryKey: ['sugerencia-comentarios', id], queryFn: () => servicio.comentariosSugerencia(id) });
  const [texto, setTexto] = useState('');
  const [error, setError] = useState<string | null>(null);
  const recargar = () => (qc.invalidateQueries({ queryKey: ['sugerencia-comentarios', id] }), alCambiar());

  return (
    <div className="comentarios col" style={{ gap: 6 }}>
      {lista.data?.map((k) => (
        <div key={k.id} className="fila pequeno" style={{ gap: 8, alignItems: 'flex-start' }}>
          <b>{k.usuario}</b>
          <span className="crece">{k.texto}</span>
          <span className="tenue">{haceCuanto(k.creada_en)}</span>
          {(k.usuario === yo.nombre || servicio.puede(yo, 'colaborador')) && (
            <button className="boton texto peligro" style={{ padding: '0 6px' }} aria-label="Borrar comentario" onClick={async () => (await servicio.borrarComentarioSugerencia(k.id).catch((e) => setError(msg(e))), recargar())}>
              Borrar
            </button>
          )}
        </div>
      ))}
      <form
        className="fila"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!texto.trim()) return;
          setError(null);
          try {
            await servicio.comentarSugerencia(id, texto.trim());
            setTexto('');
            recargar();
          } catch (er) {
            setError(msg(er));
          }
        }}
      >
        <input className="entrada" style={{ height: 34 }} value={texto} maxLength={1000} placeholder="Escribe un comentario" aria-label="Comentario" onChange={(e) => setTexto(e.target.value)} />
        <button className="boton" type="submit" disabled={!texto.trim()}>
          Enviar
        </button>
      </form>
      {error && <div className="error-caja">{error}</div>}
    </div>
  );
}
