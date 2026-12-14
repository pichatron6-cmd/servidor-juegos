// Tablón del grupo: mensajes cortos para todos (quedar para jugar, avisos,
// preguntas). Cada uno edita o borra lo suyo; colaboradores y admin fijan
// arriba lo importante y pueden borrar cualquier mensaje.
import { openUrl } from '@tauri-apps/plugin-opener';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Fragment, useEffect, useState } from 'react';
import { enTauri } from '../api/plataforma.ts';
import * as servicio from '../api/servicio.ts';
import type { MensajeTablon } from '../api/servicio.ts';
import { Avatar, Cargando, Fallo, Icono } from '../componentes/piezas.tsx';
import { useApp } from '../estado/contexto.tsx';
import { haceCuanto } from '../util/formato.ts';
import { confirmar } from '../util/confirmar.ts';
import { UltimasNovedades } from './Novedades.tsx';
import { Sugerencias } from './Sugerencias.tsx';

const MAX = 2000;
const claveVisto = (usuario: number) => `sidape.tablon.visto.${usuario}`;

/** Último mensaje que esta persona ha visto en este equipo. */
export const ultimoVisto = (usuario: number) => Number(localStorage.getItem(claveVisto(usuario)) ?? 0) || 0;

/** Intro (sin Mayús) publica; Mayús + Intro deja hacer un salto de línea. */
export function debePublicar(e: { key: string; shiftKey: boolean; nativeEvent?: { isComposing?: boolean } }): boolean {
  return e.key === 'Enter' && !e.shiftKey && !e.nativeEvent?.isComposing;
}

/** Parte un texto en trozos de texto normal y enlaces http(s). */
export function trozos(texto: string): Array<{ enlace: boolean; t: string }> {
  const salida: Array<{ enlace: boolean; t: string }> = [];
  const re = /https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]]/g;
  let desde = 0;
  for (const m of texto.matchAll(re)) {
    if (m.index! > desde) salida.push({ enlace: false, t: texto.slice(desde, m.index) });
    salida.push({ enlace: true, t: m[0] });
    desde = m.index! + m[0].length;
  }
  if (desde < texto.length) salida.push({ enlace: false, t: texto.slice(desde) });
  return salida;
}

function Texto({ texto }: { texto: string }) {
  return (
    <div className="texto-mensaje">
      {trozos(texto).map((p, i) =>
        p.enlace ? (
          <a
            key={i}
            href={p.t}
            target="_blank"
            rel="noreferrer"
            onClick={(e) => {
              if (enTauri) {
                e.preventDefault();
                openUrl(p.t);
              }
            }}
          >
            {p.t}
          </a>
        ) : (
          <Fragment key={i}>{p.t}</Fragment>
        ),
      )}
    </div>
  );
}

export type PestanaTablon = 'mensajes' | 'pedidos';

/**
 * Tablón, novedades y sugerencias en una sola pantalla: a la izquierda los
 * mensajes del grupo (o los pedidos de juegos) y a la derecha las 10 últimas
 * novedades, que llevan a cada juego.
 */
export function Tablon({ pestana: inicial = 'mensajes' }: { pestana?: PestanaTablon }) {
  const [pestana, setPestana] = useState<PestanaTablon>(inicial);
  return (
    <>
      <div className="col" style={{ gap: 4 }}>
        <h1>Tablón</h1>
        <span className="tenue">Mensajes del grupo, pedidos de juegos y lo último que ha pasado en Sidape.</span>
      </div>
      <div className="tablon">
        <div className="col tablon-principal" style={{ gap: 14 }}>
          <div className="chips" role="tablist" aria-label="Qué ver en el tablón">
            <button role="tab" aria-selected={pestana === 'mensajes'} className={`chip${pestana === 'mensajes' ? ' activa' : ''}`} onClick={() => setPestana('mensajes')}>
              Mensajes
            </button>
            <button role="tab" aria-selected={pestana === 'pedidos'} className={`chip${pestana === 'pedidos' ? ' activa' : ''}`} onClick={() => setPestana('pedidos')}>
              Pedidos de juegos
            </button>
          </div>
          {pestana === 'mensajes' ? <Mensajes /> : <Sugerencias incrustado />}
        </div>
        <UltimasNovedades />
      </div>
    </>
  );
}

function Mensajes() {
  const { yo } = useApp();
  const qc = useQueryClient();
  const [limite, setLimite] = useState(50);
  const [texto, setTexto] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const datos = useQuery({ queryKey: ['tablon', limite], queryFn: () => servicio.tablon(limite), refetchInterval: 15_000 });
  const [visto] = useState(() => ultimoVisto(yo.id));

  // Al abrir el tablón se da por leído todo lo que hay.
  const ultimo = datos.data?.ultimo ?? 0;
  useEffect(() => {
    if (ultimo) {
      localStorage.setItem(claveVisto(yo.id), String(ultimo));
      qc.setQueryData(['tablon-ultimo'], { ultimo });
    }
  }, [ultimo, yo.id, qc]);

  const recargar = () => qc.invalidateQueries({ queryKey: ['tablon'] });

  async function publicar() {
    if (!texto.trim() || enviando) return;
    setError(null);
    setEnviando(true);
    try {
      await servicio.escribirTablon(texto.trim());
      setTexto('');
      await recargar();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setEnviando(false);
    }
  }

  const fijadosIds = new Set(datos.data?.fijados.map((m) => m.id));
  return (
    <>
      <section className="tarjeta col" style={{ gap: 10 }}>
        <div className="fila" style={{ alignItems: 'flex-start' }}>
          <Avatar nombre={yo.nombre} />
          <textarea
            className="entrada crece"
            style={{ minHeight: 72, padding: 10, resize: 'vertical' }}
            value={texto}
            maxLength={MAX}
            placeholder="Escribe algo para el grupo…"
            aria-label="Mensaje"
            onChange={(e) => setTexto(e.target.value)}
            onKeyDown={(e) => {
              // Intro publica; Mayús + Intro hace un salto de línea (y se respeta el IME).
              if (debePublicar(e)) {
                e.preventDefault();
                publicar();
              }
            }}
          />
        </div>
        <div className="fila entre">
          <span className="pequeno tenue">{texto.length > MAX - 200 ? `${MAX - texto.length} caracteres libres · ` : ''}Intro para publicar · Mayús + Intro para saltar de línea</span>
          <button className="boton primario" disabled={!texto.trim() || enviando} onClick={publicar}>
            {enviando ? 'Publicando…' : 'Publicar'}
          </button>
        </div>
        {error && <div className="error-caja">{error}</div>}
      </section>

      {datos.isLoading && <Cargando />}
      {datos.error && <Fallo error={datos.error} reintentar={() => datos.refetch()} />}

      {!!datos.data?.fijados.length && (
        <div className="col" style={{ gap: 8 }}>
          <h3>Fijados</h3>
          {datos.data.fijados.map((m) => (
            <TarjetaMensaje key={`f${m.id}`} m={m} nuevo={false} alCambiar={recargar} />
          ))}
        </div>
      )}

      <div className="col" style={{ gap: 8 }}>
        {datos.data && datos.data.mensajes.length === 0 && <div className="vacio">Aún no ha escrito nadie. ¡Rompe el hielo!</div>}
        {datos.data?.mensajes
          .filter((m) => !fijadosIds.has(m.id))
          .map((m) => (
            <TarjetaMensaje key={m.id} m={m} nuevo={visto > 0 && m.id > visto && m.usuario_id !== yo.id} alCambiar={recargar} />
          ))}
        {datos.data?.hay_mas && (
          <button className="boton" style={{ alignSelf: 'center' }} onClick={() => setLimite(limite + 50)}>
            Ver mensajes anteriores
          </button>
        )}
      </div>
    </>
  );
}

function TarjetaMensaje({ m, nuevo, alCambiar }: { m: MensajeTablon; nuevo: boolean; alCambiar: () => void }) {
  const { yo } = useApp();
  const [editando, setEditando] = useState(false);
  const [texto, setTexto] = useState(m.texto);
  const [error, setError] = useState<string | null>(null);
  const mio = m.usuario_id === yo.id;
  const modera = servicio.puede(yo, 'colaborador');

  async function hacer(f: () => Promise<unknown>) {
    setError(null);
    try {
      await f();
      alCambiar();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  const guardar = () => hacer(async () => (await servicio.editarTablon(m.id, texto.trim()), setEditando(false)));

  return (
    <article className={`mensaje${m.fijado ? ' fijado' : ''}${nuevo ? ' nuevo' : ''}`}>
      <Avatar nombre={m.usuario} />
      <div className="col crece" style={{ gap: 4, minWidth: 0 }}>
        <div className="fila pequeno" style={{ gap: 8, flexWrap: 'wrap' }}>
          <b>{m.usuario}</b>
          <span className="tenue" title={m.creado_en}>
            {haceCuanto(m.creado_en)}
            {m.editado_en ? ' · editado' : ''}
          </span>
          {m.fijado && (
            <span className="chip-consola">
              <Icono n="fijar" t={11} /> Fijado{m.fijado_por ? ` por ${m.fijado_por}` : ''}
            </span>
          )}
          {nuevo && <span className="chip-consola nuevo">Nuevo</span>}
        </div>
        {editando ? (
          <div className="col" style={{ gap: 6 }}>
            <textarea
              className="entrada"
              style={{ minHeight: 60, padding: 10 }}
              value={texto}
              maxLength={MAX}
              aria-label="Editar mensaje"
              onChange={(e) => setTexto(e.target.value)}
              onKeyDown={(e) => {
                if (debePublicar(e)) {
                  e.preventDefault();
                  if (texto.trim()) guardar();
                }
              }}
            />
            <div className="fila">
              <button className="boton primario" disabled={!texto.trim()} onClick={guardar}>
                Guardar
              </button>
              <button className="boton texto" onClick={() => (setEditando(false), setTexto(m.texto))}>
                Cancelar
              </button>
            </div>
          </div>
        ) : (
          <Texto texto={m.texto} />
        )}
        {error && <div className="error-caja">{error}</div>}
        {!editando && (mio || modera) && (
          <div className="fila acciones-mensaje" style={{ gap: 0 }}>
            {mio && (
              <button className="boton texto" onClick={() => setEditando(true)}>
                Editar
              </button>
            )}
            {modera && (
              <button className="boton texto" onClick={() => hacer(() => servicio.fijarTablon(m.id, !m.fijado))}>
                {m.fijado ? 'Quitar de fijados' : 'Fijar'}
              </button>
            )}
            <button className="boton texto peligro" onClick={async () => (await confirmar('¿Borrar este mensaje?')) && hacer(() => servicio.borrarTablon(m.id))}>
              Borrar
            </button>
          </div>
        )}
      </div>
    </article>
  );
}
