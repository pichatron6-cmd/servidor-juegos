import { revealItemInDir } from '@tauri-apps/plugin-opener';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import * as nucleo from '../api/nucleo.ts';
import { enTauri } from '../api/plataforma.ts';
import { Icono, Progreso } from '../componentes/piezas.tsx';
import { useApp, useCola, useLocales } from '../estado/contexto.tsx';
import { bytes, haceCuanto, porcentaje } from '../util/formato.ts';

const TIPO: Record<string, string> = { descarga: 'Descarga', subida: 'Subida', emulador: 'Emulador' };
const ESTADO: Record<string, string> = { en_curso: '', pausada: 'En pausa', hecha: 'Terminada', error: 'Error', cancelada: 'Cancelada' };

export function Descargas() {
  const { ir } = useApp();
  const qc = useQueryClient();
  const { lista, quitar } = useCola();
  const locales = useLocales();
  const [error, setError] = useState<string | null>(null);

  async function hacer(f: () => Promise<unknown>) {
    setError(null);
    try {
      await f();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  const orden = { en_curso: 0, pausada: 1, error: 2, hecha: 3, cancelada: 4 };
  const cola = [...lista].sort((a, b) => orden[a.estado] - orden[b.estado]);
  const ocupado = locales.data?.juegos.reduce((s, j) => s + j.tamano, 0) ?? 0;

  return (
    <>
      <div className="col" style={{ gap: 4 }}>
        <h1>Descargas</h1>
        <span className="tenue">Descargas y subidas en marcha, y los juegos que tienes en este PC.</span>
      </div>
      {!enTauri && <div className="aviso-caja">Las descargas solo funcionan en la app instalada.</div>}
      {error && <div className="error-caja">{error}</div>}

      <div className="col" style={{ gap: 10 }}>
        <h2>Cola</h2>
        {cola.length === 0 && <div className="vacio">No hay nada descargándose ni subiéndose.</div>}
        <div className="lista">
          {cola.map((t) => (
            <div key={t.id} className="elemento">
              <div className="crece">
                <div className="fila entre">
                  <span>
                    <span className="pequeno tenue">{TIPO[t.tipo]} · </span>
                    <b>{t.titulo}</b>
                  </span>
                  <span className={`pequeno ${t.estado === 'error' ? 'mal' : t.estado === 'hecha' ? 'bien' : 'tenue'}`}>
                    {ESTADO[t.estado] || t.mensaje || `${porcentaje(t.hechos, t.total)} %`} · {bytes(t.hechos)} de {bytes(t.total)}
                  </span>
                </div>
                <Progreso hechos={t.hechos} total={t.total} hecha={t.estado === 'hecha'} />
                {t.estado === 'error' && t.mensaje && <span className="pequeno mal">{t.mensaje}</span>}
              </div>
              <div className="fila">
                {t.estado === 'en_curso' && (
                  <button className="boton" onClick={() => hacer(() => nucleo.pausar(t.id))} aria-label="Pausar">
                    <Icono n="pausa" t={16} />
                  </button>
                )}
                {(t.estado === 'pausada' || t.estado === 'error') && t.tipo !== 'emulador' && (
                  <button className="boton" onClick={() => hacer(() => nucleo.reanudar(t.id))}>
                    Reanudar
                  </button>
                )}
                {(t.estado === 'en_curso' || t.estado === 'pausada') && (
                  <button className="boton peligro" onClick={() => hacer(() => nucleo.cancelar(t.id))}>
                    Cancelar
                  </button>
                )}
                {t.estado === 'hecha' && t.rom_id && (
                  <button className="boton" onClick={() => ir({ p: 'ficha', rom: t.rom_id! })}>
                    Abrir ficha
                  </button>
                )}
                {(t.estado === 'hecha' || t.estado === 'cancelada' || t.estado === 'error') && (
                  <button className="boton texto" onClick={() => quitar(t.id)} aria-label="Quitar de la lista">
                    <Icono n="cerrar" t={16} />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="col" style={{ gap: 10 }}>
        <div className="fila entre">
          <h2>En este PC</h2>
          <span className="tenue pequeno">
            {locales.data?.juegos.length ?? 0} juegos · {bytes(ocupado)} · {locales.data?.carpeta_juegos ?? ''}
          </span>
        </div>
        {locales.data?.juegos.length === 0 && <div className="vacio">Aún no has descargado ningún juego.</div>}
        <div className="lista">
          {locales.data?.juegos
            .sort((a, b) => b.descargado_en - a.descargado_en)
            .map((j) => (
              <div key={j.rom_id} className="elemento">
                <div className="crece">
                  <b>{j.nombre}</b>
                  <span className="pequeno tenue">
                    {j.consola.toUpperCase()} · {bytes(j.tamano)} · descargado {haceCuanto(j.descargado_en)}
                  </span>
                </div>
                <button className="boton" onClick={() => ir({ p: 'ficha', rom: j.rom_id })}>
                  Ficha
                </button>
                <button className="boton" onClick={() => hacer(() => revealItemInDir(j.ruta))} aria-label="Ver en la carpeta">
                  <Icono n="carpeta" t={16} />
                </button>
                <button className="boton peligro" onClick={() => hacer(async () => (await nucleo.borrarJuegoLocal(j.rom_id), qc.invalidateQueries({ queryKey: ['locales'] })))}>
                  Borrar
                </button>
              </div>
            ))}
        </div>
      </div>
    </>
  );
}
