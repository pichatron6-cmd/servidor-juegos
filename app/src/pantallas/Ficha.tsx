import { revealItemInDir } from '@tauri-apps/plugin-opener';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import * as nucleo from '../api/nucleo.ts';
import { enTauri } from '../api/plataforma.ts';
import * as romm from '../api/romm.ts';
import * as servicio from '../api/servicio.ts';
import { AJUSTE_POR_DEFECTO, Avatar, Cargando, Fallo, Icono, Imagen, Portada, Progreso, usePortadas } from '../componentes/piezas.tsx';
import { emuladorPreferido, useApp, useCola, useConsolas, useEmuladores, useEtiquetas, useLocales } from '../estado/contexto.tsx';
import { bytes, colorDe, haceCuanto } from '../util/formato.ts';
import { PartidasJuego } from '../componentes/PartidasJuego.tsx';
import { useFondo } from '../componentes/Fondo.tsx';
import { EditarDatos } from './Subir.tsx';
import { confirmar } from '../util/confirmar.ts';

export function Ficha({ romId }: { romId: number }) {
  const { atras, puedeAtras, ir, yo } = useApp();
  const qc = useQueryClient();
  const rom = useQuery({ queryKey: ['rom', romId], queryFn: () => romm.rom(romId) });
  // Fondo: una captura del juego (o su portada), como en la ficha de una consola.
  useFondo({ imagen: rom.data?.merged_screenshots?.[0] ?? rom.data?.path_cover_large ?? null, color: rom.data ? colorDe(rom.data.fs_name) : undefined });
  const ficha = useQuery({ queryKey: ['ficha', romId], queryFn: () => servicio.ficha(romId) });
  const etiquetas = useEtiquetas();
  const consolas = useConsolas();
  const emuladores = useEmuladores();
  const locales = useLocales();
  const { lista } = useCola();
  const [editando, setEditando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [partidas, setPartidas] = useState<nucleo.AntesDeJugar | null>(null);
  const [nota, setNota] = useState('');
  const [elegido, setElegido] = useState<string | null>(null);
  const [ajustando, setAjustando] = useState(false);
  const [borrando, setBorrando] = useState(false);

  if (rom.isLoading) return <Cargando />;
  if (rom.error || !rom.data) return <Fallo error={rom.error ?? 'No existe ese juego'} reintentar={() => rom.refetch()} />;
  const r = rom.data;
  const titulo = romm.tituloRom(r);

  if (editando) {
    return (
      <EditarDatos
        rom={r}
        alTerminar={() => {
          setEditando(false);
          qc.invalidateQueries({ queryKey: ['rom', romId] });
          qc.invalidateQueries({ queryKey: ['ficha', romId] });
        }}
      />
    );
  }

  const consola = consolas.data?.[r.platform_slug];
  // Para este juego: el que elija aquí, el que el grupo apuntó para el juego, o el preferido de la consola.
  const opcionesEmu = [...new Set([ficha.data?.info?.emulador, ...(consola?.emuladores ?? [])].filter((x): x is string => !!x))];
  const idEmu = elegido ?? ficha.data?.info?.emulador ?? emuladorPreferido(r.platform_slug, consola?.emuladores ?? []);
  const emu = emuladores.data?.find((e) => e.id === idEmu) ?? null;
  const emuLocal = locales.data?.emuladores.find((e) => e.id === idEmu) ?? null;
  const local = locales.data?.juegos.find((j) => j.rom_id === romId) ?? null;
  const descarga = lista.find((t) => t.id === `descarga-${romId}`);
  const descargando = descarga && (descarga.estado === 'en_curso' || descarga.estado === 'pausada');
  const esPC = r.platform_slug === 'win';
  const marcadas = new Set(ficha.data?.etiquetas.map((e) => e.id) ?? []);

  async function hacer(f: () => Promise<unknown>) {
    setError(null);
    try {
      await f();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  // Borrar del servidor para todo el grupo (no toca la copia de este PC).
  async function borrarDelServidor() {
    const texto =
      `¿Borrar «${titulo}» del servidor para todo el grupo?\n\n` +
      'Se borran el archivo del juego, su ficha, la portada, las etiquetas, las notas, las partidas subidas para este juego y lo que salía en Novedades. No se puede deshacer.' +
      (local ? '\n\nLa copia que tienes en este PC no se toca.' : '');
    if (!(await confirmar(texto))) return;
    setBorrando(true);
    await hacer(async () => {
      await servicio.borrarJuego(r.id);
      if (puedeAtras) atras();
      else ir({ p: 'catalogo', plataforma: r.platform_id });
      qc.removeQueries({ queryKey: ['rom', romId] });
      qc.removeQueries({ queryKey: ['ficha', romId] });
      qc.invalidateQueries();
    });
    setBorrando(false);
  }

  // Antes de abrir el emulador se traen las partidas del servidor si son más nuevas.
  async function jugar(forma: 'normal' | 'servidor' | 'local' = 'normal') {
    setPartidas(null);
    await hacer(async () => {
      if (esPC || !idEmu) return nucleo.jugar(r.id, null);
      if (forma === 'servidor') await nucleo.partidasBajar(idEmu);
      if (forma === 'local') await nucleo.partidasSubir(idEmu, true);
      if (forma === 'normal') {
        const a = await nucleo.partidasAntesDeJugar(idEmu);
        if (a.estado === 'conflicto') return setPartidas(a);
        if (a.estado === 'bajadas' || a.estado === 'sin_conexion') setPartidas(a);
      }
      await nucleo.jugar(r.id, idEmu, emu?.argumentos);
    });
  }

  const descargar = () =>
    hacer(() =>
      nucleo.descargarJuego({ rom_id: r.id, archivo: r.fs_name, nombre: titulo, consola: r.platform_slug, varios: r.has_multiple_files, tamano: r.fs_size_bytes }),
    );

  const alternarEtiqueta = (id: number) =>
    hacer(async () => {
      const nuevas = marcadas.has(id) ? [...marcadas].filter((x) => x !== id) : [...marcadas, id];
      await servicio.ponerEtiquetas(romId, nuevas);
      await qc.invalidateQueries({ queryKey: ['ficha', romId] });
    });

  const enviarNota = () =>
    hacer(async () => {
      if (!nota.trim()) return;
      await servicio.crearNota(romId, nota.trim());
      setNota('');
      await qc.invalidateQueries({ queryKey: ['ficha', romId] });
    });

  const anio = romm.anio(r);
  return (
    <>
      {puedeAtras && (
        <button className="boton texto" style={{ alignSelf: 'flex-start' }} onClick={atras}>
          <Icono n="atras" t={16} /> Volver a {r.platform_display_name}
        </button>
      )}
      <div className="ficha">
        <div className="col" style={{ gap: 10 }}>
          {ajustando ? (
            <AjustarPortada rom={r} alTerminar={() => setAjustando(false)} />
          ) : (
            <>
              <Portada rom={r} grande />
              {servicio.puede(yo, 'editor') && (r.path_cover_large || r.path_cover_small) && (
                <button className="boton" onClick={() => setAjustando(true)}>
                  Ajustar portada
                </button>
              )}
            </>
          )}
        </div>
        <div className="col" style={{ gap: 18 }}>
          <div className="col" style={{ gap: 10 }}>
            <h1>{titulo}</h1>
            <div className="datos">
              <span className="dato">{r.platform_display_name}</span>
              {anio && <span className="dato">{anio}</span>}
              {r.metadatum?.genres?.slice(0, 2).map((g) => (
                <span key={g} className="dato">
                  {g}
                </span>
              ))}
              {r.regions?.map((g) => (
                <span key={g} className="dato">
                  {g}
                </span>
              ))}
              <span className="dato">{bytes(r.fs_size_bytes)}</span>
              {ficha.data?.info?.subido_por && <span className="dato">Subido por {ficha.data.info.subido_por}</span>}
            </div>
            {r.summary && <p style={{ margin: 0, color: 'var(--texto-2)', maxWidth: 760 }}>{r.summary}</p>}
          </div>

          <div className="fila" style={{ flexWrap: 'wrap' }}>
            {!local && !descargando && (
              <button className="boton primario grande" onClick={descargar} disabled={!enTauri} title={enTauri ? undefined : 'Solo en la app instalada'}>
                <Icono n="descargas" /> Descargar · {bytes(r.fs_size_bytes)}
              </button>
            )}
            {descargando && descarga && (
              <div className="tarjeta col" style={{ minWidth: 340, padding: 14 }}>
                <span className="pequeno">
                  {descarga.estado === 'pausada' ? 'En pausa' : descarga.mensaje ?? 'Descargando'} · {bytes(descarga.hechos)} de {bytes(descarga.total)}
                </span>
                <Progreso hechos={descarga.hechos} total={descarga.total} />
                <div className="fila">
                  {descarga.estado === 'pausada' ? (
                    <button className="boton" onClick={() => hacer(() => nucleo.reanudar(descarga.id))}>
                      Reanudar
                    </button>
                  ) : (
                    <button className="boton" onClick={() => hacer(() => nucleo.pausar(descarga.id))}>
                      Pausar
                    </button>
                  )}
                  <button className="boton peligro" onClick={() => hacer(() => nucleo.cancelar(descarga.id))}>
                    Cancelar
                  </button>
                </div>
              </div>
            )}
            {local && (
              <button
                className="boton primario grande"
                onClick={() => jugar()}
                disabled={!esPC && !emuLocal?.ejecutable}
                title={!esPC && !emuLocal?.ejecutable ? 'Instala antes el emulador' : undefined}
              >
                <Icono n="jugar" /> {esPC ? 'Abrir la carpeta del juego' : `Jugar con ${emu?.nombre ?? idEmu ?? 'el emulador'}`}
              </button>
            )}
            {local && !esPC && opcionesEmu.length > 1 && (
              <select className="entrada" style={{ width: 200, height: 40 }} aria-label="Elegir emulador" value={idEmu ?? ''} onChange={(e) => setElegido(e.target.value)}>
                {opcionesEmu.map((id) => (
                  <option key={id} value={id}>
                    {emuladores.data?.find((x) => x.id === id)?.nombre ?? id}
                    {id === ficha.data?.info?.emulador ? ' (el del juego)' : id === consola?.emuladores[0] ? ' (recomendado)' : ''}
                  </option>
                ))}
              </select>
            )}
            {local && !esPC && (
              <button className="boton" onClick={() => hacer(() => revealItemInDir(local.ruta))}>
                <Icono n="carpeta" /> Ver en la carpeta
              </button>
            )}
            {local && (
              <button className="boton peligro" onClick={() => hacer(async () => (await nucleo.borrarJuegoLocal(r.id), qc.invalidateQueries({ queryKey: ['locales'] })))}>
                Borrar de este PC
              </button>
            )}
            {yo.nivel !== 'lector' && (
              <button className="boton" onClick={() => setEditando(true)}>
                Editar datos
              </button>
            )}
            {servicio.puede(yo, 'colaborador') && (
              <button className="boton texto" onClick={() => hacer(async () => (await servicio.destacar(r.id, ''), qc.invalidateQueries({ queryKey: ['novedades'] })))}>
                Destacar esta semana
              </button>
            )}
            {servicio.puedeBorrarJuego(yo, ficha.data?.info?.subido_por) && (
              <button className="boton texto peligro" onClick={borrarDelServidor} disabled={borrando}>
                {borrando ? 'Borrando…' : 'Borrar del servidor'}
              </button>
            )}
          </div>
          {local && !esPC && !emuLocal?.ejecutable && (
            <div className="aviso-caja">
              Para jugar falta instalar {emu?.nombre ?? 'su emulador'}.{' '}
              <a href="#" onClick={(e) => (e.preventDefault(), ir({ p: 'emuladores' }))}>
                Ir a Emuladores
              </a>
            </div>
          )}
          {error && <div className="error-caja">{error}</div>}
          {partidas?.estado === 'bajadas' && (
            <div className="aviso-caja">
              Traídas tus partidas del servidor{partidas.servidor?.equipo ? ` (guardadas en ${partidas.servidor.equipo} ${haceCuanto(partidas.servidor.creada_en)})` : ''}. Al cerrar el emulador se suben solas.
            </div>
          )}
          {partidas?.estado === 'sin_conexion' && <div className="aviso-caja">No se pudo mirar si hay partidas más nuevas en el servidor: {partidas.mensaje}</div>}
          {partidas?.estado === 'conflicto' && (
            <div className="aviso-caja col" style={{ gap: 10 }}>
              <span>
                Has jugado en este PC y en otro{partidas.servidor?.equipo ? ` (${partidas.servidor.equipo}, ${haceCuanto(partidas.servidor.creada_en)})` : ''} sin sincronizar. ¿Con qué partidas sigues? Las otras no se pierden: quedan como copia.
              </span>
              <div className="fila">
                <button className="boton primario" onClick={() => jugar('servidor')}>
                  Las del servidor
                </button>
                <button className="boton" onClick={() => jugar('local')}>
                  Las de este PC
                </button>
                <button className="boton texto" onClick={() => setPartidas(null)}>
                  Ahora no
                </button>
              </div>
            </div>
          )}

          <div className="tres">
            <div className="mini">
              <span className="etq">Emulador recomendado</span>
              <b>{esPC ? 'Ninguno' : (emu?.nombre ?? 'Sin definir')}</b>
              <span className={`pequeno ${emuLocal?.ejecutable ? 'bien' : 'aviso'}`}>
                {esPC ? 'Es un juego de PC' : emuLocal?.ejecutable ? 'Instalado en este PC' : 'Sin instalar en este PC'}
              </span>
            </div>
            <div className="mini">
              <span className="etq">BIOS</span>
              <b>{consola?.bios ? 'Hace falta' : 'No hace falta'}</b>
              <span className="pequeno tenue">{consola?.bios ? (emu?.necesita ?? 'La de tu consola') : 'El emulador funciona solo'}</span>
            </div>
            <div className="mini">
              <span className="etq">Ajustes que funcionan</span>
              <span className="pequeno" style={{ color: 'var(--texto-2)', whiteSpace: 'pre-wrap' }}>
                {ficha.data?.info?.ajustes || 'Nadie ha apuntado ajustes todavía'}
              </span>
            </div>
          </div>

          {!!etiquetas.data?.etiquetas.length && (
            <div className="col" style={{ gap: 10 }}>
              <h3>Etiquetas del grupo</h3>
              <div className="chips">
                {etiquetas.data.etiquetas.map((t) => (
                  <button key={t.id} className={`chip${marcadas.has(t.id) ? ' activa' : ''}`} aria-pressed={marcadas.has(t.id)} onClick={() => alternarEtiqueta(t.id)}>
                    {marcadas.has(t.id) && <Icono n="ok" t={14} />}
                    {t.nombre}
                  </button>
                ))}
              </div>
            </div>
          )}

          {!!r.merged_screenshots?.length && (
            <div className="col" style={{ gap: 10 }}>
              <h3>Capturas</h3>
              <div className="capturas">
                {r.merged_screenshots.slice(0, 6).map((s) => (
                  <Imagen key={s} ruta={s} alt={`Captura de ${titulo}`} />
                ))}
              </div>
            </div>
          )}

          <PartidasJuego romId={r.id} />

          <div className="col" style={{ gap: 6 }}>
            <h3>Notas del grupo</h3>
            {ficha.data?.notas.length === 0 && <span className="tenue pequeno">Nadie ha dejado notas. Cuenta qué tal va, qué versión es o qué ajustes usas.</span>}
            {ficha.data?.notas.map((n) => (
              <div key={n.id} className="nota">
                <Avatar nombre={n.autor} />
                <div className="col" style={{ gap: 2, flex: 1 }}>
                  <span className="pequeno tenue">
                    <b style={{ color: 'var(--texto)' }}>{n.autor}</b> · {haceCuanto(n.creada_en)}
                  </span>
                  <span style={{ whiteSpace: 'pre-wrap' }}>{n.texto}</span>
                </div>
                {(n.autor === yo.nombre || yo.nivel === 'admin') && (
                  <button
                    className="boton texto"
                    aria-label="Borrar nota"
                    onClick={() => hacer(async () => (await servicio.borrarNota(n.id), qc.invalidateQueries({ queryKey: ['ficha', romId] })))}
                  >
                    <Icono n="cerrar" t={14} />
                  </button>
                )}
              </div>
            ))}
            <div className="fila" style={{ marginTop: 8, alignItems: 'flex-start' }}>
              <textarea className="entrada" style={{ minHeight: 44 }} placeholder="Añade una nota para el grupo" aria-label="Nueva nota" value={nota} onChange={(e) => setNota(e.target.value)} />
              <button className="boton" onClick={enviarNota} disabled={!nota.trim()}>
                Publicar
              </button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

/** Elegir cómo se ve la portada en su recuadro: entera o llenándolo, con zoom y enfoque. */
function AjustarPortada({ rom, alTerminar }: { rom: romm.Rom; alTerminar: () => void }) {
  const qc = useQueryClient();
  const portadas = usePortadas();
  const guardado = portadas.data?.[rom.id];
  const [a, setA] = useState<servicio.AjustePortada>(guardado ?? AJUSTE_POR_DEFECTO);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  async function hacer(f: () => Promise<unknown>) {
    setError(null);
    setGuardando(true);
    try {
      await f();
      await qc.invalidateQueries({ queryKey: ['portadas'] });
      alTerminar();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setGuardando(false);
    }
  }

  const modo = (m: servicio.ModoPortada, titulo: string, texto: string) => (
    <button className={`opcion-portada${a.modo === m ? ' elegida' : ''}`} aria-pressed={a.modo === m} onClick={() => setA({ ...a, modo: m })}>
      <b>{titulo}</b>
      <span className="pequeno tenue">{texto}</span>
    </button>
  );

  return (
    <div className="col ajustar-portada" style={{ gap: 12 }}>
      <Portada rom={rom} grande ajuste={a} />
      {modo('encajar', 'Encajar entera', 'Se ve toda la imagen; el hueco se rellena con la misma imagen difuminada.')}
      {modo('rellenar', 'Rellenar el recuadro', 'La imagen ocupa todo el recuadro y se recortan los bordes.')}
      <label className="col" style={{ gap: 4 }}>
        <span className="pequeno tenue">Zoom: {Math.round(a.zoom * 100)} %</span>
        <input type="range" min={1} max={3} step={0.05} value={a.zoom} onChange={(e) => setA({ ...a, zoom: Number(e.target.value) })} />
      </label>
      <label className="col" style={{ gap: 4 }}>
        <span className="pequeno tenue">Izquierda · derecha</span>
        <input type="range" min={0} max={100} step={1} value={a.x} onChange={(e) => setA({ ...a, x: Number(e.target.value) })} />
      </label>
      <label className="col" style={{ gap: 4 }}>
        <span className="pequeno tenue">Arriba · abajo</span>
        <input type="range" min={0} max={100} step={1} value={a.y} onChange={(e) => setA({ ...a, y: Number(e.target.value) })} />
      </label>
      <span className="pequeno tenue">Lo verá así todo el grupo, en todas las pantallas.</span>
      {error && <div className="error-caja">{error}</div>}
      <div className="fila" style={{ flexWrap: 'wrap' }}>
        <button className="boton primario" disabled={guardando} onClick={() => hacer(() => servicio.ponerPortada(rom.id, a))}>
          Guardar
        </button>
        <button className="boton texto" disabled={guardando} onClick={alTerminar}>
          Cancelar
        </button>
        {guardado && (
          <button className="boton texto" disabled={guardando} onClick={() => hacer(() => servicio.quitarAjustePortada(rom.id))}>
            Volver al ajuste normal
          </button>
        )}
      </div>
    </div>
  );
}
