import { describe, expect, it } from 'vitest';
import { normalizar } from './Sugerencias.tsx';

describe('normalizar', () => {
  it('quita acentos, mayúsculas y signos para detectar juegos repetidos', () => {
    expect(normalizar('  Pokémon: Edición Oro! ')).toBe('pokemon edicion oro');
    expect(normalizar('Zelda - Ocarina of Time')).toBe(normalizar('zelda ocarina of time'));
  });
  it('deja vacío un título sin letras ni números', () => {
    expect(normalizar('¿¡ !?')).toBe('');
  });
});
