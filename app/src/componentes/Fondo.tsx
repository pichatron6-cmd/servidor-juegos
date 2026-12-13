// Fondo dinámico, como en el menú de una consola: la imagen del juego o la
// consola elegidos, difuminada detrás de todo. Cada pantalla dice qué poner
// con useFondo(); al cambiar, la imagen nueva aparece encima de la anterior.
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { urlImagen } from '../api/http.ts';
import { useAjustes } from '../estado/ajustes.ts';

export interface DatosFondo {
  /** Ruta de RomM o URL de la imagen */
  imagen?: string | null;
  /** Color de base (el de la consola) */
  color?: string;
}

const Ctx = createContext<(f: DatosFondo) => void>(() => {});

export function ProveedorFondo({ children }: { children: ReactNode }) {
  const [fondo, setFondo] = useState<DatosFondo>({});
  return (
    <Ctx.Provider value={setFondo}>
      <FondoDinamico fondo={fondo} />
      {children}
    </Ctx.Provider>
  );
}

/** Pone el fondo mientras la pantalla está a la vista. */
export function useFondo(f: DatosFondo) {
  const poner = useContext(Ctx);
  useEffect(() => {
    poner(f);
  }, [poner, f.imagen, f.color]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => poner({}), [poner]);
}

interface Capa {
  clave: number;
  url: string | null;
  color: string;
}

function FondoDinamico({ fondo: pedido }: { fondo: DatosFondo }) {
  // Con el fondo dinámico apagado, solo el color del tema.
  const { fondoDinamico } = useAjustes();
  const fondo = fondoDinamico ? pedido : {};
  const [capas, setCapas] = useState<Capa[]>([]);
  useEffect(() => {
    let vivo = true;
    const color = fondo.color ?? '#1a1d24';
    const poner = (url: string | null) =>
      vivo && setCapas((c) => [...c.slice(-1), { clave: (c.at(-1)?.clave ?? 0) + 1, url, color }]);
    if (fondo.imagen) urlImagen(fondo.imagen).then(poner, () => poner(null));
    else poner(null);
    return () => {
      vivo = false;
    };
  }, [fondo.imagen, fondo.color]);
  return (
    <div className="fondo-dinamico" aria-hidden="true">
      {capas.map((c) => (
        <div key={c.clave} className="capa" style={{ backgroundColor: c.color, backgroundImage: c.url ? `url("${c.url}")` : undefined }} />
      ))}
      <div className="velo" />
    </div>
  );
}
