// Asistente de subida en cuatro pasos: Archivos, Identificar, Imágenes e
// Información. El archivo se sube en segundo plano (núcleo en Rust, por trozos
// y reanudable) mientras se rellenan los pasos 3 y 4. Al publicar, la app
// espera a que RomM registre el juego y le aplica la coincidencia elegida, la
// portada, las etiquetas del grupo, el emulador, la nota y el aviso de subida.
//
// "Editar datos" de la ficha usa los mismos pasos 2 a 4 sobre un juego que ya existe.
import { open } from '@tauri-apps/plugin-dialog';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as nucleo from '../api/nucleo.ts';
import type { InfoArchivo } from '../api/nucleo.ts';
import { enTauri } from '../api/plataforma.ts';
import * as romm from '../api/romm.ts';
import type { Coincidencia, Rom } from '../api/romm.ts';
import * as servicio from '../api/servicio.ts';
import { NOMBRES_CATEGORIA } from '../api/servicio.ts';
import { Icono, Imagen, Progreso } from '../componentes/piezas.tsx';
import { olvidar, usePersistente } from '../estado/persistente.ts';
import { useApp, useCola, useConsolas, useEmuladores, useEtiquetas, usePlataformas } from '../estado/contexto.tsx';
import { deducir, EXTENSIONES_ACEPTADAS } from '../util/archivos.ts';
import { bytes, porcentaje } from '../util/formato.ts';

type Portada = { tipo: 'url'; url: string; fuente: string } | { tipo: 'archivo'; archivo: File; vista: string } | null;

interface Datos {
  coincidencia: Coincidencia | null;
  portada: Portada;
  titulo: string;
  resumen: string;
  etiquetas: Set<number>;
  emulador: string;
  ajustes: string;
  nota: string;
}

function datosIniciales(rom?: Rom, ficha?: servicio.Ficha): Datos {
  return {
    coincidencia: null,
    portada: null,
    titulo: rom ? romm.tituloRom(rom) : '',
    resumen: rom?.summary ?? '',
    etiquetas: new Set(ficha?.etiquetas.map((e) => e.id) ?? []),
    emulador: ficha?.info?.emulador ?? '',
    ajustes: ficha?.info?.ajustes ?? '',
    nota: '',
  };
}

/** Guarda en RomM y en el servicio todo lo elegido en el asistente. */
async function aplicar(rom: Rom, d: Datos, nuevo: boolean) {
  const cambios: Parameters<typeof romm.actualizarRom>[1] = {};
  if (d.coincidencia) {
    if (d.coincidencia.igdb_id) cambios.igdb_id = d.coincidencia.igdb_id;
    if (d.coincidencia.ss_id) cambios.ss_id = d.coincidencia.ss_id;
    if (d.coincidencia.moby_id) cambios.moby_id = d.coincidencia.moby_id;
  }
  if (d.titulo.trim() && d.titulo.trim() !== romm.tituloRom(rom)) cambios.name = d.titulo.trim();
  if (d.resumen.trim() !== (rom.summary ?? '').trim()) cambios.summary = d.resumen.trim();
  if (d.portada?.tipo === 'url') cambios.url_cover = d.portada.url;
  if (Object.keys(cambios).length || d.portada?.tipo === 'archivo') {
    await romm.actualizarRom(rom.id, cambios, d.portada?.tipo === 'archivo' ? d.portada.archivo : undefined);
  }
  await servicio.ponerEtiquetas(rom.id, [...d.etiquetas]);
  if (d.emulador || d.ajustes) await servicio.ponerEmulador(rom.id, d.emulador || null, d.ajustes.trim() || null);
  if (d.nota.trim()) await servicio.crearNota(rom.id, d.nota.trim());
  if (nuevo) await servicio.marcarSubido(rom.id, d.titulo.trim() || romm.tituloRom(rom), rom.platform_slug);
}

// --------------------------------------------------------------- Subir

/** Prefijo de las claves del asistente de subida en el estado persistente. */
export const BORRADOR = 'subir.';

export function Subir({ plataformaInicial }: { plataformaInicial?: number }) {
  const { ir } = useApp();
  const qc = useQueryClient();
  const plataformas = usePlataformas();
  const { lista } = useCola();
  // Todo lo del asistente vive fuera de la pantalla: si te vas a otra ventana
  // mientras se sube, al volver sigues en el mismo paso con lo que habías puesto.
  const [paso, setPaso] = usePersistente(`${BORRADOR}paso`, 1);
  const [archivo, setArchivo] = usePersistente<InfoArchivo | null>(`${BORRADOR}archivo`, null);
  const [plataforma, setPlataforma] = usePersistente<number | null>(`${BORRADOR}plataforma`, plataformaInicial ?? null);
  const [idSubida, setIdSubida] = usePersistente<string | null>(`${BORRADOR}id`, null);
  const [rom, setRom] = usePersistente<Rom | null>(`${BORRADOR}rom`, null);
  const [buscandoRom, setBuscandoRom] = useState(false);
  const [intento, setIntento] = useState(0);
  const [datos, setDatos] = usePersistente<Datos>(`${BORRADOR}datos`, datosIniciales);
  const [error, setError] = useState<string | null>(null);
  const [publicando, setPublicando] = useState(false);
  const [hecho, setHecho] = usePersistente<Rom | null>(`${BORRADOR}hecho`, null);

  // Al terminar, lo siguiente que se abra en Subir empieza de cero.
  const salirTrasPublicar = (v: Parameters<typeof ir>[0]) => {
    olvidar(BORRADOR);
    ir(v);
  };
  const empezarDeNuevo = () => olvidar(BORRADOR);

  const subida = lista.find((t) => t.id === idSubida) ?? null;
  const plat = plataformas.data?.find((p) => p.id === plataforma) ?? null;
  const deduccion = useMemo(
    () => (archivo ? deducir(archivo.nombre, archivo.tamano, plataformas.data?.map((p) => p.slug), archivo.carpeta ? archivo.consolas : undefined) : null),
    [archivo, plataformas.data],
  );

  // Al elegir archivo: título, región y consola probable.
  useEffect(() => {
    if (!deduccion) return;
    setDatos((d) => ({ ...d, titulo: d.titulo || deduccion.titulo }));
    if (!plataforma) {
      const p = plataformas.data?.find((x) => x.slug === deduccion.consolas[0]);
      if (p) setPlataforma(p.id);
    }
  }, [deduccion]); // eslint-disable-line react-hooks/exhaustive-deps

  // Cuando la subida termina, se busca el juego que ha creado el escaneo de RomM.
  const archivoSubido = subida?.estado === 'hecha' ? String(subida.resultado?.archivo ?? archivo?.nombre ?? '') : null;
  useEffect(() => {
    if (!archivoSubido || !plataforma || rom) return;
    let vivo = true;
    setBuscandoRom(true);
    (async () => {
      for (let i = 0; i < 60 && vivo; i++) {
        const r = await romm.buscarPorArchivo(plataforma, archivoSubido).catch(() => null);
        if (r) {
          if (vivo) setRom(r);
          break;
        }
        await new Promise((res) => setTimeout(res, 5000));
      }
      if (vivo) setBuscandoRom(false);
    })();
    return () => {
      vivo = false;
    };
  }, [archivoSubido, plataforma, rom, intento]);

  // Arrastrar y soltar desde el explorador (Tauri da la ruta del archivo).
  useEffect(() => {
    if (!enTauri || paso !== 1 || idSubida) return;
    let quitar: (() => void) | undefined;
    getCurrentWebview()
      .onDragDropEvent((e) => {
        if (e.payload.type === 'drop' && e.payload.paths[0]) elegirRuta(e.payload.paths[0]);
      })
      .then((u) => (quitar = u));
    return () => quitar?.();
  }, [paso, idSubida]); // eslint-disable-line react-hooks/exhaustive-deps

  async function elegirRuta(ruta: string) {
    setError(null);
    try {
      const info = await nucleo.infoArchivo(ruta);
      setArchivo(info);
      setDatos(datosIniciales());
      setRom(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function elegir() {
    const r = await open({ multiple: false, title: 'Elige el juego', filters: [{ name: 'Juegos', extensions: EXTENSIONES_ACEPTADAS }, { name: 'Todos', extensions: ['*'] }] });
    if (typeof r === 'string') elegirRuta(r);
  }

  async function elegirCarpeta() {
    const r = await open({ directory: true, multiple: false, title: 'Elige la carpeta del juego' });
    if (typeof r === 'string') elegirRuta(r);
  }

  async function empezar() {
    if (!archivo || !plat) return;
    setError(null);
    try {
      setIdSubida(await nucleo.subirJuego({ ruta: archivo.ruta, platform_id: plat.id, consola: plat.slug, carpeta_consola: plat.fs_slug }));
      setPaso(2);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function publicar() {
    if (!rom) return;
    setPublicando(true);
    setError(null);
    try {
      await aplicar(rom, datos, true);
      qc.invalidateQueries();
      setHecho(rom);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setPublicando(false);
    }
  }

  if (hecho) {
    return (
      <div className="col" style={{ gap: 18, alignItems: 'flex-start' }}>
        <h1>¡Publicado!</h1>
        <p className="tenue" style={{ margin: 0 }}>
          {datos.titulo || romm.tituloRom(hecho)} ya está en el catálogo de {plat ? romm.nombrePlataforma(plat) : 'su consola'} y sale en Novedades.
        </p>
        <div className="fila">
          <button className="boton primario" onClick={() => salirTrasPublicar({ p: 'ficha', rom: hecho.id })}>
            Ver la ficha
          </button>
          <button className="boton" onClick={empezarDeNuevo}>
            Subir otro juego
          </button>
          <button className="boton texto" onClick={() => salirTrasPublicar({ p: 'novedades' })}>
            Ir a Novedades
          </button>
        </div>
      </div>
    );
  }

  const enCurso = subida && subida.estado !== 'hecha';
  return (
    <>
      <div className="col" style={{ gap: 4 }}>
        <h1>Subir juego</h1>
        <span className="tenue">Solo copias de juegos que tengas tú. Las BIOS no se suben aquí.</span>
      </div>
      {(archivo || idSubida) && !enCurso && (
        <div className="fila" style={{ justifyContent: 'flex-end', marginTop: -8 }}>
          <button className="boton texto" onClick={empezarDeNuevo}>
            {idSubida ? 'Dejar este juego y subir otro' : 'Empezar de nuevo'}
          </button>
        </div>
      )}
      <Pasos actual={paso} ir={setPaso} desde={1} bloqueados={idSubida ? [1] : [2, 3, 4].filter(() => !idSubida)} />

      {subida && (
        <div className="tarjeta col" style={{ gap: 8, padding: 14 }}>
          <div className="fila entre pequeno">
            <span>
              <b>{subida.titulo}</b> · {bytes(subida.total)}
            </span>
            <span className="tenue">
              {subida.estado === 'hecha'
                ? rom
                  ? 'Subido y registrado en la biblioteca'
                  : buscandoRom
                    ? 'Subido. Esperando a que el servidor lo registre…'
                    : 'Subido, pero el servidor aún no lo ha registrado.'
                : subida.estado === 'pausada'
                  ? `En pausa · ${porcentaje(subida.hechos, subida.total)} %`
                  : subida.estado === 'error'
                    ? 'Error'
                    : (subida.mensaje ?? `${porcentaje(subida.hechos, subida.total)} % · se reanuda sola si se corta`)}
            </span>
          </div>
          <Progreso hechos={subida.hechos} total={subida.total} hecha={subida.estado === 'hecha'} />
          {subida.estado === 'error' && <div className="error-caja">{subida.mensaje}</div>}
          {enCurso && (
            <div className="fila">
              {subida.estado === 'en_curso' && (
                <button className="boton" onClick={() => nucleo.pausar(subida.id)}>
                  Pausar
                </button>
              )}
              {(subida.estado === 'pausada' || subida.estado === 'error') && (
                <button className="boton" onClick={() => nucleo.reanudar(subida.id)}>
                  Reanudar
                </button>
              )}
            </div>
          )}
          {subida.estado === 'hecha' && !rom && !buscandoRom && (
            <div className="aviso-caja fila entre">
              <span>El servidor revisa la carpeta cada pocos minutos. Si tarda, puede que haga falta pulsar Escanear en RomM.</span>
              <button className="boton" onClick={() => setIntento((n) => n + 1)}>
                Buscar otra vez
              </button>
            </div>
          )}
        </div>
      )}

      {paso === 1 && (
        <div className="col" style={{ gap: 16 }}>
          {!archivo && (
            <div className="soltar">
              <Icono n="subir" t={32} />
              <b style={{ fontSize: 16 }}>Arrastra aquí el juego</b>
              <span className="tenue">ISO, CHD, CSO, RVZ, PKG o ZIP, o la carpeta entera si el juego es una carpeta (PS3, PC). No hace falta comprimirla.</span>
              <div className="fila">
                <button className="boton primario" onClick={elegir} disabled={!enTauri}>
                  Elegir archivo
                </button>
                <button className="boton" onClick={elegirCarpeta} disabled={!enTauri}>
                  Elegir carpeta
                </button>
              </div>
              {!enTauri && <span className="pequeno aviso">Subir juegos solo funciona en la app instalada.</span>}
            </div>
          )}
          {archivo && (
            <div className="tarjeta col" style={{ gap: 14 }}>
              <div className="fila entre">
                <div className="col" style={{ gap: 2 }}>
                  <b>{archivo.nombre}</b>
                  <span className="pequeno tenue">
                    {archivo.carpeta ? 'Carpeta · ' : ''}
                    {bytes(archivo.tamano)}
                  </span>
                </div>
                {!idSubida && (
                  <button className="boton" onClick={() => setArchivo(null)}>
                    Elegir otro
                  </button>
                )}
              </div>
              <label className="campo" style={{ maxWidth: 360 }}>
                <span>Consola</span>
                <select className="entrada" value={plataforma ?? ''} onChange={(e) => setPlataforma(Number(e.target.value) || null)} disabled={!!idSubida}>
                  <option value="">Elige la consola</option>
                  {plataformas.data?.map((p) => (
                    <option key={p.id} value={p.id}>
                      {romm.nombrePlataforma(p)}
                    </option>
                  ))}
                </select>
              </label>
              {deduccion && (
                <span className="pequeno tenue">
                  Leído del nombre {archivo.carpeta ? 'de la carpeta' : 'del archivo'}: título «{deduccion.titulo}»{deduccion.region ? ` · región ${deduccion.region}` : ''}
                  {deduccion.consolas.length > 0
                    ? archivo.carpeta
                      ? ' · consola detectada por lo que hay dentro'
                      : ' · consola detectada por el tipo y el tamaño del archivo'
                    : ''}
                </span>
              )}
            </div>
          )}
          {error && <div className="error-caja">{error}</div>}
          <div className="pie-asistente">
            <span className="tenue pequeno">Podrás seguir con los pasos siguientes mientras se sube.</span>
            <button className="boton primario" onClick={empezar} disabled={!archivo || !plat || !!idSubida}>
              Empezar la subida
            </button>
          </div>
        </div>
      )}

      {paso > 1 && (
        <PasosDatos
          paso={paso}
          setPaso={setPaso}
          rom={rom}
          slug={plat?.slug}
          datos={datos}
          setDatos={setDatos}
          error={error}
          ocupado={publicando}
          textoFinal={rom ? 'Publicar en la biblioteca' : 'Esperando a que termine la subida…'}
          puedeTerminar={!!rom}
          alTerminar={publicar}
          primerPaso={2}
        />
      )}
    </>
  );
}

// ------------------------------------------------------------ Editar datos

export function EditarDatos({ rom, alTerminar }: { rom: Rom; alTerminar: () => void }) {
  const ficha = useQuery({ queryKey: ['ficha', rom.id], queryFn: () => servicio.ficha(rom.id) });
  const [datos, setDatos] = useState<Datos | null>(null);
  const [paso, setPaso] = useState(2);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const plataformas = usePlataformas();
  const qc = useQueryClient();

  useEffect(() => {
    if (ficha.data && !datos) setDatos(datosIniciales(rom, ficha.data));
  }, [ficha.data, datos, rom]);
  if (!datos) return null;

  const plat = plataformas.data?.find((p) => p.id === rom.platform_id);
  return (
    <>
      <div className="fila entre final">
        <div className="col" style={{ gap: 4 }}>
          <h1>Editar {romm.tituloRom(rom)}</h1>
          <span className="tenue">{plat ? romm.nombrePlataforma(plat) : rom.platform_display_name}</span>
        </div>
        <button className="boton" onClick={alTerminar}>
          Cancelar
        </button>
      </div>
      <Pasos actual={paso} ir={setPaso} desde={2} bloqueados={[]} />
      <PasosDatos
        paso={paso}
        setPaso={setPaso}
        rom={rom}
        slug={rom.platform_slug}
        datos={datos}
        setDatos={(f) => setDatos((d) => (typeof f === 'function' ? f(d!) : f))}
        error={error}
        ocupado={ocupado}
        textoFinal="Guardar cambios"
        puedeTerminar
        primerPaso={2}
        alTerminar={async () => {
          setOcupado(true);
          setError(null);
          try {
            await aplicar(rom, datos, false);
            await qc.invalidateQueries();
            alTerminar();
          } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
          } finally {
            setOcupado(false);
          }
        }}
      />
    </>
  );
}

// ------------------------------------------------------------- Piezas

const NOMBRES_PASOS = ['Archivos', 'Identificar', 'Imágenes', 'Información'];

function Pasos({ actual, ir, desde, bloqueados }: { actual: number; ir: (n: number) => void; desde: number; bloqueados: number[] }) {
  return (
    <div className="pasos" style={desde > 1 ? { gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' } : undefined}>
      {NOMBRES_PASOS.map((nombre, i) => {
        const n = i + 1;
        if (n < desde) return null;
        const hecho = n < actual;
        return (
          <button key={n} className={`paso${n === actual ? ' actual' : hecho ? ' hecho' : ''}`} disabled={bloqueados.includes(n)} onClick={() => ir(n)} aria-current={n === actual ? 'step' : undefined}>
            <span className="num">{hecho ? <Icono n="ok" t={14} /> : n}</span>
            {nombre}
          </button>
        );
      })}
    </div>
  );
}

interface PropsDatos {
  paso: number;
  setPaso: (n: number) => void;
  rom: Rom | null;
  slug: string | undefined;
  datos: Datos;
  setDatos: React.Dispatch<React.SetStateAction<Datos>>;
  error: string | null;
  ocupado: boolean;
  textoFinal: string;
  puedeTerminar: boolean;
  alTerminar: () => void;
  primerPaso: number;
}

function PasosDatos(p: PropsDatos) {
  return (
    <div className="col" style={{ gap: 16 }}>
      {p.paso === 2 && <PasoIdentificar rom={p.rom} datos={p.datos} setDatos={p.setDatos} />}
      {p.paso === 3 && <PasoImagenes rom={p.rom} datos={p.datos} setDatos={p.setDatos} />}
      {p.paso === 4 && <PasoInformacion rom={p.rom} slug={p.slug} datos={p.datos} setDatos={p.setDatos} />}
      {p.error && <div className="error-caja">{p.error}</div>}
      <div className="pie-asistente">
        <button className="boton" onClick={() => p.setPaso(p.paso - 1)} disabled={p.paso <= p.primerPaso}>
          Atrás
        </button>
        <span className="tenue pequeno">Paso {p.paso} de 4</span>
        {p.paso < 4 ? (
          <button className="boton primario" onClick={() => p.setPaso(p.paso + 1)}>
            Siguiente
          </button>
        ) : (
          <button className="boton primario" onClick={p.alTerminar} disabled={!p.puedeTerminar || p.ocupado}>
            {p.ocupado ? 'Guardando…' : p.textoFinal}
          </button>
        )}
      </div>
    </div>
  );
}

/** RomM responde así cuando no tiene claves de IGDB ni de ScreenScraper. */
export function sinProveedores(e: unknown): boolean {
  return /no metadata providers/i.test(e instanceof Error ? e.message : String(e ?? ''));
}

function portadaDe(c: Coincidencia): string {
  return c.igdb_url_cover || c.ss_url_cover || c.moby_url_cover || c.launchbox_url_cover || '';
}

function PasoIdentificar({ rom, datos, setDatos }: { rom: Rom | null; datos: Datos; setDatos: PropsDatos['setDatos'] }) {
  const [termino, setTermino] = useState(datos.titulo);
  const [buscado, setBuscado] = useState(datos.titulo);
  const r = useQuery({
    queryKey: ['coincidencias', rom?.id, buscado],
    queryFn: () => romm.buscarCoincidencias(rom!.id, buscado),
    enabled: !!rom && !!buscado,
    staleTime: 5 * 60_000,
    retry: (n, e) => !sinProveedores(e) && n < 2,
  });

  if (!rom) {
    return (
      <div className="vacio">
        Cuando termine la subida y el servidor registre el juego, aquí saldrán las coincidencias de IGDB y ScreenScraper. Mientras, puedes rellenar los pasos 3 y 4.
      </div>
    );
  }
  return (
    <div className="col" style={{ gap: 12 }}>
      <span className="tenue">
        {r.error && sinProveedores(r.error)
          ? `«${romm.tituloRom(rom)}» ya está en el baúl.`
          : rom.igdb_id || rom.ss_id
            ? `El servidor ya lo ha reconocido como «${romm.tituloRom(rom)}». Si no es ese, elige el correcto:`
            : `Hemos buscado «${buscado}» en IGDB y ScreenScraper. Elige el juego correcto:`}
      </span>
      {r.isLoading && <span className="tenue">Buscando…</span>}
      {r.error &&
        (sinProveedores(r.error) ? (
          <div className="aviso-caja col" style={{ gap: 4 }}>
            <b>El servidor no tiene activada la búsqueda de datos (IGDB, ScreenScraper).</b>
            <span>No pasa nada: el juego ya está subido. Pulsa «Siguiente» y pon tú el nombre, la portada y la información.</span>
            <span className="pequeno tenue">Para activarla, el admin pone las claves de IGDB o ScreenScraper en stack/.env del servidor y reinicia con «docker compose up -d».</span>
          </div>
        ) : (
          <div className="error-caja">{(r.error as Error).message}</div>
        ))}
      {r.data?.length === 0 && <div className="vacio">No hay coincidencias. Prueba con otro nombre o rellena los datos a mano en el paso 4.</div>}
      <div className="lista">
        {r.data?.slice(0, 8).map((c, i) => {
          const elegida = datos.coincidencia === c || (!datos.coincidencia && c.igdb_id != null && c.igdb_id === rom.igdb_id);
          return (
            <button
              key={`${c.igdb_id}-${c.ss_id}-${i}`}
              className={`opcion${elegida ? ' elegida' : ''}`}
              onClick={() => setDatos((d) => ({ ...d, coincidencia: c, titulo: c.name, resumen: c.summary || d.resumen }))}
            >
              {portadaDe(c) ? <img className="mini-portada" src={portadaDe(c)} alt="" /> : <span className="mini-portada" />}
              <div className="col" style={{ gap: 2, flex: 1 }}>
                <b>{c.name}</b>
                <span className="pequeno tenue">
                  {[c.igdb_id && 'IGDB', c.ss_id && 'ScreenScraper', c.moby_id && 'MobyGames'].filter(Boolean).join(' · ')}
                </span>
                {c.summary && <span className="pequeno tenue" style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{c.summary}</span>}
              </div>
              <span className="pequeno" style={{ color: elegida ? 'var(--acento-claro)' : 'var(--tenue)' }}>{elegida ? 'Elegido' : 'Elegir'}</span>
            </button>
          );
        })}
      </div>
      {!(r.error && sinProveedores(r.error)) && (
        <form
          className="fila"
          onSubmit={(e) => {
            e.preventDefault();
            setBuscado(termino.trim());
          }}
        >
          <input className="entrada" style={{ maxWidth: 360 }} value={termino} onChange={(e) => setTermino(e.target.value)} aria-label="Buscar con otro nombre" />
          <button className="boton">Buscar</button>
          <span className="tenue pequeno">o</span>
          <button type="button" className="boton texto" onClick={() => setDatos((d) => ({ ...d, coincidencia: null }))}>
            No aparece: rellenar a mano
          </button>
        </form>
      )}
    </div>
  );
}

function PasoImagenes({ rom, datos, setDatos }: { rom: Rom | null; datos: Datos; setDatos: PropsDatos['setDatos'] }) {
  const entrada = useRef<HTMLInputElement>(null);
  const termino = datos.titulo || (rom ? romm.tituloRom(rom) : '');
  const sgdb = useQuery({ queryKey: ['portadas', termino], queryFn: () => romm.buscarPortadas(termino), enabled: !!termino, retry: false, staleTime: 5 * 60_000 });

  const opciones: Array<{ url: string; fuente: string }> = [];
  const c = datos.coincidencia;
  if (c?.igdb_url_cover) opciones.push({ url: c.igdb_url_cover, fuente: 'IGDB' });
  if (c?.ss_url_cover) opciones.push({ url: c.ss_url_cover, fuente: 'ScreenScraper' });
  if (c?.moby_url_cover) opciones.push({ url: c.moby_url_cover, fuente: 'MobyGames' });
  for (const g of sgdb.data ?? []) for (const res of g.resources.slice(0, 6)) opciones.push({ url: res.url, fuente: g.provider === 'sgdb' ? 'SteamGridDB' : g.provider });

  const actual = !datos.portada;
  return (
    <div className="col" style={{ gap: 14 }}>
      <h3>Portada · elige una o sube la tuya</h3>
      <div className="portadas">
        {rom && (rom.path_cover_large || rom.path_cover_small) && (
          <button className={`portada-opcion${actual ? ' elegida' : ''}`} onClick={() => setDatos((d) => ({ ...d, portada: null }))}>
            <Imagen ruta={rom.path_cover_large || rom.path_cover_small} alt="Portada actual" />
            La actual
          </button>
        )}
        {opciones.map((o) => (
          <button
            key={o.url}
            className={`portada-opcion${datos.portada?.tipo === 'url' && datos.portada.url === o.url ? ' elegida' : ''}`}
            onClick={() => setDatos((d) => ({ ...d, portada: { tipo: 'url', url: o.url, fuente: o.fuente } }))}
          >
            <img src={o.url} alt={`Portada de ${o.fuente}`} loading="lazy" />
            {o.fuente}
          </button>
        ))}
        {datos.portada?.tipo === 'archivo' && (
          <button className="portada-opcion elegida">
            <img src={datos.portada.vista} alt="Tu portada" />
            Tu portada
          </button>
        )}
        <button className="portada-opcion" onClick={() => entrada.current?.click()}>
          <span className="hueco" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 28, color: 'var(--tenue)' }}>
            +
          </span>
          Subir mi portada
        </button>
      </div>
      <input
        ref={entrada}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) setDatos((d) => ({ ...d, portada: { tipo: 'archivo', archivo: f, vista: URL.createObjectURL(f) } }));
        }}
      />
      {!c && opciones.length === 0 && <span className="tenue pequeno">Elige antes el juego en «Identificar» para ver las portadas de IGDB y ScreenScraper, o sube la tuya.</span>}
      <span className="tenue pequeno">Las capturas y el fondo de la ficha los trae el servidor con los metadatos del juego.</span>
    </div>
  );
}

function PasoInformacion({ rom, slug, datos, setDatos }: { rom: Rom | null; slug: string | undefined; datos: Datos; setDatos: PropsDatos['setDatos'] }) {
  const { yo } = useApp();
  const qc = useQueryClient();
  const etiquetas = useEtiquetas();
  const consolas = useConsolas();
  const emuladores = useEmuladores();
  const [nueva, setNueva] = useState('');
  const [catNueva, setCatNueva] = useState('grupo');
  const recomendado = slug ? consolas.data?.[slug]?.emulador : null;
  const opcionesEmu = emuladores.data?.filter((e) => !slug || e.consolas.includes(slug) || e.id === 'retroarch') ?? [];

  const porCategoria = new Map<string, servicio.Etiqueta[]>();
  for (const t of etiquetas.data?.etiquetas ?? []) porCategoria.set(t.categoria, [...(porCategoria.get(t.categoria) ?? []), t]);

  async function crear() {
    if (!nueva.trim()) return;
    const t = await servicio.crearEtiqueta(nueva.trim(), catNueva);
    setNueva('');
    await qc.invalidateQueries({ queryKey: ['etiquetas'] });
    setDatos((d) => ({ ...d, etiquetas: new Set([...d.etiquetas, t.id]) }));
  }

  return (
    <div className="dos" style={{ gridTemplateColumns: 'minmax(0, 1fr) 300px' }}>
      <div className="col" style={{ gap: 14 }}>
        <label className="campo">
          <span>Título</span>
          <input className="entrada" value={datos.titulo} onChange={(e) => setDatos((d) => ({ ...d, titulo: e.target.value }))} />
        </label>
        <label className="campo">
          <span>Descripción</span>
          <textarea className="entrada" value={datos.resumen} onChange={(e) => setDatos((d) => ({ ...d, resumen: e.target.value }))} />
        </label>
        <div className="col" style={{ gap: 10 }}>
          <span className="pequeno tenue" style={{ fontWeight: 500 }}>
            Etiquetas del grupo · pulsa para marcar
          </span>
          {[...porCategoria].map(([cat, lista]) => (
            <div key={cat} className="col" style={{ gap: 6 }}>
              <span className="pequeno tenue">{NOMBRES_CATEGORIA[cat] ?? cat}</span>
              <div className="chips">
                {lista.map((t) => {
                  const activa = datos.etiquetas.has(t.id);
                  return (
                    <button
                      key={t.id}
                      className={`chip${activa ? ' activa' : ''}`}
                      aria-pressed={activa}
                      onClick={() =>
                        setDatos((d) => {
                          const s = new Set(d.etiquetas);
                          if (activa) s.delete(t.id);
                          else s.add(t.id);
                          return { ...d, etiquetas: s };
                        })
                      }
                    >
                      {t.nombre}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          {etiquetas.data?.etiquetas.length === 0 && <span className="tenue pequeno">Aún no hay etiquetas del grupo.</span>}
          {servicio.puede(yo, 'colaborador') && (
            <div className="fila">
              <input className="entrada" style={{ maxWidth: 220, height: 36 }} placeholder="Nueva etiqueta" value={nueva} onChange={(e) => setNueva(e.target.value)} />
              <select className="entrada" style={{ maxWidth: 200, height: 36 }} value={catNueva} onChange={(e) => setCatNueva(e.target.value)} aria-label="Categoría">
                {(etiquetas.data?.categorias ?? ['grupo']).map((c) => (
                  <option key={c} value={c}>
                    {NOMBRES_CATEGORIA[c] ?? c}
                  </option>
                ))}
              </select>
              <button className="boton" onClick={crear} disabled={!nueva.trim()}>
                + Crear
              </button>
            </div>
          )}
        </div>
        <label className="campo" style={{ maxWidth: 360 }}>
          <span>Emulador recomendado</span>
          <select className="entrada" value={datos.emulador} onChange={(e) => setDatos((d) => ({ ...d, emulador: e.target.value }))}>
            <option value="">El de la consola{recomendado ? ` (${emuladores.data?.find((e) => e.id === recomendado)?.nombre ?? recomendado})` : ''}</option>
            {opcionesEmu.map((e) => (
              <option key={e.id} value={e.id}>
                {e.nombre}
              </option>
            ))}
          </select>
        </label>
        <label className="campo">
          <span>Ajustes que funcionan</span>
          <input className="entrada" placeholder="Por ejemplo: Vulkan, resolución 3x" value={datos.ajustes} onChange={(e) => setDatos((d) => ({ ...d, ajustes: e.target.value }))} />
        </label>
        <label className="campo">
          <span>Nota para el grupo</span>
          <textarea className="entrada" style={{ minHeight: 60 }} value={datos.nota} onChange={(e) => setDatos((d) => ({ ...d, nota: e.target.value }))} />
        </label>
      </div>
      <div className="tarjeta col" style={{ gap: 10 }}>
        <span className="pequeno tenue">Así se verá</span>
        <div className="portada" style={{ background: '#2a2f39' }}>
          <span className="sin-imagen" style={{ color: '#e8eaed' }}>
            {datos.titulo}
          </span>
          {!datos.portada && rom && <Imagen ruta={rom.path_cover_large || rom.path_cover_small} alt="" />}
          {datos.portada?.tipo === 'url' && <img src={datos.portada.url} alt="" />}
          {datos.portada?.tipo === 'archivo' && <img src={datos.portada.vista} alt="" />}
        </div>
        <b>{datos.titulo || 'Sin título'}</b>
        <span className="pequeno tenue">{datos.etiquetas.size} etiquetas</span>
      </div>
    </div>
  );
}
