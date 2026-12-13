import { open } from '@tauri-apps/plugin-dialog';
import { openUrl } from '@tauri-apps/plugin-opener';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import * as nucleo from '../api/nucleo.ts';
import { enTauri } from '../api/plataforma.ts';
import * as servicio from '../api/servicio.ts';
import type { Emulador } from '../api/servicio.ts';
import { PartidasEmuladores } from '../componentes/Partidas.tsx';
import { Cargando, Fallo, Progreso } from '../componentes/piezas.tsx';
import { useApp, useCola, useConsolas, useEmuladores, useLocales } from '../estado/contexto.tsx';
import { bytes, haceCuanto } from '../util/formato.ts';

const SISTEMA: Record<string, string> = { windows: 'Windows', linux: 'Linux', macos: 'macOS', android: 'Android' };

export function Emuladores() {
  const { app, yo } = useApp();
  const qc = useQueryClient();
  const emuladores = useEmuladores();
  const consolas = useConsolas();
  const locales = useLocales();
  const { lista } = useCola();
  const [error, setError] = useState<string | null>(null);
  const [comprobando, setComprobando] = useState(false);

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

  return (
    <>
      <div className="fila entre final">
        <div className="col" style={{ gap: 4 }}>
          <h1>Emuladores</h1>
          <span className="tenue">Se descargan de su publicación oficial. La BIOS y el firmware los pone cada uno desde su consola.</span>
        </div>
        {servicio.puede(yo, 'colaborador') && (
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
        )}
      </div>
      {!enTauri && <div className="aviso-caja">Instalar emuladores solo funciona en la app instalada.</div>}
      {error && <div className="error-caja">{error}</div>}
      {emuladores.isLoading && <Cargando />}
      {emuladores.error && <Fallo error={emuladores.error} reintentar={() => emuladores.refetch()} />}

      <div className="lista">
        {emuladores.data?.map((e) => {
          const local = locales.data?.emuladores.find((l) => l.id === e.id);
          const t = lista.find((x) => x.id === `emulador-${e.id}`);
          const instalando = t && t.estado === 'en_curso';
          const descarga = e.descargas.find((x) => x.sistema === app.sistema);
          const soportado = e.sistemas.includes(app.sistema);
          const hayNueva = local?.version && e.version && local.version !== e.version;
          return (
            <div key={e.id} className="elemento" style={{ alignItems: 'flex-start' }}>
              <div className="crece">
                <div className="fila" style={{ gap: 10 }}>
                  <h3>{e.nombre}</h3>
                  {local?.ejecutable ? (
                    <span className="pequeno bien">Instalado{local.version ? ` · ${local.version}` : ''}</span>
                  ) : local ? (
                    <span className="pequeno aviso">Falta indicar su programa</span>
                  ) : (
                    <span className="pequeno tenue">Sin instalar</span>
                  )}
                  {hayNueva && <span className="pequeno" style={{ color: 'var(--acento-claro)' }}>Hay versión nueva{versionLegible(e.version) ? `: ${versionLegible(e.version)}` : ''}</span>}
                </div>
                <span className="pequeno tenue">
                  {nombresConsolas(e) || 'Varias consolas'}
                  {versionLegible(e.version) ? ` · última versión ${versionLegible(e.version)}` : ''}
                  {e.publicada_en ? ` (${haceCuanto(e.publicada_en)})` : ''}
                </span>
                {e.necesita && <span className="pequeno aviso">Necesita: {e.necesita}</span>}
                {!soportado && <span className="pequeno tenue">No existe para {SISTEMA[app.sistema]}.</span>}
                {soportado && !descarga && !e.version && (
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
                <button className="boton texto" onClick={() => (enTauri ? openUrl(e.web) : window.open(e.web, '_blank'))}>
                  Web oficial
                </button>
                {local && enTauri && (
                  <button className="boton texto peligro" onClick={() => hacer(async () => (await nucleo.quitarEmulador(e.id), qc.invalidateQueries({ queryKey: ['locales'] })))}>
                    Quitar
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {enTauri && <PartidasEmuladores nombres={Object.fromEntries(emuladores.data?.map((e) => [e.id, e.nombre]) ?? [])} />}
    </>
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
