// Guías de los emuladores: cómo se configura cada uno, escrito por el grupo
// (empieza con una guía de base) y consejos cortos con votos de «me sirvió».
import { openUrl } from '@tauri-apps/plugin-opener';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { enTauri } from '../api/plataforma.ts';
import * as servicio from '../api/servicio.ts';
import type { Consejo, Emulador, TipoConsejo } from '../api/servicio.ts';
import { Avatar, Cargando, Fallo, Icono, estiloConsola } from '../componentes/piezas.tsx';
import { useApp, useConsolas, useEmuladores } from '../estado/contexto.tsx';
import { haceCuanto } from '../util/formato.ts';
import { Marcado, enLinea } from '../util/marcado.tsx';
import { filtrarEmuladores } from './Emuladores.tsx';

export const NOMBRE_TIPO: Record<TipoConsejo, string> = {
  configuracion: 'Configuración',
  controles: 'Controles',
  bios: 'BIOS y firmware',
  rendimiento: 'Rendimiento',
  problemas: 'Problemas y soluciones',
  otros: 'Otros',
};

const abrir = (url: string) => (enTauri ? openUrl(url) : window.open(url, '_blank'));
const mensaje = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function Guias({ emulador }: { emulador?: string }) {
  const emuladores = useEmuladores();
  const consolas = useConsolas();
  const resumen = useQuery({ queryKey: ['guias'], queryFn: servicio.guias });
  const [elegido, setElegido] = useState<string | null>(emulador ?? null);
  const [buscar, setBuscar] = useState('');
  const nombresConsolas = (e: Emulador) => e.consolas.map((s) => consolas.data?.[s]?.nombre ?? s).join(', ');
  const visibles = filtrarEmuladores(emuladores.data ?? [], buscar, nombresConsolas);
  const porId = new Map(resumen.data?.map((g) => [g.emulador, g]));

  useEffect(() => {
    if (!elegido && emuladores.data?.length) setElegido(emuladores.data[0].id);
  }, [elegido, emuladores.data]);

  const actual = emuladores.data?.find((e) => e.id === elegido) ?? null;
  return (
    <>
      <div className="col" style={{ gap: 4 }}>
        <h1>Guías de emuladores</h1>
        <span className="tenue">Cómo se configura cada emulador, contado por el grupo. Si algo te ha servido, escríbelo: la guía la puede mejorar cualquiera.</span>
      </div>
      {emuladores.isLoading && <Cargando />}
      {emuladores.error && <Fallo error={emuladores.error} reintentar={() => emuladores.refetch()} />}
      <div className="guias">
        <aside className="col" style={{ gap: 8 }}>
          <label className="buscador" style={{ height: 40 }}>
            <Icono n="buscar" t={16} />
            <input type="search" placeholder="Buscar emulador o consola" aria-label="Buscar guía" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
          </label>
          <nav className="col indice-guias" aria-label="Emuladores">
            {visibles.map((e) => {
              const g = porId.get(e.id);
              return (
                <button key={e.id} className={`opcion-guia${e.id === elegido ? ' activa' : ''}`} aria-current={e.id === elegido ? 'true' : undefined} onClick={() => setElegido(e.id)}>
                  <span className="col" style={{ gap: 2, minWidth: 0 }}>
                    <b>{e.nombre}</b>
                    <span className="pequeno tenue recorte">{nombresConsolas(e) || 'Varias consolas'}</span>
                  </span>
                  {!!g?.consejos && (
                    <span className="chip-consola" title="Consejos">
                      {g.consejos}
                    </span>
                  )}
                </button>
              );
            })}
            {buscar.trim() && !visibles.length && <span className="tenue pequeno">Nada coincide.</span>}
          </nav>
        </aside>
        {actual && <Detalle key={actual.id} e={actual} nombresConsolas={nombresConsolas(actual)} />}
      </div>
    </>
  );
}

function Detalle({ e, nombresConsolas }: { e: Emulador; nombresConsolas: string }) {
  const { ir } = useApp();
  const consolas = useConsolas();
  const nombreDe = (c: string) => consolas.data?.[c]?.nombre ?? c;
  const datos = useQuery({ queryKey: ['guia', e.id], queryFn: () => servicio.guia(e.id) });
  return (
    <section className="col" style={{ gap: 14, minWidth: 0 }}>
      <div className="fila entre" style={{ flexWrap: 'wrap', gap: 10 }}>
        <div className="col" style={{ gap: 6 }}>
          <h2>{e.nombre}</h2>
          <div className="fila" style={{ gap: 6, flexWrap: 'wrap' }}>
            {e.consolas.map((c) => (
              <span key={c} className="chip-consola" style={{ background: estiloConsola(c).color, color: '#111', borderColor: 'transparent' }} title={nombreDe(c)}>
                {estiloConsola(c).corto}
              </span>
            ))}
            {!e.consolas.length && <span className="pequeno tenue">{nombresConsolas || 'Varias consolas'}</span>}
            {e.propio && <span className="chip-consola">Añadido por el grupo</span>}
          </div>
        </div>
        <div className="fila">
          <button className="boton" onClick={() => ir({ p: 'emuladores' })}>
            Instalar en Emuladores
          </button>
          {e.web && (
            <button className="boton texto" onClick={() => abrir(e.web)}>
              Web oficial
            </button>
          )}
        </div>
      </div>
      {e.necesita && <div className="aviso-caja">Necesita: {e.necesita}</div>}
      {datos.isLoading && <Cargando />}
      {datos.error && <Fallo error={datos.error} reintentar={() => datos.refetch()} />}
      {datos.data && <TextoGuia emulador={e.id} nombre={e.nombre} guia={datos.data} />}
      {datos.data && <Consejos emulador={e.id} consejos={datos.data.consejos} tipos={datos.data.tipos} />}
    </section>
  );
}

function TextoGuia({ emulador, nombre, guia }: { emulador: string; nombre: string; guia: servicio.GuiaEmulador }) {
  const { yo } = useApp();
  const qc = useQueryClient();
  const [editando, setEditando] = useState(false);
  const [texto, setTexto] = useState(guia.texto);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [seguro, setSeguro] = useState(false);
  const recargar = () => Promise.all([qc.invalidateQueries({ queryKey: ['guia', emulador] }), qc.invalidateQueries({ queryKey: ['guias'] })]);

  async function hacer(f: () => Promise<unknown>) {
    setError(null);
    setOcupado(true);
    try {
      await f();
      await recargar();
      setEditando(false);
    } catch (e) {
      setError(mensaje(e));
    } finally {
      setOcupado(false);
    }
  }

  if (editando) {
    return (
      <div className="tarjeta col" style={{ gap: 10 }}>
        <div className="fila entre">
          <h3>Editar la guía de {nombre}</h3>
          <span className="pequeno tenue">## Título · - lista · **negrita** · `ruta` · [texto](https://…)</span>
        </div>
        <div className="editor-guia">
          <textarea className="entrada" value={texto} maxLength={20000} aria-label="Texto de la guía" onChange={(e) => setTexto(e.target.value)} />
          <div className="vista-previa">
            <span className="pequeno tenue">Vista previa</span>
            <Marcado texto={texto} abrir={abrir} />
          </div>
        </div>
        {error && <div className="error-caja">{error}</div>}
        <div className="fila">
          <button className="boton primario" disabled={!texto.trim() || ocupado} onClick={() => hacer(() => servicio.guardarGuia(emulador, texto.trim()))}>
            {ocupado ? 'Guardando…' : 'Guardar guía'}
          </button>
          <button className="boton texto" onClick={() => (setEditando(false), setTexto(guia.texto), setError(null))}>
            Cancelar
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="tarjeta col" style={{ gap: 10 }}>
      {guia.texto ? <Marcado texto={guia.texto} abrir={abrir} /> : <div className="vacio">Nadie ha escrito todavía cómo se configura {nombre}. ¡Sé el primero!</div>}
      <div className="fila entre pie-guia" style={{ flexWrap: 'wrap' }}>
        <span className="pequeno tenue">
          {guia.del_grupo
            ? `Mejorada por última vez por ${guia.editado_por} ${haceCuanto(guia.editado_en)}${guia.ediciones > 1 ? ` · ${guia.ediciones} ediciones` : ''}`
            : guia.texto
              ? 'Guía de inicio de El Baúl. Si algo no cuadra o falta, mejórala.'
              : ''}
        </span>
        <div className="fila" style={{ gap: 0 }}>
          <button className="boton" onClick={() => (setTexto(guia.texto), setEditando(true))}>
            {guia.texto ? 'Mejorar la guía' : 'Escribir la guía'}
          </button>
          {guia.del_grupo &&
            guia.base &&
            servicio.puede(yo, 'colaborador') &&
            (seguro ? (
              <>
                <button className="boton texto peligro" disabled={ocupado} onClick={() => hacer(() => servicio.restablecerGuia(emulador))}>
                  Sí, volver a la original
                </button>
                <button className="boton texto" onClick={() => setSeguro(false)}>
                  No
                </button>
              </>
            ) : (
              <button className="boton texto" onClick={() => setSeguro(true)}>
                Volver a la guía original
              </button>
            ))}
        </div>
      </div>
      {error && <div className="error-caja">{error}</div>}
    </div>
  );
}

function Consejos({ emulador, consejos, tipos }: { emulador: string; consejos: Consejo[]; tipos: TipoConsejo[] }) {
  const qc = useQueryClient();
  const [tipo, setTipo] = useState<TipoConsejo>('configuracion');
  const [texto, setTexto] = useState('');
  const [filtro, setFiltro] = useState<TipoConsejo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const recargar = () => Promise.all([qc.invalidateQueries({ queryKey: ['guia', emulador] }), qc.invalidateQueries({ queryKey: ['guias'] })]);
  const cuenta = (t: TipoConsejo) => consejos.filter((k) => k.tipo === t).length;
  const lista = filtro ? consejos.filter((k) => k.tipo === filtro) : consejos;

  async function enviar() {
    if (!texto.trim() || enviando) return;
    setError(null);
    setEnviando(true);
    try {
      await servicio.darConsejo(emulador, tipo, texto.trim());
      setTexto('');
      await recargar();
    } catch (e) {
      setError(mensaje(e));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="col" style={{ gap: 10 }}>
      <h3>Consejos del grupo</h3>
      <div className="tarjeta col" style={{ gap: 8 }}>
        <div className="fila" style={{ flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <label className="campo" style={{ width: 200 }}>
            <span>Sobre</span>
            <select className="entrada" value={tipo} onChange={(e) => setTipo(e.target.value as TipoConsejo)}>
              {tipos.map((t) => (
                <option key={t} value={t}>
                  {NOMBRE_TIPO[t]}
                </option>
              ))}
            </select>
          </label>
          <label className="campo crece" style={{ minWidth: 260 }}>
            <span>Tu consejo</span>
            <input
              className="entrada"
              value={texto}
              maxLength={1000}
              placeholder="Lo que te habría gustado saber antes, p. ej. «con Vulkan va mucho mejor»"
              onChange={(e) => setTexto(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && enviar()}
            />
          </label>
          <button className="boton primario" disabled={!texto.trim() || enviando} onClick={enviar}>
            Añadir
          </button>
        </div>
        {error && <div className="error-caja">{error}</div>}
      </div>
      {!!consejos.length && (
        <div className="chips" role="tablist">
          <button role="tab" aria-selected={!filtro} className={`chip${!filtro ? ' activa' : ''}`} onClick={() => setFiltro(null)}>
            Todos ({consejos.length})
          </button>
          {tipos
            .filter((t) => cuenta(t))
            .map((t) => (
              <button key={t} role="tab" aria-selected={filtro === t} className={`chip${filtro === t ? ' activa' : ''}`} onClick={() => setFiltro(t)}>
                {NOMBRE_TIPO[t]} ({cuenta(t)})
              </button>
            ))}
        </div>
      )}
      {!consejos.length && <div className="vacio">Aún no hay consejos. ¿Algún truco para que vaya mejor?</div>}
      {lista.map((k) => (
        <TarjetaConsejo key={k.id} k={k} alCambiar={recargar} />
      ))}
    </div>
  );
}

function TarjetaConsejo({ k, alCambiar }: { k: Consejo; alCambiar: () => void }) {
  const { yo } = useApp();
  const [seguro, setSeguro] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const puedeBorrar = k.usuario_id === yo.id || servicio.puede(yo, 'colaborador');

  async function hacer(f: () => Promise<unknown>) {
    setError(null);
    try {
      await f();
      alCambiar();
    } catch (e) {
      setError(mensaje(e));
    }
  }

  return (
    <article className="consejo">
      <button
        className={`voto${k.util ? ' votada' : ''}`}
        title={k.util ? 'Quitar «me sirvió»' : 'Me sirvió'}
        aria-pressed={k.util}
        aria-label={`Me sirvió (${k.utiles})`}
        onClick={() => hacer(() => servicio.consejoUtil(k.id, !k.util))}
      >
        <Icono n="ok" t={14} />
        <span>{k.utiles}</span>
      </button>
      <div className="col crece" style={{ gap: 4, minWidth: 0 }}>
        <div className="fila pequeno" style={{ gap: 8, flexWrap: 'wrap' }}>
          <span className="chip-consola">{NOMBRE_TIPO[k.tipo] ?? k.tipo}</span>
          <Avatar nombre={k.usuario} />
          <span className="tenue">
            {k.usuario} · {haceCuanto(k.creado_en)}
          </span>
        </div>
        <div className="texto-mensaje">{enLinea(k.texto, abrir)}</div>
        {error && <div className="error-caja">{error}</div>}
      </div>
      {puedeBorrar &&
        (seguro ? (
          <div className="fila" style={{ gap: 0 }}>
            <button className="boton texto peligro" onClick={() => hacer(() => servicio.borrarConsejo(k.id))}>
              Borrar
            </button>
            <button className="boton texto" onClick={() => setSeguro(false)}>
              No
            </button>
          </div>
        ) : (
          <button className="boton texto" aria-label="Borrar consejo" onClick={() => setSeguro(true)}>
            <Icono n="cerrar" t={14} />
          </button>
        ))}
    </article>
  );
}
