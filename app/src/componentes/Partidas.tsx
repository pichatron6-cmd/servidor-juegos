// Partidas guardadas en el servidor: estado por emulador y acciones a mano.
import { open } from '@tauri-apps/plugin-dialog';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import * as nucleo from '../api/nucleo.ts';
import { bytes, haceCuanto } from '../util/formato.ts';

export function PartidasEmuladores({ nombres }: { nombres: Record<string, string> }) {
  const estado = useQuery({ queryKey: ['partidas'], queryFn: nucleo.partidasEstado, refetchInterval: 60_000 });
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);

  useEffect(() => nucleo.alAvisoPartidas(() => estado.refetch()), []); // eslint-disable-line react-hooks/exhaustive-deps

  async function hacer(emulador: string, f: () => Promise<unknown>) {
    setError(null);
    setOcupado(emulador);
    try {
      await f();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setOcupado(null);
      estado.refetch();
    }
  }

  async function elegirCarpeta(emulador: string) {
    const r = await open({ directory: true, multiple: false, title: `Carpeta de datos de ${nombres[emulador] ?? emulador}` });
    if (typeof r === 'string') hacer(emulador, () => nucleo.partidasFijarCarpeta(emulador, r));
  }

  if (!estado.data?.length && !estado.error) return null;
  return (
    <div className="col" style={{ gap: 10 }}>
      <div className="col" style={{ gap: 4 }}>
        <h2>Partidas guardadas</h2>
        <span className="tenue pequeno">
          Se suben solas al cerrar el emulador y se traen antes de jugar, así sigues en cualquier PC. Antes de cambiar las de este PC se guarda una copia.
        </span>
      </div>
      {estado.error && <div className="error-caja">{String((estado.error as Error).message ?? estado.error)}</div>}
      {error && <div className="error-caja">{error}</div>}
      <div className="lista">
        {estado.data?.map((p) => {
          const nombre = nombres[p.emulador] ?? p.emulador;
          const enServidor = p.servidor ? `En el servidor: ${bytes(p.servidor.tamano)}, ${haceCuanto(p.servidor.creada_en)}${p.servidor.equipo ? ` desde ${p.servidor.equipo}` : ''}` : 'Aún no hay ninguna en el servidor';
          return (
            <div key={p.emulador} className="elemento" style={{ alignItems: 'flex-start' }}>
              <div className="crece col" style={{ gap: 2 }}>
                <div className="fila" style={{ gap: 10 }}>
                  <h3>{nombre}</h3>
                  {!p.soportado ? (
                    <span className="pequeno tenue">No se sincroniza</span>
                  ) : p.conflicto ? (
                    <span className="pequeno aviso">Cambiadas aquí y en otro PC: elige cuáles quedan</span>
                  ) : p.cambiadas ? (
                    <span className="pequeno aviso">Hay cambios sin subir</span>
                  ) : p.hay_partidas || p.servidor ? (
                    <span className="pequeno bien">Al día</span>
                  ) : (
                    <span className="pequeno tenue">Sin partidas todavía</span>
                  )}
                </div>
                {p.soportado ? (
                  <>
                    <span className="pequeno tenue">{enServidor}</span>
                    <span className="pequeno tenue" title={p.carpeta ?? ''}>
                      Carpeta: {p.carpeta ?? 'no encontrada'}
                      {p.carpeta_propia ? ' (elegida a mano)' : ''}
                    </span>
                  </>
                ) : (
                  <span className="pequeno tenue">Guarda todo en una imagen de disco de varios GB.</span>
                )}
              </div>
              {p.soportado && (
                <div className="fila" style={{ flexWrap: 'wrap', justifyContent: 'flex-end', maxWidth: 420 }}>
                  {(p.cambiadas || p.conflicto) && p.hay_partidas && (
                    <button className="boton primario" disabled={!!ocupado} onClick={() => hacer(p.emulador, () => nucleo.partidasSubir(p.emulador, p.conflicto))}>
                      {ocupado === p.emulador ? 'Un momento…' : p.conflicto ? 'Quedarme con las de este PC' : 'Subir ahora'}
                    </button>
                  )}
                  {p.servidor && (p.servidor.version !== p.version_local || p.conflicto) && (
                    <button className="boton" disabled={!!ocupado} onClick={() => hacer(p.emulador, () => nucleo.partidasBajar(p.emulador))}>
                      Traer las del servidor
                    </button>
                  )}
                  <button className="boton texto" onClick={() => elegirCarpeta(p.emulador)}>
                    Cambiar carpeta
                  </button>
                  {p.carpeta_propia && (
                    <button className="boton texto" onClick={() => hacer(p.emulador, () => nucleo.partidasFijarCarpeta(p.emulador, null))}>
                      Usar la detectada
                    </button>
                  )}
                  <button className="boton texto" onClick={() => hacer(p.emulador, () => nucleo.partidasAbrirCopias(p.emulador))}>
                    Ver copias
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Aviso breve cuando las partidas se suben (o no) al cerrar un emulador. */
export function AvisoPartidas() {
  const [aviso, setAviso] = useState<nucleo.AvisoPartidas | null>(null);
  useEffect(
    () =>
      nucleo.alAvisoPartidas((a) => {
        if (a.estado === 'sin_cambios' || a.estado === 'sin_partidas') return;
        setAviso(a);
        if (a.estado === 'subidas') setTimeout(() => setAviso((x) => (x === a ? null : x)), 8000);
      }),
    [],
  );
  if (!aviso) return null;
  const texto =
    aviso.estado === 'subidas'
      ? 'Partidas guardadas en el servidor'
      : aviso.estado === 'conflicto'
        ? 'Tus partidas no se subieron: en el servidor hay otras más nuevas de otro PC. Elige cuáles quedan en Emuladores.'
        : `No se pudieron subir las partidas: ${aviso.mensaje ?? ''}`;
  return (
    <button className={`aviso-partidas ${aviso.estado === 'subidas' ? 'bien' : 'aviso'}`} onClick={() => setAviso(null)} title="Cerrar">
      {texto}
    </button>
  );
}
