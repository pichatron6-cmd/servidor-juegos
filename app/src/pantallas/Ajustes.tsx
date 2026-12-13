// Ajustes de cada uno: tema, color, tamaño, comportamiento y el registro de
// lo que ha pasado en la app (para ver qué ha fallado).
import { useState } from 'react';
import { ACENTOS, POR_DEFECTO, TEMAS, cambiarAjustes, restablecerAjustes, useAjustes, type Ajustes, type Tema } from '../estado/ajustes.ts';
import { borrarRegistro, registroComoTexto, useRegistro, type Nivel } from '../estado/registro.ts';
import { enTauri } from '../api/plataforma.ts';
import { formatoHora } from '../util/formato.ts';
import { confirmar } from '../util/confirmar.ts';

const NIVELES: Record<Nivel, string> = { error: 'Errores', aviso: 'Avisos', info: 'Información' };

function Interruptor({ valor, cambiar, texto, ayuda }: { valor: boolean; cambiar: (v: boolean) => void; texto: string; ayuda?: string }) {
  return (
    <label className="ajuste">
      <span className="col" style={{ gap: 2 }}>
        <span>{texto}</span>
        {ayuda && <span className="pequeno tenue">{ayuda}</span>}
      </span>
      <input type="checkbox" role="switch" className="interruptor" checked={valor} onChange={(e) => cambiar(e.target.checked)} aria-label={texto} />
    </label>
  );
}

export function PantallaAjustes() {
  const a = useAjustes();
  const poner = (c: Partial<Ajustes>) => cambiarAjustes(c);

  return (
    <div className="col" style={{ gap: 18, maxWidth: 900 }}>
      <div>
        <h1>Ajustes</h1>
        <span className="tenue">Solo cambian la app en este equipo.</span>
      </div>

      <section className="tarjeta col" style={{ gap: 14 }}>
        <h2>Apariencia</h2>
        <div className="col" style={{ gap: 8 }}>
          <span className="pequeno tenue">Tema</span>
          <div className="temas">
            {(Object.keys(TEMAS) as Tema[]).map((t) => (
              <button key={t} className={`tema-muestra${a.tema === t ? ' activa' : ''}`} aria-pressed={a.tema === t} onClick={() => poner({ tema: t })}>
                <span className="muestra" style={{ background: TEMAS[t].vars['--fondo'] ?? '#0f1115', borderColor: TEMAS[t].vars['--borde'] ?? '#23272f' }}>
                  <span style={{ background: TEMAS[t].vars['--tarjeta'] ?? '#181b22' }} />
                  <span style={{ background: a.acento }} />
                </span>
                {TEMAS[t].nombre}
              </button>
            ))}
          </div>
        </div>
        <div className="col" style={{ gap: 8 }}>
          <span className="pequeno tenue">Color de acento</span>
          <div className="fila" style={{ flexWrap: 'wrap', gap: 10 }}>
            {ACENTOS.map(([nombre, color]) => (
              <button
                key={color}
                className={`acento-muestra${a.acento.toLowerCase() === color ? ' activa' : ''}`}
                style={{ background: color }}
                title={nombre}
                aria-label={nombre}
                aria-pressed={a.acento.toLowerCase() === color}
                onClick={() => poner({ acento: color })}
              />
            ))}
            <label className="fila pequeno" style={{ gap: 6 }}>
              Otro
              <input type="color" aria-label="Otro color" value={a.acento} onChange={(e) => poner({ acento: e.target.value })} />
            </label>
          </div>
        </div>
        <label className="ajuste">
          <span className="col" style={{ gap: 2 }}>
            <span>Tamaño de la interfaz</span>
            <span className="pequeno tenue">{Math.round(a.escala * 100)} %</span>
          </span>
          <input type="range" min={0.9} max={1.25} step={0.05} value={a.escala} aria-label="Tamaño de la interfaz" onChange={(e) => poner({ escala: Number(e.target.value) })} />
        </label>
        <label className="ajuste">
          <span>Tarjetas de Inicio y portadas</span>
          <select className="entrada" style={{ width: 160 }} value={a.tarjetas} onChange={(e) => poner({ tarjetas: e.target.value as Ajustes['tarjetas'] })}>
            <option value="normales">Normales</option>
            <option value="grandes">Grandes</option>
          </select>
        </label>
      </section>

      <section className="tarjeta col" style={{ gap: 14 }}>
        <h2>Opciones</h2>
        <Interruptor texto="Fondo con la imagen del juego" ayuda="Detrás de los menús, la portada o la imagen de lo que tienes elegido." valor={a.fondoDinamico} cambiar={(v) => poner({ fondoDinamico: v })} />
        <Interruptor texto="Animaciones" ayuda="Apágalas si el equipo va justo o te marean." valor={a.animaciones} cambiar={(v) => poner({ animaciones: v })} />
        <Interruptor texto="Fila «Nuevo en el baúl» en Inicio" valor={a.nuevoEnElBaul} cambiar={(v) => poner({ nuevoEnElBaul: v })} />
        <Interruptor texto="Reloj de 24 horas" ayuda={`Ahora: ${formatoHora(new Date(), a.reloj24, a.segundos)}`} valor={a.reloj24} cambiar={(v) => poner({ reloj24: v })} />
        <Interruptor texto="Segundos en el reloj" valor={a.segundos} cambiar={(v) => poner({ segundos: v })} />
        <label className="ajuste">
          <span>Al abrir la app, ir a</span>
          <select className="entrada" style={{ width: 160 }} value={a.alAbrir} onChange={(e) => poner({ alAbrir: e.target.value as Ajustes['alAbrir'] })}>
            <option value="inicio">Inicio</option>
            <option value="novedades">Novedades</option>
            <option value="descargas">Descargas</option>
          </select>
        </label>
        <button
          className="boton texto"
          style={{ alignSelf: 'flex-start' }}
          disabled={JSON.stringify(a) === JSON.stringify(POR_DEFECTO)}
          onClick={async () => (await confirmar('¿Volver a los ajustes de fábrica?')) && restablecerAjustes()}
        >
          Volver a los ajustes de fábrica
        </button>
      </section>

      <Registro />
    </div>
  );
}

function Registro() {
  const entradas = useRegistro();
  const [nivel, setNivel] = useState<Nivel | ''>('');
  const [copiado, setCopiado] = useState(false);
  const lista = entradas.filter((e) => !nivel || e.nivel === nivel).slice().reverse();

  function guardar() {
    const blob = new Blob([registroComoTexto()], { type: 'text/plain' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `el-baul-registro-${new Date().toISOString().slice(0, 10)}.txt`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  return (
    <section className="tarjeta col" style={{ gap: 12 }}>
      <h2>Registro de la app</h2>
      <span className="tenue pequeno">
        Lo que ha pasado en la app de este equipo: descargas, subidas, instalaciones y errores. Si algo falla, cópialo y pásaselo a quien lleva el servidor. No guarda contraseñas ni códigos.
      </span>
      <div className="fila" style={{ flexWrap: 'wrap' }}>
        <select className="entrada" style={{ width: 170 }} aria-label="Filtrar el registro" value={nivel} onChange={(e) => setNivel(e.target.value as Nivel | '')}>
          <option value="">Todo ({entradas.length})</option>
          {(Object.keys(NIVELES) as Nivel[]).map((n) => (
            <option key={n} value={n}>
              {NIVELES[n]} ({entradas.filter((e) => e.nivel === n).length})
            </option>
          ))}
        </select>
        <button
          className="boton"
          disabled={!entradas.length}
          onClick={async () => {
            await navigator.clipboard.writeText(registroComoTexto());
            setCopiado(true);
            setTimeout(() => setCopiado(false), 2000);
          }}
        >
          {copiado ? 'Copiado' : 'Copiar'}
        </button>
        {!enTauri && (
          <button className="boton" disabled={!entradas.length} onClick={guardar}>
            Guardar como archivo
          </button>
        )}
        <button className="boton texto peligro" disabled={!entradas.length} onClick={async () => (await confirmar('¿Borrar el registro?')) && borrarRegistro()}>
          Borrar
        </button>
      </div>
      <div className="registro-app" role="log">
        {lista.map((e, i) => (
          <div key={`${e.t}-${i}`} className={`linea ${e.nivel}`}>
            <span className="hora">{new Date(e.t).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
            <span className="nivel">{e.nivel}</span>
            <span className="texto">{e.texto}</span>
          </div>
        ))}
        {lista.length === 0 && <span className="tenue pequeno">Nada por aquí.</span>}
      </div>
    </section>
  );
}
