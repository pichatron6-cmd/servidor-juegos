import { open } from '@tauri-apps/plugin-dialog';
import { useEffect, useState, type FormEvent } from 'react';
import * as nucleo from '../api/nucleo.ts';
import { conectarDirecto, conectarInvitacion, enTauri, escuchar, estadoApp, iniciarSesion, type EstadoApp } from '../api/plataforma.ts';

type Paso = 'servidor' | 'sesion' | 'carpeta';

export function Bienvenida({ paso: inicial, app, alTerminar }: { paso: 'servidor' | 'sesion'; app: EstadoApp; alTerminar: () => void }) {
  const [paso, setPaso] = useState<Paso>(inicial);
  const [estadoActual, setEstadoActual] = useState(app);
  return (
    <div className="bienvenida">
      <div className="caja">
        <div className="col" style={{ gap: 4 }}>
          <span className="tenue pequeno">La Estantería</span>
          <h1>{paso === 'servidor' ? 'Bienvenido' : paso === 'sesion' ? 'Entra con tu cuenta' : 'Dónde guardar los juegos'}</h1>
        </div>
        {paso === 'servidor' && (
          <PasoServidor
            alConectar={async () => {
              setEstadoActual(await estadoApp());
              setPaso('sesion');
            }}
          />
        )}
        {paso === 'sesion' && (
          <PasoSesion
            nombre={estadoActual.servidor?.nombre}
            alEntrar={() => (enTauri ? setPaso('carpeta') : alTerminar())}
            cambiarServidor={() => setPaso('servidor')}
          />
        )}
        {paso === 'carpeta' && <PasoCarpeta actual={estadoActual.carpeta_juegos} alTerminar={alTerminar} />}
        <p className="tenue pequeno" style={{ margin: 0 }}>
          La biblioteca es para copias de juegos que cada persona tiene legalmente. Las BIOS y el firmware no se comparten.
        </p>
      </div>
    </div>
  );
}

function PasoServidor({ alConectar }: { alConectar: () => void }) {
  const [modo, setModo] = useState<'invitacion' | 'casa'>('invitacion');
  const [codigo, setCodigo] = useState('');
  const [url, setUrl] = useState('http://servidor');
  const [ocupado, setOcupado] = useState(false);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => escuchar<string>('conexion-estado', setMensaje), []);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setOcupado(true);
    setError(null);
    setMensaje(modo === 'invitacion' ? 'Conectando con la red privada…' : 'Buscando el servidor…');
    try {
      if (modo === 'invitacion') await conectarInvitacion(codigo);
      else await conectarDirecto(url);
      alConectar();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setOcupado(false);
      setMensaje(null);
    }
  }

  return (
    <form className="col" style={{ gap: 16 }} onSubmit={enviar}>
      <div className="pestanas" role="tablist">
        <button type="button" role="tab" aria-selected={modo === 'invitacion'} className={`chip${modo === 'invitacion' ? ' activa' : ''}`} onClick={() => setModo('invitacion')}>
          Tengo un código de invitación
        </button>
        <button type="button" role="tab" aria-selected={modo === 'casa'} className={`chip${modo === 'casa' ? ' activa' : ''}`} onClick={() => setModo('casa')}>
          Estoy en la red de casa
        </button>
      </div>
      {modo === 'invitacion' ? (
        <label className="campo">
          <span>Pega el código que te han pasado (empieza por BIBLIO1.)</span>
          <textarea className="entrada codigo" value={codigo} onChange={(e) => setCodigo(e.target.value)} placeholder="BIBLIO1.eyJ2Ijox…" required autoFocus spellCheck={false} />
        </label>
      ) : (
        <label className="campo">
          <span>Dirección del servidor</span>
          <input className="entrada" value={url} onChange={(e) => setUrl(e.target.value)} required />
        </label>
      )}
      {mensaje && <div className="aviso-caja">{mensaje}</div>}
      {error && <div className="error-caja">{error}</div>}
      <button className="boton primario grande" disabled={ocupado}>
        {ocupado ? 'Conectando…' : 'Conectar'}
      </button>
      {modo === 'invitacion' && <p className="tenue pequeno" style={{ margin: 0 }}>El código sirve una sola vez. La app guarda la conexión y no tendrás que volver a pegarlo.</p>}
    </form>
  );
}

function PasoSesion({ nombre, alEntrar, cambiarServidor }: { nombre?: string; alEntrar: () => void; cambiarServidor: () => void }) {
  const [usuario, setUsuario] = useState('');
  const [clave, setClave] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setOcupado(true);
    setError(null);
    try {
      await iniciarSesion(usuario.trim(), clave);
      alEntrar();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <form className="col" style={{ gap: 16 }} onSubmit={enviar}>
      <p className="tenue" style={{ margin: 0 }}>
        Conectado a <b style={{ color: '#fff' }}>{nombre ?? 'la biblioteca'}</b>. Usa la cuenta de RomM que te han creado.
      </p>
      <label className="campo">
        <span>Usuario</span>
        <input className="entrada" value={usuario} onChange={(e) => setUsuario(e.target.value)} autoComplete="username" required autoFocus />
      </label>
      <label className="campo">
        <span>Contraseña</span>
        <input className="entrada" type="password" value={clave} onChange={(e) => setClave(e.target.value)} autoComplete="current-password" required />
      </label>
      {error && <div className="error-caja">{error}</div>}
      <button className="boton primario grande" disabled={ocupado}>
        {ocupado ? 'Entrando…' : 'Entrar'}
      </button>
      <button type="button" className="boton texto" onClick={cambiarServidor}>
        Conectar con otro código de invitación
      </button>
    </form>
  );
}

function PasoCarpeta({ actual, alTerminar }: { actual: string | null; alTerminar: () => void }) {
  const [carpeta, setCarpeta] = useState(actual);
  const [error, setError] = useState<string | null>(null);

  async function elegir() {
    const r = await open({ directory: true, title: 'Carpeta para los juegos' });
    if (typeof r === 'string') setCarpeta(r);
  }
  async function seguir() {
    try {
      if (carpeta) await nucleo.fijarCarpetaJuegos(carpeta);
      alTerminar();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }
  return (
    <div className="col" style={{ gap: 16 }}>
      <p className="tenue" style={{ margin: 0 }}>
        Los juegos que descargues se guardan aquí, en una carpeta por consola. Un juego de PS3 o PS4 puede ocupar decenas de GB: elige un disco con sitio.
      </p>
      <div className="elemento">
        <div className="crece">
          <span className="codigo">{carpeta ?? 'Sin elegir'}</span>
        </div>
        <button className="boton" onClick={elegir}>
          Cambiar
        </button>
      </div>
      {error && <div className="error-caja">{error}</div>}
      <button className="boton primario grande" onClick={seguir} disabled={!carpeta}>
        Entrar en la biblioteca
      </button>
    </div>
  );
}
