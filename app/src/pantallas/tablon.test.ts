import { describe, expect, it } from 'vitest';
import { trozos } from './Tablon.tsx';

describe('trozos del tablón', () => {
  it('separa los enlaces del texto', () => {
    expect(trozos('Mirad https://ejemplo.com/guia, está bien.')).toEqual([
      { enlace: false, t: 'Mirad ' },
      { enlace: true, t: 'https://ejemplo.com/guia' },
      { enlace: false, t: ', está bien.' },
    ]);
  });
  it('deja igual un texto sin enlaces', () => {
    expect(trozos('hola\nqué tal')).toEqual([{ enlace: false, t: 'hola\nqué tal' }]);
  });
});
