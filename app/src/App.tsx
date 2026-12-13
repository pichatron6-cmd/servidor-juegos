import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useState } from 'react';
import { avisarSinSesion } from './api/http.ts';
import { cerrarSesion, ErrorApp, escuchar, estadoApp, SIN_SERVIDOR, SIN_SESION, type EstadoApp } from './api/plataforma.ts';
import * as servicio from './api/servicio.ts';
import { Cargando } from './componentes/piezas.tsx';
import { Marco } from './Marco.tsx';
import { Bienvenida } from './pantallas/Bienvenida.tsx';
import { ProveedorApp, ProveedorTransferencias } from './estado/contexto.tsx';

type Fase =
  | { f: 'arrancando' }
  | { f: 'bienvenida'; paso: 'servidor' | 'sesion'; app: EstadoApp }
  | { f: 'sin_conexion'; app: EstadoApp; error: string }
  | { f: 'dentro'; app: EstadoApp; yo: servicio.Yo };

export function App() {
  const [fase, setFase] = useState<Fase>({ f: 'arrancando' });
  const qc = useQueryClient();

  const arrancar = useCallback(async () => {
    const app = await estadoApp();
    if (!app.servidor) return setFase({ f: 'bienvenida', paso: 'servidor', app });
    try {
      const yo = await servicio.yo();
      setFase({ f: 'dentro', app, yo });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (msg === SIN_SESION || (e instanceof ErrorApp && e.estado === 401)) return setFase({ f: 'bienvenida', paso: 'sesion', app });
      if (msg === SIN_SERVIDOR) return setFase({ f: 'bienvenida', paso: 'servidor', app });
      setFase({ f: 'sin_conexion', app, error: msg });
    }
  }, []);

  useEffect(() => {
    arrancar();
  }, [arrancar]);

  useEffect(() => {
    avisarSinSesion(() => setFase((f) => (f.f === 'dentro' ? { f: 'bienvenida', paso: 'sesion', app: f.app } : f)));
    return escuchar('sesion-cerrada', () => arrancar());
  }, [arrancar]);

  const salir = useCallback(async () => {
    await cerrarSesion();
    qc.clear();
    arrancar();
  }, [arrancar, qc]);

  if (fase.f === 'arrancando') {
    return (
      <div className="bienvenida">
        <Cargando texto="Abriendo la biblioteca…" />
      </div>
    );
  }
  if (fase.f === 'bienvenida') {
    return <Bienvenida paso={fase.paso} app={fase.app} alTerminar={arrancar} />;
  }
  if (fase.f === 'sin_conexion') {
    return (
      <div className="bienvenida">
        <div className="caja">
          <h2>No se llega al servidor</h2>
          <p className="tenue">{fase.error}</p>
          <p className="tenue pequeno">
            Comprueba que tienes internet. Si el problema sigue, puede que el servidor de la biblioteca esté apagado.
          </p>
          <div className="fila">
            <button className="boton primario" onClick={() => (setFase({ f: 'arrancando' }), arrancar())}>
              Reintentar
            </button>
            <button className="boton" onClick={() => setFase({ f: 'bienvenida', paso: 'servidor', app: fase.app })}>
              Cambiar dirección o invitación
            </button>
          </div>
        </div>
      </div>
    );
  }
  return (
    <ProveedorApp yo={fase.yo} app={fase.app} salir={salir}>
      <ProveedorTransferencias>
        <Marco />
      </ProveedorTransferencias>
    </ProveedorApp>
  );
}
