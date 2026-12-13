// Partidas guardadas que se suben a mano para un juego: las tuyas y las que
// otros han compartido con el grupo. Aparte de la sincronización automática
// por emulador (Emuladores → Partidas guardadas).
import { save } from '@tauri-apps/plugin-dialog';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { pedir } from '../api/http.ts';
import * as nucleo from '../api/nucleo.ts';
import { enTauri } from '../api/plataforma.ts';
import * as servicio from '../api/servicio.ts';
import type { PartidaJuego } from '../api/servicio.ts';
import { useApp } from '../estado/contexto.tsx';
import { bytes, haceCuanto } from '../util/formato.ts';
import { Fallo } from './piezas.tsx';
import { confirmar } from '../util/confirmar.ts';

const MAX = 1024 * 1024 * 1024;

export function PartidasJuego({ romId }: { romId: number }) {
  const { yo } = useApp();
  const qc = useQueryClient();
  const lista = useQuery({ queryKey: ['partidas-juego', romId], queryFn: () => servicio.partidasJuego(romId) });
  const [archivo, setArchivo] = useState<File | null>(null);
  const [nota, setNota] = useState('');
  const [compartir, setCompartir] = useState(false);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const entrada = useRef<HTMLInputElement>(null);
  const recargar = () => qc.invalidateQueries({ queryKey: ['partidas-juego', romId] });

  async function hacer(que: string, f: () => Promise<unknown>) {
    setError(null);
    setAviso(null);
    setOcupado(que);
    try {
      await f();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setOcupado(null);
    }
  }

  async function subir() {
    if (!archivo) return;
    if (archivo.size > MAX) return setError('La partida pasa de 1 GB.');
    await hacer('subir', async () => {
      await servicio.subirPartidaJuego(romId, archivo, nota.trim() || null, compartir);
      setArchivo(null);
      setNota('');
      setCompartir(false);
      if (entrada.current) entrada.current.value = '';
      setAviso('Partida subida.');
      recargar();
    });
  }

  async function bajar(p: PartidaJuego) {
    await hacer(`bajar-${p.id}`, async () => {
      if (enTauri) {
        const destino = await save({ defaultPath: p.nombre, title: 'Guardar la partida' });
        if (!destino) return;
        await nucleo.partidaJuegoBajar(p.id, destino);
        setAviso(`Guardada en ${destino}`);
      } else {
        const res = await pedir<Response>(servicio.rutaPartidaJuego(p.id), { crudo: true, cabeceras: { accept: '*/*' } });
        const url = URL.createObjectURL(await res.blob());
        const a = document.createElement('a');
        a.href = url;
        a.download = p.nombre;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
      }
    });
  }

  const mias = lista.data?.filter((p) => p.usuario_id === yo.id) ?? [];
  const deOtros = lista.data?.filter((p) => p.usuario_id !== yo.id) ?? [];

  const fila = (p: PartidaJuego, mia: boolean) => (
    <div key={p.id} className="elemento" style={{ padding: '10px 14px' }}>
      <div className="crece">
        <span>
          <b>{p.nombre}</b>{' '}
          <span className="pequeno tenue">
            · {bytes(p.tamano)} · {mia ? 'tuya' : `de ${p.usuario}`} · {haceCuanto(p.creada_en)}
            {mia && p.compartida && ' · compartida con el grupo'}
          </span>
        </span>
        {p.nota && <span className="pequeno">{p.nota}</span>}
      </div>
      <button className="boton" disabled={!!ocupado} onClick={() => bajar(p)}>
        {ocupado === `bajar-${p.id}` ? 'Bajando…' : 'Bajar'}
      </button>
      {mia && (
        <button className="boton texto" disabled={!!ocupado} onClick={() => hacer('cambiar', async () => (await servicio.cambiarPartidaJuego(p.id, { compartida: !p.compartida }), recargar()))}>
          {p.compartida ? 'Dejar de compartir' : 'Compartir'}
        </button>
      )}
      {(mia || yo.nivel === 'admin') && (
        <button
          className="boton texto peligro"
          disabled={!!ocupado}
          onClick={async () => (await confirmar(`¿Borrar ${p.nombre} del servidor?`)) && hacer('borrar', async () => (await servicio.borrarPartidaJuego(p.id), recargar()))}
        >
          Borrar
        </button>
      )}
    </div>
  );

  return (
    <div className="col" style={{ gap: 10 }}>
      <h3>Partidas guardadas</h3>
      <span className="tenue pequeno">
        Sube un archivo de partida de este juego (una tarjeta de memoria, un .sav, un ZIP…) para guardarlo en el servidor o pasárselo al grupo. Las partidas de los emuladores también se sincronizan solas al jugar.
      </span>
      {lista.error && <Fallo error={lista.error} reintentar={() => lista.refetch()} />}
      {mias.length > 0 && <div className="lista">{mias.map((p) => fila(p, true))}</div>}
      {deOtros.length > 0 && (
        <>
          <span className="pequeno tenue">Compartidas por el grupo</span>
          <div className="lista">{deOtros.map((p) => fila(p, false))}</div>
        </>
      )}
      {lista.isSuccess && lista.data.length === 0 && <span className="pequeno tenue">Todavía no hay partidas subidas de este juego.</span>}
      <div className="fila subir-partida" style={{ flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <label className="boton">
          {archivo ? 'Cambiar archivo' : 'Elegir archivo'}
          <input ref={entrada} type="file" hidden aria-label="Archivo de partida" onChange={(e) => setArchivo(e.target.files?.[0] ?? null)} />
        </label>
        {archivo && (
          <>
            <span className="pequeno">
              {archivo.name} · {bytes(archivo.size)}
            </span>
            <input className="entrada" style={{ width: 240, height: 36 }} placeholder="Nota (opcional): «antes del jefe final»" maxLength={300} value={nota} onChange={(e) => setNota(e.target.value)} />
            <label className="fila pequeno" style={{ gap: 6 }}>
              <input type="checkbox" checked={compartir} onChange={(e) => setCompartir(e.target.checked)} />
              Compartir con el grupo
            </label>
            <button className="boton primario" disabled={!!ocupado} onClick={subir}>
              {ocupado === 'subir' ? 'Subiendo…' : 'Subir partida'}
            </button>
          </>
        )}
      </div>
      {error && <div className="error-caja">{error}</div>}
      {aviso && <div className="aviso-caja">{aviso}</div>}
    </div>
  );
}
