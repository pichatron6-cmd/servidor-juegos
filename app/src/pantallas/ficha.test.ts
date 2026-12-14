import { describe, expect, it } from 'vitest';
import { puedeBorrarJuego } from '../api/servicio.ts';

describe('quién puede borrar un juego del servidor', () => {
  it('el admin, siempre', () => {
    expect(puedeBorrarJuego({ nombre: 'ader', nivel: 'admin' }, 'ana')).toBe(true);
    expect(puedeBorrarJuego({ nombre: 'ader', nivel: 'admin' }, null)).toBe(true);
  });
  it('quien lo subió', () => {
    expect(puedeBorrarJuego({ nombre: 'ana', nivel: 'editor' }, 'ana')).toBe(true);
  });
  it('nadie más, ni un colaborador', () => {
    expect(puedeBorrarJuego({ nombre: 'luis', nivel: 'colaborador' }, 'ana')).toBe(false);
    expect(puedeBorrarJuego({ nombre: 'ana', nivel: 'editor' }, null)).toBe(false);
  });
});
