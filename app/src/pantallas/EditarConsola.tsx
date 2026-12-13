// Editar una consola (colaboradores y admin): nombre, abreviatura, color,
// imagen, descripción, emuladores con los que se juega y guías.
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import * as servicio from '../api/servicio.ts';
import type { Consola, Guia } from '../api/servicio.ts';
import { Cargando, Fallo, Icono, Imagen, estiloConsola } from '../componentes/piezas.tsx';
import { useApp, useConsolas, useEmuladores, usePlataformas } from '../estado/contexto.tsx';
import { msg } from './Administrar.tsx';
import { confirmar } from '../util/confirmar.ts';

const IMAGEN_MAX = 5 * 1024 * 1024;

/** Mueve el elemento i una posición arriba (-1) o abajo (1). */
export function mover<T>(lista: T[], i: number, paso: -1 | 1): T[] {
  const j = i + paso;
  if (j < 0 || j >= lista.length) return lista;
  const copia = [...lista];
  [copia[i], copia[j]] = [copia[j], copia[i]];
  return copia;
}

type Borrador = {
  nombre: string;
  corto: string;
  color: string;
  descripcion: string;
  emuladores: string[];
  bios: 'catalogo' | 'si' | 'no';
  guias: Guia[];
};

function borradorDe(slug: string, c: Consola | undefined, nombreRomm: string | undefined): Borrador {
  const e = estiloConsola(slug, nombreRomm);
  return {
    nombre: c?.nombre ?? nombreRomm ?? slug,
    corto: c?.corto ?? e.corto,
    color: c?.color ?? (/^#[0-9a-f]{6}$/i.test(e.color) ? e.color : '#ff8a3d'),
    descripcion: c?.descripcion ?? '',
    emuladores: c?.emuladores ?? [],
    bios: c?.editada ? (c.bios ? 'si' : 'no') : 'catalogo',
    guias: c?.guias ?? [],
  };
}

export function EditarConsola({ slug }: { slug: string }) {
  const { atras } = useApp();
  const qc = useQueryClient();
  const consolas = useConsolas();
  const emuladores = useEmuladores();
  const plataformas = usePlataformas();
  const p = plataformas.data?.find((x) => x.fs_slug === slug);
  const actual = consolas.data?.[slug];
  const [b, setB] = useState<Borrador | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hecho, setHecho] = useState(false);

  useEffect(() => {
    // Sin isFetching, una consola recién creada saldría con los valores por defecto de la caché vieja
    if (!b && consolas.data && !consolas.isFetching) setB(borradorDe(slug, consolas.data[slug], p?.name));
  }, [b, consolas.data, consolas.isFetching, slug, p?.name]);

  if (consolas.error) return <Fallo error={consolas.error} />;
  if (!b) return <Cargando />;

  const cambiar = (c: Partial<Borrador>) => {
    setHecho(false);
    setB({ ...b, ...c });
  };
  const listos = () => {
    qc.invalidateQueries({ queryKey: ['consolas'] });
    qc.invalidateQueries({ queryKey: ['plataformas'] });
  };

  async function guardar() {
    if (!b) return;
    setError(null);
    setGuardando(true);
    try {
      await servicio.guardarConsola(slug, {
        nombre: b.nombre.trim() || null,
        corto: b.corto.trim() || null,
        color: b.color,
        descripcion: b.descripcion.trim() || null,
        emuladores: b.emuladores,
        bios: b.bios === 'catalogo' ? null : b.bios === 'si',
        guias: b.guias.filter((g) => g.titulo.trim()).map((g) => ({ titulo: g.titulo.trim(), texto: g.texto.trim(), enlace: g.enlace?.trim() || null })),
      });
      listos();
      setHecho(true);
    } catch (e) {
      setError(msg(e));
    } finally {
      setGuardando(false);
    }
  }

  async function imagen(archivo: File | undefined) {
    if (!archivo) return;
    setError(null);
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(archivo.type)) return setError('La imagen tiene que ser PNG, JPEG o WebP.');
    if (archivo.size > IMAGEN_MAX) return setError('La imagen pasa de 5 MB.');
    try {
      await servicio.subirImagenConsola(slug, archivo);
      listos();
    } catch (e) {
      setError(msg(e));
    }
  }

  async function restablecer() {
    if (!(await confirmar('¿Volver a como venía? Se pierden la imagen, la descripción, las guías y los cambios de emuladores.'))) return;
    try {
      const c = await servicio.restablecerConsola(slug);
      setB(borradorDe(slug, c, p?.name));
      listos();
    } catch (e) {
      setError(msg(e));
    }
  }

  const disponibles = (emuladores.data ?? []).filter((e) => !b.emuladores.includes(e.id));
  const nombreEmu = (id: string) => emuladores.data?.find((e) => e.id === id)?.nombre ?? id;

  return (
    <div className="col" style={{ gap: 18, maxWidth: 900 }}>
      <button className="boton texto" style={{ alignSelf: 'flex-start' }} onClick={atras}>
        <Icono n="atras" t={16} /> Volver
      </button>
      <div>
        <h1>Editar {actual?.nombre ?? p?.name ?? slug}</h1>
        <span className="tenue">Carpeta en el servidor: roms/{slug}. Lo que cambies aquí lo ve todo el grupo.</span>
      </div>

      <section className="tarjeta col" style={{ gap: 12 }}>
        <h2>Cómo se ve</h2>
        <div className="fila" style={{ flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <label className="campo" style={{ width: 260 }}>
            <span>Nombre</span>
            <input className="entrada" value={b.nombre} maxLength={60} onChange={(e) => cambiar({ nombre: e.target.value })} />
          </label>
          <label className="campo" style={{ width: 120 }}>
            <span>Abreviatura</span>
            <input className="entrada" value={b.corto} maxLength={8} onChange={(e) => cambiar({ corto: e.target.value })} />
          </label>
          <label className="campo" style={{ width: 90 }}>
            <span>Color</span>
            <input type="color" className="entrada" style={{ padding: 4 }} value={b.color} onChange={(e) => cambiar({ color: e.target.value })} />
          </label>
          <div className="caja-consola" style={{ background: b.color }} aria-label="Vista previa">
            {b.corto || '?'}
          </div>
        </div>
        <div className="fila" style={{ gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>
          <div className="imagen-consola" style={{ background: b.color }}>
            {actual?.imagen ? <Imagen ruta={actual.imagen} alt={`Imagen de ${b.nombre}`} /> : <span>Sin imagen</span>}
          </div>
          <div className="col" style={{ gap: 8 }}>
            <span className="tenue pequeno">Sale en la tarjeta de Inicio y arriba en su página. PNG, JPEG o WebP, hasta 5 MB; mejor apaisada.</span>
            <div className="fila">
              <label className="boton">
                {actual?.imagen ? 'Cambiar imagen' : 'Poner imagen'}
                <input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => imagen(e.target.files?.[0])} />
              </label>
              {actual?.imagen && (
                <button className="boton texto peligro" onClick={async () => (await servicio.quitarImagenConsola(slug).catch((e) => setError(msg(e))), listos())}>
                  Quitar imagen
                </button>
              )}
            </div>
          </div>
        </div>
        <label className="campo">
          <span>Descripción</span>
          <textarea className="entrada" rows={4} maxLength={5000} value={b.descripcion} placeholder="Qué consola es, qué juegos hay, cualquier cosa útil para el grupo." onChange={(e) => cambiar({ descripcion: e.target.value })} />
        </label>
      </section>

      <section className="tarjeta col" style={{ gap: 12 }}>
        <h2>Emuladores</h2>
        <span className="tenue pequeno">Con cuáles se puede jugar. El primero es el recomendado; cada uno puede elegir otro de la lista en la página de la consola.</span>
        <div className="lista">
          {b.emuladores.map((id, i) => (
            <div key={id} className="elemento" style={{ padding: '8px 12px' }}>
              <div className="crece">
                <span>
                  <b>{nombreEmu(id)}</b> {i === 0 && <span className="pequeno tenue">· recomendado</span>}
                </span>
              </div>
              <button className="boton texto" aria-label={`Subir ${nombreEmu(id)}`} disabled={i === 0} onClick={() => cambiar({ emuladores: mover(b.emuladores, i, -1) })}>
                Subir
              </button>
              <button className="boton texto" aria-label={`Bajar ${nombreEmu(id)}`} disabled={i === b.emuladores.length - 1} onClick={() => cambiar({ emuladores: mover(b.emuladores, i, 1) })}>
                Bajar
              </button>
              <button className="boton texto peligro" aria-label={`Quitar ${nombreEmu(id)}`} onClick={() => cambiar({ emuladores: b.emuladores.filter((x) => x !== id) })}>
                Quitar
              </button>
            </div>
          ))}
          {b.emuladores.length === 0 && <span className="pequeno tenue">Ninguno: los juegos de esta consola se abrirán como programas (como los de PC).</span>}
        </div>
        {disponibles.length > 0 && (
          <label className="campo" style={{ width: 280 }}>
            <span>Añadir emulador</span>
            <select
              className="entrada"
              value=""
              onChange={(e) => e.target.value && cambiar({ emuladores: [...b.emuladores, e.target.value] })}
            >
              <option value="">Elige uno</option>
              {disponibles.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.nombre}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="campo" style={{ width: 280 }}>
          <span>¿Necesita BIOS o firmware?</span>
          <select className="entrada" value={b.bios} onChange={(e) => cambiar({ bios: e.target.value as Borrador['bios'] })}>
            <option value="catalogo">Lo que diga el catálogo</option>
            <option value="si">Sí</option>
            <option value="no">No</option>
          </select>
        </label>
      </section>

      <section className="tarjeta col" style={{ gap: 12 }}>
        <h2>Guías</h2>
        <span className="tenue pequeno">Trucos, configuración de mandos, qué versión del emulador va mejor… Salen en la página de la consola.</span>
        {b.guias.map((g, i) => (
          <div key={i} className="col guia-edicion" style={{ gap: 8 }}>
            <div className="fila" style={{ flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <label className="campo crece" style={{ minWidth: 240 }}>
                <span>Título</span>
                <input className="entrada" value={g.titulo} maxLength={120} onChange={(e) => cambiar({ guias: b.guias.map((x, j) => (j === i ? { ...x, titulo: e.target.value } : x)) })} />
              </label>
              <label className="campo" style={{ width: 300 }}>
                <span>Enlace (opcional)</span>
                <input className="entrada" value={g.enlace ?? ''} placeholder="https://…" onChange={(e) => cambiar({ guias: b.guias.map((x, j) => (j === i ? { ...x, enlace: e.target.value } : x)) })} />
              </label>
            </div>
            <textarea className="entrada" rows={4} aria-label={`Texto de la guía ${i + 1}`} value={g.texto} onChange={(e) => cambiar({ guias: b.guias.map((x, j) => (j === i ? { ...x, texto: e.target.value } : x)) })} />
            <div className="fila">
              <button className="boton texto" disabled={i === 0} onClick={() => cambiar({ guias: mover(b.guias, i, -1) })}>
                Subir
              </button>
              <button className="boton texto" disabled={i === b.guias.length - 1} onClick={() => cambiar({ guias: mover(b.guias, i, 1) })}>
                Bajar
              </button>
              <button className="boton texto peligro" onClick={() => cambiar({ guias: b.guias.filter((_, j) => j !== i) })}>
                Quitar guía
              </button>
            </div>
          </div>
        ))}
        <button className="boton" style={{ alignSelf: 'flex-start' }} onClick={() => cambiar({ guias: [...b.guias, { titulo: '', texto: '', enlace: '' }] })}>
          Añadir guía
        </button>
      </section>

      {error && <div className="error-caja">{error}</div>}
      {hecho && <div className="aviso-caja">Guardado. Ya lo ve todo el grupo.</div>}
      <div className="fila">
        <button className="boton primario" disabled={guardando} onClick={guardar}>
          {guardando ? 'Guardando…' : 'Guardar'}
        </button>
        <button className="boton" onClick={atras}>
          Volver
        </button>
        {actual?.editada && (
          <button className="boton texto peligro" style={{ marginLeft: 'auto' }} onClick={restablecer}>
            Volver a como venía
          </button>
        )}
      </div>
    </div>
  );
}
