import { describe, expect, it } from 'vitest';
import { bloques } from './marcado.tsx';

describe('marcado de las guías', () => {
  it('separa títulos, listas y párrafos', () => {
    expect(bloques('Intro\nsigue\n\n## Antes\n- uno\n- dos\n1. a\n2. b\n### Sub\nfin')).toEqual([
      { t: 'parrafo', texto: 'Intro\nsigue' },
      { t: 'titulo', nivel: 2, texto: 'Antes' },
      { t: 'lista', ordenada: false, items: ['uno', 'dos'] },
      { t: 'lista', ordenada: true, items: ['a', 'b'] },
      { t: 'titulo', nivel: 3, texto: 'Sub' },
      { t: 'parrafo', texto: 'fin' },
    ]);
  });
  it('no interpreta HTML: queda como texto', () => {
    expect(bloques('<script>alert(1)</script>')).toEqual([{ t: 'parrafo', texto: '<script>alert(1)</script>' }]);
  });
});
