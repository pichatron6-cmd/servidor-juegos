import { describe, expect, it } from 'vitest';
import { carpetaDe } from './Administrar.tsx';
import { mover } from './EditarConsola.tsx';

describe('consolas editables', () => {
  it('saca la carpeta del nombre', () => {
    expect(carpetaDe('Sega Saturn')).toBe('sega-saturn');
    expect(carpetaDe('  Nintendo Switch 2! ')).toBe('nintendo-switch-2');
    expect(carpetaDe('Máquina Española')).toBe('maquina-espanola');
  });

  it('mueve elementos de la lista sin salirse', () => {
    expect(mover(['a', 'b', 'c'], 1, -1)).toEqual(['b', 'a', 'c']);
    expect(mover(['a', 'b', 'c'], 2, 1)).toEqual(['a', 'b', 'c']);
    expect(mover(['a', 'b', 'c'], 0, 1)).toEqual(['b', 'a', 'c']);
  });
});
