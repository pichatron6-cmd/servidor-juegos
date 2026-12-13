import { describe, expect, it } from 'vitest';
import { escribir, leer, olvidar } from './persistente.ts';

describe('estado persistente', () => {
  it('guarda valores fuera de las pantallas y olvida por prefijo', () => {
    escribir('subir.paso', 3);
    escribir('subir.archivo', { nombre: 'juego.iso' });
    escribir('otra.cosa', true);
    expect(leer('subir.paso')).toBe(3);
    olvidar('subir.');
    expect(leer('subir.paso')).toBeUndefined();
    expect(leer('subir.archivo')).toBeUndefined();
    expect(leer('otra.cosa')).toBe(true);
  });
});
