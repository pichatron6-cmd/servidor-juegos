import { describe, expect, it } from 'vitest';
import { vecino } from './Teclado.tsx';

const caja = (x: number, y: number, w = 100, h = 100) => ({ left: x, top: y, right: x + w, bottom: y + h, width: w, height: h }) as DOMRect;
const el = (n: string) => ({ n }) as unknown as HTMLElement;

describe('navegación con teclado', () => {
  // Fila de tres tarjetas y un botón debajo de la segunda.
  const a = { el: el('a'), r: caja(0, 0) };
  const b = { el: el('b'), r: caja(120, 0) };
  const c = { el: el('c'), r: caja(240, 0) };
  const abajo = { el: el('abajo'), r: caja(130, 200, 80, 40) };
  const todos = [a, b, c, abajo];

  it('va al vecino de la fila', () => {
    expect(vecino(b.r, 'derecha', todos)).toBe(c.el);
    expect(vecino(b.r, 'izquierda', todos)).toBe(a.el);
    expect(vecino(a.r, 'izquierda', todos)).toBeNull();
  });
  it('baja al más alineado y vuelve', () => {
    expect(vecino(a.r, 'abajo', todos)).toBe(abajo.el);
    expect(vecino(abajo.r, 'arriba', todos)).toBe(b.el);
  });
});
