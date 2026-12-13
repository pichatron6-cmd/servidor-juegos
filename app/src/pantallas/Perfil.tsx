import * as servicio from '../api/servicio.ts';
import { open } from '@tauri-apps/plugin-dialog';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import * as nucleo from '../api/nucleo.ts';
import { enTauri, olvidarServidor } from '../api/plataforma.ts';
import { Avatar } from '../componentes/piezas.tsx';
import { useApp, useLocales } from '../estado/contexto.tsx';
import { confirmar } from '../util/confirmar.ts';

const NIVEL: Record<string, string> = {
  admin: 'Administrador: puede todo, también crear cuentas, cambiar roles e invitar.',
  colaborador: 'Colaborador: puede subir juegos, añadir y editar consolas, gestionar etiquetas, destacar juegos y ver el registro.',
  editor: 'Puede subir juegos y editar sus datos.',
  lector: 'Puede ver y descargar juegos. Para subir, pide permiso a un administrador.',
};

export function Perfil() {
  const { yo, app, salir, ir } = useApp();
  const locales = useLocales();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);

  async function cambiarCarpeta() {
    const r = await open({ directory: true, title: 'Carpeta para los juegos' });
    if (typeof r !== 'string') return;
    try {
      await nucleo.fijarCarpetaJuegos(r);
      qc.invalidateQueries({ queryKey: ['locales'] });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <>
      <div className="fila" style={{ gap: 16 }}>
        <div style={{ transform: 'scale(1.6)', transformOrigin: 'left center', marginRight: 20 }}>
          <Avatar nombre={yo.nombre} />
        </div>
        <div className="col" style={{ gap: 4 }}>
          <h1>{yo.nombre}</h1>
          <span className="tenue">{NIVEL[yo.nivel]}</span>
        </div>
      </div>
      {error && <div className="error-caja">{error}</div>}

      <div className="tarjeta col" style={{ gap: 12 }}>
        <h2>Este equipo</h2>
        <div className="fila entre">
          <div className="col" style={{ gap: 2 }}>
            <span className="pequeno tenue">Carpeta de juegos</span>
            <span className="codigo">{locales.data?.carpeta_juegos ?? app.carpeta_juegos ?? 'Sin elegir'}</span>
          </div>
          {enTauri && (
            <button className="boton" onClick={cambiarCarpeta}>
              Cambiar
            </button>
          )}
        </div>
        <span className="pequeno tenue">Los juegos que ya tengas descargados se quedan donde estaban; los nuevos van a la carpeta nueva.</span>
        <div className="separador" />
        <div className="fila entre">
          <div className="col" style={{ gap: 2 }}>
            <span className="pequeno tenue">Servidor</span>
            <span>
              {app.servidor?.nombre} · {app.servidor?.modo === 'directo' ? app.servidor.host : `por la red privada (${app.servidor?.nombre_equipo})`}
            </span>
          </div>
          <span className="pequeno tenue">Versión de la app {app.version}</span>
        </div>
        <div className="fila">
          <button className="boton" onClick={salir}>
            Cerrar sesión
          </button>
          <button
            className="boton peligro"
            onClick={async () => {
              if (await confirmar('¿Desconectar este equipo de la biblioteca? Necesitarás un código de invitación nuevo para volver.')) {
                await olvidarServidor();
                location.reload();
              }
            }}
          >
            Desconectar este equipo
          </button>
        </div>
      </div>

      {servicio.puede(yo, 'colaborador') && (
        <div className="tarjeta fila entre" style={{ flexWrap: 'wrap', gap: 12 }}>
          <span className="tenue">Las consolas, las etiquetas, el registro y (si eres admin) las cuentas de los amigos están en Administrar.</span>
          <button className="boton" onClick={() => ir({ p: 'administrar' })}>
            Ir a Administrar
          </button>
        </div>
      )}
    </>
  );
}

