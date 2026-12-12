import { useEffect, useState } from 'react';
import { escuchar } from './api/plataforma.ts';
import { AvisoActualizacion } from './componentes/Actualizacion.tsx';
import { AvisoPartidas } from './componentes/Partidas.tsx';
import { Avatar, Icono } from './componentes/piezas.tsx';
import { useApp, useCola, type Vista } from './estado/contexto.tsx';
import { Catalogo } from './pantallas/Catalogo.tsx';
import { Descargas } from './pantallas/Descargas.tsx';
import { Emuladores } from './pantallas/Emuladores.tsx';
import { Ficha } from './pantallas/Ficha.tsx';
import { Inicio } from './pantallas/Inicio.tsx';
import { Novedades } from './pantallas/Novedades.tsx';
import { Perfil } from './pantallas/Perfil.tsx';
import { Subir } from './pantallas/Subir.tsx';

const MENU: Array<{ p: Vista['p']; texto: string; icono: string }> = [
  { p: 'inicio', texto: 'Inicio', icono: 'inicio' },
  { p: 'novedades', texto: 'Novedades', icono: 'novedades' },
  { p: 'subir', texto: 'Subir juego', icono: 'subir' },
  { p: 'emuladores', texto: 'Emuladores', icono: 'emuladores' },
  { p: 'descargas', texto: 'Descargas', icono: 'descargas' },
  { p: 'perfil', texto: 'Perfil', icono: 'perfil' },
];

const NIVEL: Record<string, string> = { admin: 'Admin', editor: 'Puede subir', lector: 'Lector' };

export function Marco() {
  const { vista, ir, yo, app } = useApp();
  const { lista } = useCola();
  const [caido, setCaido] = useState(false);
  const activas = lista.filter((t) => t.estado === 'en_curso').length;
  const seccion = vista.p === 'catalogo' || vista.p === 'ficha' || vista.p === 'buscar' ? 'inicio' : vista.p;

  useEffect(() => escuchar('conexion-perdida', () => setCaido(true)), []);

  return (
    <div className="app">
      <header className="barra-sup">
        <b>{app.servidor?.nombre ?? 'Biblioteca'}</b>
        <span className="fila" style={{ gap: 8 }}>
          <AvisoActualizacion />
          <AvisoPartidas />
          <span className={`punto${caido ? ' mal' : ''}`} />
          {caido ? 'Conexión perdida: se reintentará al pedir algo' : app.servidor?.modo === 'directo' ? 'Conectado en la red de casa' : 'Conectado por la red privada'}
        </span>
      </header>
      <div className="cuerpo">
        <nav className="lateral" aria-label="Principal">
          <div className="marca">La Estantería</div>
          {MENU.filter((m) => m.p !== 'subir' || yo.nivel !== 'lector').map((m) => (
            <button key={m.p} className={`nav${seccion === m.p ? ' activa' : ''}`} onClick={() => (setCaido(false), ir({ p: m.p } as Vista))} aria-current={seccion === m.p ? 'page' : undefined}>
              <Icono n={m.icono} />
              {m.texto}
              {m.p === 'descargas' && activas > 0 && <span className="insignia">{activas}</span>}
            </button>
          ))}
          <div className="usuario">
            <Avatar nombre={yo.nombre} />
            <div className="col" style={{ gap: 0 }}>
              <span style={{ fontWeight: 600 }}>{yo.nombre}</span>
              <span className="pequeno tenue">{NIVEL[yo.nivel]}</span>
            </div>
          </div>
        </nav>
        <main className="principal">
          <Pantalla vista={vista} />
        </main>
      </div>
    </div>
  );
}

function Pantalla({ vista }: { vista: Vista }) {
  switch (vista.p) {
    case 'inicio':
      return <Inicio />;
    case 'buscar':
      return <Catalogo buscar={vista.texto} />;
    case 'catalogo':
      return <Catalogo key={vista.plataforma} plataforma={vista.plataforma} />;
    case 'ficha':
      return <Ficha key={vista.rom} romId={vista.rom} />;
    case 'novedades':
      return <Novedades />;
    case 'subir':
      return <Subir plataformaInicial={vista.plataforma} />;
    case 'emuladores':
      return <Emuladores />;
    case 'descargas':
      return <Descargas />;
    case 'perfil':
      return <Perfil />;
  }
}
