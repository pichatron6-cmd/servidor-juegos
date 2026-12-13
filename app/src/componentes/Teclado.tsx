// Manejo con el teclado, como en el menú de una consola (sin mando).
//
// - Flechas: mueven el foco al elemento más cercano en esa dirección
//   (navegación espacial, sirve en todas las pantallas).
// - Intro: pulsa. Escape: atrás.
//
// Mientras se usa el teclado, el body lleva la clase "modo-teclado" y el foco
// se ve grande; al usar el ratón, se quita.
import { useEffect, useRef } from 'react';

type Dir = 'arriba' | 'abajo' | 'izquierda' | 'derecha';

const ENFOCABLES = 'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]';

function visible(e: HTMLElement): boolean {
  const r = e.getBoundingClientRect();
  if (r.width === 0 || r.height === 0) return false;
  const s = getComputedStyle(e);
  return s.visibility !== 'hidden' && s.display !== 'none';
}

/** El elemento más cercano en la dirección pedida, o null. */
export function vecino(desde: DOMRect, dir: Dir, candidatos: Array<{ el: HTMLElement; r: DOMRect }>): HTMLElement | null {
  const cx = desde.left + desde.width / 2;
  const cy = desde.top + desde.height / 2;
  let mejor: HTMLElement | null = null;
  let mejorPuntos = Infinity;
  for (const { el, r } of candidatos) {
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    let principal: number;
    let lateral: number;
    // Tiene que estar de verdad hacia ese lado (con un pequeño margen).
    if (dir === 'derecha') {
      if (r.left < desde.right - 4) continue;
      principal = r.left - desde.right;
      lateral = Math.abs(y - cy);
    } else if (dir === 'izquierda') {
      if (r.right > desde.left + 4) continue;
      principal = desde.left - r.right;
      lateral = Math.abs(y - cy);
    } else if (dir === 'abajo') {
      if (r.top < desde.bottom - 4) continue;
      principal = r.top - desde.bottom;
      lateral = Math.abs(x - cx);
    } else {
      if (r.bottom > desde.top + 4) continue;
      principal = desde.top - r.bottom;
      lateral = Math.abs(x - cx);
    }
    const puntos = Math.max(0, principal) + lateral * 2;
    if (puntos < mejorPuntos) {
      mejorPuntos = puntos;
      mejor = el;
    }
  }
  return mejor;
}

function mover(dir: Dir) {
  document.body.classList.add('modo-teclado');
  const actual = document.activeElement as HTMLElement | null;
  const todos = [...document.querySelectorAll<HTMLElement>(ENFOCABLES)].filter((e) => e !== actual && visible(e));
  // Si hay una ventana encima (diálogo), solo dentro de ella.
  const dialogo = document.querySelector<HTMLElement>('[role="dialog"]');
  const lista = (dialogo ? todos.filter((e) => dialogo.contains(e)) : todos).map((el) => ({ el, r: el.getBoundingClientRect() }));
  let destino: HTMLElement | null;
  if (!actual || actual === document.body || !visible(actual)) {
    destino = document.querySelector<HTMLElement>('.principal [data-teclado-inicio]') ?? lista.find((c) => c.el.closest('.principal'))?.el ?? lista[0]?.el ?? null;
  } else {
    destino = vecino(actual.getBoundingClientRect(), dir, lista);
  }
  if (destino) {
    destino.focus({ preventScroll: true });
    destino.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  }
}

function escribiendo(e: Element | null): boolean {
  if (!e) return false;
  if (e instanceof HTMLTextAreaElement) return true;
  if (e instanceof HTMLInputElement) return !['button', 'checkbox', 'radio', 'range', 'submit'].includes(e.type);
  return (e as HTMLElement).isContentEditable;
}

const TECLAS: Record<string, Dir> = { ArrowUp: 'arriba', ArrowDown: 'abajo', ArrowLeft: 'izquierda', ArrowRight: 'derecha' };

export function useTeclado(acciones: { atras: () => void }) {
  const ref = useRef(acciones);
  ref.current = acciones;

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const dir = TECLAS[e.key];
      const foco = document.activeElement;
      if (dir) {
        // En un campo de texto, izquierda/derecha mueven el cursor; arriba/abajo salen del campo.
        if (escribiendo(foco) && (dir === 'izquierda' || dir === 'derecha')) return;
        if (foco instanceof HTMLSelectElement) return;
        e.preventDefault();
        mover(dir);
      } else if (e.key === 'Escape' && !document.querySelector('[role="dialog"]')) {
        if (escribiendo(foco)) (foco as HTMLElement).blur();
        else ref.current.atras();
      }
    };
    const raton = () => document.body.classList.remove('modo-teclado');
    window.addEventListener('keydown', tecla);
    window.addEventListener('mousedown', raton);
    return () => {
      window.removeEventListener('keydown', tecla);
      window.removeEventListener('mousedown', raton);
    };
  }, []);
}
