import { open } from '@tauri-apps/plugin-dialog';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import * as nucleo from '../api/nucleo.ts';
import { enTauri, olvidarServidor } from '../api/plataforma.ts';
import * as servicio from '../api/servicio.ts';
import { Avatar, Fallo } from '../componentes/piezas.tsx';
import { useApp, useLocales } from '../estado/contexto.tsx';
import { haceCuanto } from '../util/formato.ts';

const NIVEL: Record<string, string> = {
  admin: 'Administrador: puede invitar, crear etiquetas y destacar juegos.',
  editor: 'Puede subir juegos y editar sus datos.',
  lector: 'Puede ver y descargar juegos. Para subir, pide que te pongan en el grupo Editor de RomM.',
};

export function Perfil() {
  const { yo, app, salir } = useApp();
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
              if (window.confirm('¿Desconectar este equipo de la biblioteca? Necesitarás un código de invitación nuevo para volver.')) {
                await olvidarServidor();
                location.reload();
              }
            }}
          >
            Desconectar este equipo
          </button>
        </div>
      </div>

      {yo.nivel === 'admin' && <Invitaciones />}
    </>
  );
}

function Invitaciones() {
  const qc = useQueryClient();
  const datos = useQuery({ queryKey: ['invitaciones'], queryFn: servicio.invitaciones });
  const [para, setPara] = useState('');
  const [clave, setClave] = useState('');
  const [codigo, setCodigo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  const manual = datos.data && !datos.data.tailscale_configurado;

  async function crear() {
    setError(null);
    setCodigo(null);
    try {
      const r = await servicio.crearInvitacion(para.trim(), manual ? clave.trim() : undefined);
      setCodigo(r.codigo);
      setPara('');
      setClave('');
      qc.invalidateQueries({ queryKey: ['invitaciones'] });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <div className="tarjeta col" style={{ gap: 12 }}>
      <h2>Invitar a un amigo</h2>
      <span className="tenue pequeno">
        El código lleva una clave de Tailscale de un solo uso. Pásaselo por privado: con él, su app entra en la red y solo ve la biblioteca. Después créale su cuenta en RomM.
      </span>
      {datos.error && <Fallo error={datos.error} />}
      <div className="fila" style={{ alignItems: 'flex-end', flexWrap: 'wrap' }}>
        <label className="campo" style={{ width: 220 }}>
          <span>Para</span>
          <input className="entrada" value={para} onChange={(e) => setPara(e.target.value)} placeholder="Nombre del amigo" />
        </label>
        {manual && (
          <label className="campo" style={{ flex: 1, minWidth: 260 }}>
            <span>Clave de Tailscale (un solo uso, preaprobada, tag:amigos)</span>
            <input className="entrada codigo" value={clave} onChange={(e) => setClave(e.target.value)} placeholder="tskey-auth-…" />
          </label>
        )}
        <button className="boton primario" onClick={crear} disabled={!para.trim() || (manual && !clave.trim())}>
          Crear código
        </button>
      </div>
      {manual && <span className="pequeno aviso">El servidor no tiene cliente OAuth de Tailscale: crea la clave a mano en la consola de Tailscale y pégala aquí.</span>}
      {error && <div className="error-caja">{error}</div>}
      {codigo && (
        <div className="aviso-caja col" style={{ gap: 8 }}>
          <span>Código para pasar a tu amigo (solo se enseña ahora):</span>
          <textarea className="entrada codigo" readOnly value={codigo} onFocus={(e) => e.target.select()} />
          <button
            className="boton"
            style={{ alignSelf: 'flex-start' }}
            onClick={async () => {
              await navigator.clipboard.writeText(codigo);
              setCopiado(true);
              setTimeout(() => setCopiado(false), 2000);
            }}
          >
            {copiado ? 'Copiado' : 'Copiar'}
          </button>
        </div>
      )}
      {!!datos.data?.invitaciones.length && (
        <div className="lista">
          {datos.data.invitaciones.slice(0, 10).map((i) => (
            <div key={i.id} className="elemento" style={{ padding: '10px 14px' }}>
              <div className="crece">
                <span>
                  <b>{i.para}</b> <span className="pequeno tenue">· {i.estado} · creada {haceCuanto(i.creada_en)}</span>
                </span>
              </div>
              {i.estado === 'activa' && (
                <button className="boton texto peligro" onClick={async () => (await servicio.revocarInvitacion(i.id), qc.invalidateQueries({ queryKey: ['invitaciones'] }))}>
                  Revocar
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
