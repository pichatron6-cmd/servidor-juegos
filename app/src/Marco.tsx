import * as servicio from './api/servicio.ts';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { escuchar } from './api/plataforma.ts';
import { AvisoActualizacion } from './componentes/Actualizacion.tsx';
import { AvisoPartidas } from './componentes/Partidas.tsx';
import { AvisoPermisos } from './componentes/AvisoPermisos.tsx';
import { ProveedorFondo } from './componentes/Fondo.tsx';
import { useTeclado } from './componentes/Teclado.tsx';
import { Avatar, Icono } from './componentes/piezas.tsx';
import { useApp, useCola, type Vista } from './estado/contexto.tsx';
import { Catalogo } from './pantallas/Catalogo.tsx';
import { Descargas } from './pantallas/Descargas.tsx';
import { Emuladores } from './pantallas/Emuladores.tsx';
import { Ficha } from './pantallas/Ficha.tsx';
import { Inicio } from './pantallas/Inicio.tsx';
import { Tablon, ultimoVisto } from './pantallas/Tablon.tsx';
import { Administrar } from './pantallas/Administrar.tsx';
import { PantallaAjustes } from './pantallas/Ajustes.tsx';
import { useAjustes } from './estado/ajustes.ts';
import { formatoHora } from './util/formato.ts';
import { EditarConsola } from './pantallas/EditarConsola.tsx';
import { Perfil } from './pantallas/Perfil.tsx';
import { Subir } from './pantallas/Subir.tsx';
import { VerMas } from './pantallas/VerMas.tsx';

const MENU: Array<{ p: Vista['p']; texto: string; icono: string }> = [
  { p: 'inicio', texto: 'Inicio', icono: 'inicio' },
  { p: 'tablon', texto: 'Tablón', icono: 'tablon' },
  { p: 'subir', texto: 'Subir juego', icono: 'subir' },
  { p: 'emuladores', texto: 'Emuladores', icono: 'emuladores' },
  { p: 'descargas', texto: 'Descargas', icono: 'descargas' },
  { p: 'perfil', texto: 'Perfil', icono: 'perfil' },
  { p: 'administrar', texto: 'Administrar', icono: 'admin' },
  { p: 'ajustes', texto: 'Ajustes', icono: 'ajustes' },
];

const NIVEL: Record<string, string> = { admin: 'Admin', colaborador: 'Colaborador', editor: 'Puede subir', lector: 'Lector' };

export function Marco() {
  const { vista, ir, atras, yo, app } = useApp();
  const { lista } = useCola();
  const [caido, setCaido] = useState(false);
  const activas = lista.filter((t) => t.estado === 'en_curso').length;
  const seccion =
    vista.p === 'catalogo' || vista.p === 'ficha' || vista.p === 'buscar' || vista.p === 'todo'
      ? 'inicio'
      : vista.p === 'consola-editar'
        ? 'administrar'
        : vista.p === 'novedades' || vista.p === 'sugerencias'
          ? 'tablon'
          : vista.p === 'guias'
            ? 'emuladores'
            : vista.p;
  const menu = MENU.filter((m) => (m.p !== 'subir' || yo.nivel !== 'lector') && (m.p !== 'administrar' || servicio.puede(yo, 'colaborador')));

  // Aviso de mensajes nuevos en el tablón (los propios no cuentan: al publicar se abre el tablón).
  const tablon = useQuery({ queryKey: ['tablon-ultimo'], queryFn: servicio.tablonUltimo, refetchInterval: 60_000, retry: false });
  const sinLeer = seccion !== 'tablon' && (tablon.data?.ultimo ?? 0) > ultimoVisto(yo.id);

  useEffect(() => escuchar('conexion-perdida', () => setCaido(true)), []);
  useTeclado({ atras });

  return (
    <ProveedorFondo>
      <div className="app">
        <header className="barra-consola">
          <div className="fila" style={{ gap: 10, minWidth: 0 }}>
            <Avatar nombre={yo.nombre} />
            <div className="col" style={{ gap: 0, minWidth: 0 }}>
              <span style={{ fontWeight: 600, color: '#fff' }}>{yo.nombre}</span>
              <span className="pequeno tenue">
                {NIVEL[yo.nivel]} · {app.servidor?.nombre ?? 'Biblioteca'}
              </span>
            </div>
          </div>
          <nav className="secciones" aria-label="Principal">
            {menu.map((m) => (
              <button
                key={m.p}
                data-seccion={m.p}
                className={`seccion${seccion === m.p ? ' activa' : ''}`}
                onClick={() => (setCaido(false), ir({ p: m.p } as Vista))}
                aria-current={seccion === m.p ? 'page' : undefined}
                title={m.texto}
              >
                <Icono n={m.icono} t={22} />
                <span className="texto">{m.texto}</span>
                {m.p === 'descargas' && activas > 0 && <span className="insignia">{activas}</span>}
                {m.p === 'tablon' && sinLeer && <span className="insignia punto-nuevo" aria-label="Mensajes nuevos" />}
              </button>
            ))}
          </nav>
          <div className="fila estado-sup" style={{ gap: 10, justifyContent: 'flex-end' }}>
            <AvisoActualizacion />
            <AvisoPartidas />
            <AvisoPermisos />
            <span className={`punto${caido ? ' mal' : ''}`} title={caido ? 'Conexión perdida: se reintentará al pedir algo' : app.servidor?.modo === 'directo' ? 'Conectado en la red de casa' : 'Conectado por la red privada'} />
            {caido && <span className="pequeno mal">Sin conexión</span>}
            <Reloj />
          </div>
        </header>
        <main className="principal">
          <Pantalla vista={vista} />
        </main>
      </div>
    </ProveedorFondo>
  );
}

function Reloj() {
  const { reloj24, segundos } = useAjustes();
  const [ahora, setAhora] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setAhora(new Date()), segundos ? 1000 : 15_000);
    return () => clearInterval(t);
  }, [segundos]);
  return <span className="reloj">{formatoHora(ahora, reloj24, segundos)}</span>;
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
    case 'todo':
      return <VerMas key={vista.que} que={vista.que} />;
    // Novedades y sugerencias viven ahora dentro del tablón.
    case 'novedades':
    case 'tablon':
      return <Tablon key="mensajes" />;
    case 'sugerencias':
      return <Tablon key="pedidos" pestana="pedidos" />;
    case 'guias':
      // Las guías viven ahora dentro de Emuladores.
      return <Emuladores key={vista.emulador ?? ''} emulador={vista.emulador} />;
    case 'subir':
      return <Subir plataformaInicial={vista.plataforma} />;
    case 'emuladores':
      return <Emuladores />;
    case 'descargas':
      return <Descargas />;
    case 'perfil':
      return <Perfil />;
    case 'administrar':
      return <Administrar />;
    case 'ajustes':
      return <PantallaAjustes />;
    case 'consola-editar':
      return <EditarConsola key={vista.slug} slug={vista.slug} />;
  }
}
