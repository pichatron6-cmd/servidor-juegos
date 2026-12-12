// Aviso de versión nueva de la app en la barra superior. Se mira al entrar y cada 6 horas.
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import * as nucleo from '../api/nucleo.ts';
import { useApp } from '../estado/contexto.tsx';
import { porcentaje } from '../util/formato.ts';

export function AvisoActualizacion() {
  const { app } = useApp();
  const novedad = useQuery({
    queryKey: ['actualizacion'],
    queryFn: nucleo.buscarActualizacion,
    enabled: app.actualizable,
    refetchInterval: 6 * 3600_000,
    retry: false,
  });
  const [avance, setAvance] = useState<{ hechos: number; total: number | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => nucleo.alAvanceActualizacion(setAvance), []);

  const n = novedad.data;
  if (!n) return null;
  if (error) {
    return (
      <button className="aviso-partidas aviso" onClick={() => setError(null)} title="Cerrar">
        {error}
      </button>
    );
  }
  if (avance) {
    return <span className="aviso-partidas bien">Actualizando a la {n.version}… {avance.total ? `${porcentaje(avance.hechos, avance.total)} %` : ''}</span>;
  }
  return (
    <button
      className="aviso-partidas bien"
      title={n.notas ?? undefined}
      onClick={async () => {
        setAvance({ hechos: 0, total: null });
        try {
          await nucleo.instalarActualizacion();
        } catch (e) {
          setAvance(null);
          setError(e instanceof Error ? e.message : String(e));
        }
      }}
    >
      Versión {n.version} disponible · Actualizar y reiniciar
    </button>
  );
}
