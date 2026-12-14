import { open } from '@tauri-apps/plugin-dialog';
import { openUrl } from '@tauri-apps/plugin-opener';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Fragment, useEffect, useState } from 'react';
import * as nucleo from '../api/nucleo.ts';
import { enTauri } from '../api/plataforma.ts';
import * as servicio from '../api/servicio.ts';
import type { DatosEmulador, Emulador } from '../api/servicio.ts';
import { PartidasEmuladores } from '../componentes/Partidas.tsx';
import { Cargando, Fallo, Icono, Progreso } from '../componentes/piezas.tsx';
import { useApp, useCola, useConsolas, useEmuladores, useLocales } from '../estado/contexto.tsx';
import { bytes, haceCuanto } from '../util/formato.ts';
import { confirmar } from '../util/confirmar.ts';
import { Consejos, TextoGuia } from './Guias.tsx';

const SISTEMA: Record<string, string> = { windows: 'Windows', linux: 'Linux', macos: 'macOS', android: 'Android' };

export function Emuladores({ emulador }: { emulador?: string }) {
  const { app, yo } = useApp();
  const qc = useQueryClient();
  const emuladores = useEmuladores();
  const consolas = useConsolas();
  const locales = useLocales();
  const { lista } = useCola();
  const [error, setError] = useState<string | null>(null);
  const [comprobando, setComprobando] = useState(false);
  // null: cerrado; 'nuevo': añadir; un id: editar ese emulador propio.
  const [editando, setEditando] = useState<string | null>(null);
  const colaborador = servicio.puede(yo, 'colaborador');
  const recargar = () => Promise.all([qc.invalidateQueries({ queryKey: ['emuladores'] }), qc.invalidateQueries({ queryKey: ['consolas'] })]);

  async function hacer(f: () => Promise<unknown>) {
    setError(null);
    try {
      await f();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  function instalar(e: Emulador) {
    const d = e.descargas.find((x) => x.sistema === app.sistema);
    if (!d) return;
    hacer(() => nucleo.instalarEmulador({ id: e.id, nombre: e.nombre, version: e.version, url: d.url, archivo: d.nombre, tamano: d.tamano }));
  }

  async function elegirPrograma(e: Emulador) {
    const r = await open({ multiple: false, directory: false, title: `Programa de ${e.nombre}` });
    if (typeof r === 'string') hacer(async () => (await nucleo.fijarEjecutable(e.id, r), qc.invalidateQueries({ queryKey: ['locales'] })));
  }

  const nombresConsolas = (e: Emulador) => e.consolas.map((s) => consolas.data?.[s]?.nombre ?? s).join(', ');
  const [buscar, setBuscar] = useState('');
  const visibles = filtrarEmuladores(emuladores.data ?? [], buscar, nombresConsolas);
  const guias = useQuery({ queryKey: ['guias'], queryFn: servicio.guias });
  const consejosDe = new Map(guias.data?.map((g) => [g.emulador, g.consejos]));
  const [elegido, setElegido] = useState<string | null>(emulador ?? null);
  useEffect(() => {
    if (!elegido && emuladores.data?.length) setElegido(emuladores.data[0].id);
  }, [elegido, emuladores.data]);
  const actual = emuladores.data?.find((e) => e.id === elegido) ?? null;

  function estado(e: Emulador): { texto: string; clase: string } {
    const local = locales.data?.emuladores.find((l) => l.id === e.id);
    if (lista.some((x) => x.id === `emulador-${e.id}` && x.estado === 'en_curso')) return { texto: 'Instalando…', clase: 'acento' };
    if (local?.ejecutable && local.version && e.version && local.version !== e.version) return { texto: 'Versión nueva', clase: 'acento' };
    if (local?.ejecutable) return { texto: 'Instalado', clase: 'bien' };
    if (local) return { texto: 'Falta su programa', clase: 'aviso' };
    return { texto: 'Sin instalar', clase: 'tenue' };
  }

  return (
    <>
      <div className="fila entre final">
        <div className="col" style={{ gap: 4 }}>
          <h1>Emuladores</h1>
          <span className="tenue">Instálalos con un clic y aprende a configurarlos: la guía la puede mejorar cualquiera del grupo. La BIOS y el firmware los pone cada uno desde su consola.</span>
        </div>
        {colaborador && (
          <div className="fila">
            <button className="boton primario" onClick={() => setEditando('nuevo')}>
              Añadir emulador
            </button>
            <button
              className="boton"
              disabled={comprobando}
              onClick={() =>
                hacer(async () => {
                  setComprobando(true);
                  try {
                    qc.setQueryData(['emuladores'], await servicio.comprobarEmuladores());
                  } finally {
                    setComprobando(false);
                  }
                })
              }
            >
              {comprobando ? 'Comprobando…' : 'Buscar versiones nuevas'}
            </button>
          </div>
        )}
      </div>
      {editando === 'nuevo' && (
        <FormEmulador
          cerrar={() => setEditando(null)}
          guardar={async (d) => {
            const nuevo = await servicio.crearEmulador(d);
            await recargar();
            setEditando(null);
            setElegido(nuevo.id);
          }}
        />
      )}
      {!enTauri && <div className="aviso-caja">Instalar emuladores solo funciona en la app instalada.</div>}
      {error && <div className="error-caja">{error}</div>}
      {emuladores.isLoading && <Cargando />}
      {emuladores.error && <Fallo error={emuladores.error} reintentar={() => emuladores.refetch()} />}

      {!!emuladores.data?.length && (
        <div className="emuladores">
          <aside className="col" style={{ gap: 8 }}>
            <label className="buscador" style={{ height: 40 }}>
              <Icono n="buscar" t={16} />
              <input type="search" placeholder="Buscar emulador o consola" aria-label="Buscar emulador" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
            </label>
            <nav className="col indice-guias" aria-label="Emuladores">
              {visibles.map((e) => {
                const st = estado(e);
                return (
                  <button key={e.id} className={`opcion-guia${e.id === elegido ? ' activa' : ''}`} aria-current={e.id === elegido ? 'true' : undefined} onClick={() => setElegido(e.id)}>
                    <span className="col" style={{ gap: 2, minWidth: 0 }}>
                      <b>{e.nombre}</b>
                      <span className="pequeno tenue recorte">{nombresConsolas(e) || 'Varias consolas'}</span>
                    </span>
                    <span className={`pequeno estado-emulador ${st.clase}`}>{st.texto}</span>
                  </button>
                );
              })}
              {buscar.trim() && !visibles.length && <span className="tenue pequeno">Ningún emulador coincide con «{buscar.trim()}».</span>}
            </nav>
          </aside>
          {actual && (
            <section className="col" style={{ gap: 14, minWidth: 0 }}>
              {(() => {
                const e = actual;
                const local = locales.data?.emuladores.find((l) => l.id === e.id);
                const t = lista.find((x) => x.id === `emulador-${e.id}`);
                const instalando = t && t.estado === 'en_curso';
                const descarga = e.descargas.find((x) => x.sistema === app.sistema);
                const soportado = e.sistemas.includes(app.sistema);
                const hayNueva = local?.version && e.version && local.version !== e.version;
                return (
                  <Fragment key={e.id}>
                    <div className="elemento ficha-emulador" style={{ alignItems: 'flex-start' }}>
                      <div className="crece">
                        <div className="fila" style={{ gap: 10 }}>
                          <h2>{e.nombre}</h2>
                          {local?.ejecutable ? (
                            <span className="pequeno bien">Instalado{local.version ? ` · ${local.version}` : ''}</span>
                          ) : local ? (
                            <span className="pequeno aviso">Falta indicar su programa</span>
                          ) : (
                            <span className="pequeno tenue">Sin instalar</span>
                          )}
                          {e.propio && <span className="chip-consola">Añadido por el grupo</span>}
                          {hayNueva && <span className="pequeno" style={{ color: 'var(--acento-claro)' }}>Hay versión nueva{versionLegible(e.version) ? `: ${versionLegible(e.version)}` : ''}</span>}
                        </div>
                        <span className="pequeno tenue">
                          {nombresConsolas(e) || 'Varias consolas'}
                          {versionLegible(e.version) ? ` · última versión ${versionLegible(e.version)}` : ''}
                          {e.publicada_en ? ` (${haceCuanto(e.publicada_en)})` : ''}
                        </span>
                        {e.necesita && <span className="pequeno aviso">Necesita: {e.necesita}</span>}
                        {e.nota && <span className="pequeno">{e.nota}</span>}
                        {!soportado && <span className="pequeno tenue">No existe para {SISTEMA[app.sistema]}.</span>}
                        {soportado && !descarga && e.propio && !e.github && (
                          <span className="pequeno tenue">Instálalo desde su web y pulsa «Elegir su programa».</span>
                        )}
                        {soportado && !descarga && !e.version && !(e.propio && !e.github) && (
                          <span className="pequeno tenue">{e.error ? `No se pudo comprobar su última versión (${e.error}).` : 'El servidor aún no ha comprobado su última versión.'} Mientras, puedes instalarlo desde su web e indicar dónde está su programa.</span>
                        )}
                        {soportado && !descarga && !!e.version && (
                          <span className="pequeno tenue">No publica una descarga directa para {SISTEMA[app.sistema]}: instálalo desde su web y luego indica dónde está su programa.</span>
                        )}
                        {t && t.estado !== 'hecha' && t.estado !== 'cancelada' && (
                          <div className="col" style={{ gap: 4, maxWidth: 420 }}>
                            <span className="pequeno">{t.estado === 'error' ? <span className="mal">{t.mensaje}</span> : (t.mensaje ?? `Descargando · ${bytes(t.hechos)} de ${bytes(t.total)}`)}</span>
                            {t.estado !== 'error' && <Progreso hechos={t.hechos} total={t.total} />}
                          </div>
                        )}
                        {t?.estado === 'hecha' && t.resultado?.instalador === true && (
                          <span className="pequeno aviso">Se ha abierto su instalador. Cuando termine, pulsa «Elegir su programa».</span>
                        )}
                      </div>
                      <div className="fila" style={{ flexWrap: 'wrap', justifyContent: 'flex-end', maxWidth: 380 }}>
                        {descarga && (!local?.ejecutable || hayNueva) && (
                          <button className="boton primario" disabled={!enTauri || instalando} onClick={() => instalar(e)}>
                            {instalando ? 'Instalando…' : hayNueva ? 'Actualizar' : `Instalar · ${bytes(descarga.tamano)}`}
                          </button>
                        )}
                        {soportado && enTauri && (
                          <button className="boton" onClick={() => elegirPrograma(e)}>
                            {local?.ejecutable ? 'Cambiar programa' : 'Elegir su programa'}
                          </button>
                        )}
                        {e.web && (
                          <button className="boton texto" onClick={() => (enTauri ? openUrl(e.web) : window.open(e.web, '_blank'))}>
                            Web oficial
                          </button>
                        )}
                        {e.propio && colaborador && (
                          <button className="boton texto" onClick={() => setEditando(e.id)}>
                            Editar
                          </button>
                        )}
                        {e.propio && colaborador && (
                          <button
                            className="boton texto peligro"
                            onClick={async () =>
                              (await confirmar(`¿Quitar ${e.nombre} para todo el grupo? Se quita también de las consolas y juegos que lo usaban.`)) &&
                              hacer(async () => (await servicio.borrarEmulador(e.id), await recargar()))
                            }
                          >
                            Quitar del grupo
                          </button>
                        )}
                        {local && enTauri && (
                          <button className="boton texto peligro" onClick={() => hacer(async () => (await nucleo.quitarEmulador(e.id), qc.invalidateQueries({ queryKey: ['locales'] })))}>
                            Quitar
                          </button>
                        )}
                      </div>
                    </div>
                    {editando === e.id && (
                      <FormEmulador
                        inicial={e}
                        cerrar={() => setEditando(null)}
                        guardar={async (d) => {
                          await servicio.cambiarEmulador(e.id, d);
                          await recargar();
                          setEditando(null);
                        }}
                      />
                    )}
            </Fragment>
                );
              })()}
              <PestanasGuia key={actual.id} emulador={actual.id} nombre={actual.nombre} consejos={consejosDe.get(actual.id) ?? 0} />
            </section>
          )}
        </div>
      )}
      {enTauri && <PartidasEmuladores nombres={Object.fromEntries(emuladores.data?.map((e) => [e.id, e.nombre]) ?? [])} />}
    </>
  );
}

/** Guía y consejos del grupo del emulador elegido, en dos pestañas. */
function PestanasGuia({ emulador, nombre, consejos }: { emulador: string; nombre: string; consejos: number }) {
  const [pestana, setPestana] = useState<'guia' | 'consejos'>('guia');
  const datos = useQuery({ queryKey: ['guia', emulador], queryFn: () => servicio.guia(emulador) });
  const n = datos.data?.consejos.length ?? consejos;
  return (
    <>
      <div className="chips" role="tablist" aria-label={`Guía de ${nombre}`}>
        <button role="tab" aria-selected={pestana === 'guia'} className={`chip${pestana === 'guia' ? ' activa' : ''}`} onClick={() => setPestana('guia')}>
          Guía
        </button>
        <button role="tab" aria-selected={pestana === 'consejos'} className={`chip${pestana === 'consejos' ? ' activa' : ''}`} onClick={() => setPestana('consejos')}>
          Consejos del grupo{n ? ` (${n})` : ''}
        </button>
      </div>
      {datos.isLoading && <Cargando />}
      {datos.error && <Fallo error={datos.error} reintentar={() => datos.refetch()} />}
      {datos.data && pestana === 'guia' && <TextoGuia emulador={emulador} nombre={nombre} guia={datos.data} />}
      {datos.data && pestana === 'consejos' && <Consejos emulador={emulador} consejos={datos.data.consejos} tipos={datos.data.tipos} />}
    </>
  );
}

const sinAcentos = (t: string) =>
  t
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/** Emuladores cuyo nombre, id o consolas contienen todas las palabras buscadas. */
export function filtrarEmuladores(lista: Emulador[], texto: string, consolasDe: (e: Emulador) => string): Emulador[] {
  const palabras = sinAcentos(texto).split(/\s+/).filter(Boolean);
  if (!palabras.length) return lista;
  return lista.filter((e) => {
    const donde = sinAcentos(`${e.nombre} ${e.id} ${e.consolas.join(' ')} ${consolasDe(e)}`);
    return palabras.every((p) => donde.includes(p));
  });
}

/** Comprueba lo que se puede comprobar antes de mandarlo al servidor. */
export function validarEmulador(d: DatosEmulador): string | null {
  if (!d.nombre.trim()) return 'Ponle un nombre.';
  if (!d.sistemas.length) return 'Marca al menos un sistema.';
  if (d.web && !/^https?:\/\//.test(d.web)) return 'La web tiene que empezar por http:// o https://';
  if (d.github && !/^(https?:\/\/github\.com\/)?[\w.-]+\/[\w.-]+\/?$/.test(d.github))
    return 'GitHub tiene que ser usuario/repositorio, por ejemplo mgba-emu/mgba.';
  if (d.argumentos && !d.argumentos.includes('{juego}')) return 'Los argumentos tienen que llevar {juego} donde va el juego.';
  return null;
}

function FormEmulador({ inicial, guardar, cerrar }: { inicial?: Emulador; guardar: (d: DatosEmulador) => Promise<void>; cerrar: () => void }) {
  const consolas = useConsolas();
  const [nombre, setNombre] = useState(inicial?.nombre ?? '');
  const [web, setWeb] = useState(inicial?.web ?? '');
  const [github, setGithub] = useState(inicial?.github ?? '');
  const [sistemas, setSistemas] = useState<string[]>(inicial?.sistemas ?? ['windows', 'linux', 'macos']);
  const [argumentos, setArgumentos] = useState(inicial?.argumentos ?? '');
  const [nota, setNota] = useState(inicial?.nota ?? '');
  const [elegidas, setElegidas] = useState<string[]>(inicial?.consolas ?? []);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const lista = Object.entries(consolas.data ?? {}).sort((a, b) => a[1].nombre.localeCompare(b[1].nombre));
  const alternar = <T,>(v: T[], x: T) => (v.includes(x) ? v.filter((y) => y !== x) : [...v, x]);

  async function enviar() {
    const d: DatosEmulador = {
      nombre: nombre.trim(),
      web: web.trim() || null,
      github: github.trim() || null,
      sistemas,
      argumentos: argumentos.trim() || null,
      nota: nota.trim() || null,
      consolas: elegidas,
    };
    inicial && !d.github ? (({ github: _g, ...resto }) => resto as DatosEmulador)(d) : d;
    const fallo = validarEmulador(d);
    if (fallo) return setError(fallo);
    setError(null);
    setOcupado(true);
    try {
      await guardar(d);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <section className="tarjeta col" style={{ gap: 10 }}>
      <h2>{inicial ? `Editar ${inicial.nombre}` : 'Añadir un emulador'}</h2>
      <span className="tenue pequeno">
        Para emuladores que no están en la lista. Lo verá todo el grupo; luego cada uno lo instala desde su web y pulsa «Elegir su programa». Si publica en
        GitHub, la app avisa de versiones nuevas y lo puede descargar sola.
      </span>
      <div className="fila" style={{ flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <label className="campo crece" style={{ minWidth: 200 }}>
          <span>Nombre</span>
          <input className="entrada" value={nombre} maxLength={60} placeholder="por ejemplo, Mesen" onChange={(e) => setNombre(e.target.value)} />
        </label>
        <label className="campo crece" style={{ minWidth: 240 }}>
          <span>Web oficial</span>
          <input className="entrada" value={web} maxLength={300} placeholder="https://…" onChange={(e) => setWeb(e.target.value)} />
        </label>
        <label className="campo crece" style={{ minWidth: 200 }}>
          <span>GitHub (opcional)</span>
          <input
            className="entrada"
            value={github}
            maxLength={200}
            placeholder="usuario/repositorio"
            onChange={(e) => setGithub(e.target.value)}
          />
        </label>
      </div>
      <div className="col" style={{ gap: 6 }}>
        <span className="pequeno tenue">Sistemas</span>
        <div className="chips">
          {Object.entries(SISTEMA).map(([id, texto]) => (
            <button
              key={id}
              type="button"
              className={`chip${sistemas.includes(id) ? ' activa' : ''}`}
              aria-pressed={sistemas.includes(id)}
              onClick={() => setSistemas(alternar(sistemas, id))}
            >
              {texto}
            </button>
          ))}
        </div>
      </div>
      <div className="col" style={{ gap: 6 }}>
        <span className="pequeno tenue">Consolas que abre (se añade a su lista de emuladores, detrás del recomendado)</span>
        <div className="chips">
          {lista.map(([slug, c]) => (
            <button
              key={slug}
              type="button"
              className={`chip${elegidas.includes(slug) ? ' activa' : ''}`}
              aria-pressed={elegidas.includes(slug)}
              onClick={() => setElegidas(alternar(elegidas, slug))}
            >
              {c.nombre}
            </button>
          ))}
        </div>
      </div>
      <label className="campo">
        <span>Cómo se abre un juego (opcional)</span>
        <input className="entrada" value={argumentos} maxLength={300} placeholder="{juego}" onChange={(e) => setArgumentos(e.target.value)} />
        <span className="pequeno tenue">
          Lo que va detrás del programa. {'{juego}'} es el archivo del juego, por ejemplo «--fullscreen {'{juego}'}». Vacío: solo el juego.
        </span>
      </label>
      <label className="campo">
        <span>Nota para el grupo (opcional)</span>
        <input className="entrada" value={nota} maxLength={1000} placeholder="Qué instalar, qué ajustes usar…" onChange={(e) => setNota(e.target.value)} />
      </label>
      {error && <div className="error-caja">{error}</div>}
      <div className="fila">
        <button className="boton primario" disabled={ocupado} onClick={enviar}>
          {ocupado ? 'Guardando…' : inicial ? 'Guardar' : 'Añadir'}
        </button>
        <button className="boton texto" onClick={cerrar}>
          Cancelar
        </button>
      </div>
    </section>
  );
}

/** Versión para enseñar: sin hashes larguísimos (build-33afa21…) ni «latest». */
export function versionLegible(v: string | null | undefined): string {
  if (!v) return '';
  const t = v.trim();
  if (/^(latest|nightly|continuous|preview)$/i.test(t)) return '';
  const hash = t.match(/^(?:build-|v)?([0-9a-f]{12,40})$/i);
  if (hash) return hash[1].slice(0, 7);
  return t.length > 24 ? `${t.slice(0, 24)}…` : t;
}
