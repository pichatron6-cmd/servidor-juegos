import { describe, expect, it } from 'vitest';
import { contrasenaNueva, textoParaAmigo } from './Administrar.tsx';

describe('administrar', () => {
  it('genera contraseñas fáciles de dictar y válidas para RomM', () => {
    for (let i = 0; i < 50; i++) {
      const c = contrasenaNueva();
      expect(c).toMatch(/^[a-km-np-z]{4}-[a-km-np-z]{4}-[2-9]{2}$/);
      expect(c.length).toBeGreaterThanOrEqual(6);
    }
  });

  it('el texto para el amigo lleva el código, el usuario y la contraseña', () => {
    const t = textoParaAmigo({ usuario: 'lucia', contrasena: 'abcd-efgh-23', codigo: 'BIBLIO1.xyz', biblioteca: 'Biblioteca' });
    expect(t).toContain('BIBLIO1.xyz');
    expect(t).toContain('«lucia»');
    expect(t).toContain('«abcd-efgh-23»');
    expect(t).toContain('Tengo un código de invitación');
  });

  it('sin código no habla de invitación', () => {
    const t = textoParaAmigo({ usuario: 'lucia', contrasena: 'abcdef', codigo: null, biblioteca: 'Biblioteca' });
    expect(t).not.toContain('invitación');
  });
});

describe('mensajes de RomM', () => {
  it('traduce los errores más comunes', async () => {
    const { msg } = await import('./Administrar.tsx');
    expect(msg(new Error('Username lucia already exists'))).toBe('Ya existe una cuenta llamada «lucia».');
    expect(msg(new Error('Algo raro'))).toBe('Algo raro');
  });
});
