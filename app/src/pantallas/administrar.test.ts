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
    expect(t).toContain('Estoy en la red de casa');
  });

  it('da la dirección de casa al amigo sin código', async () => {
    const { direccionCasa } = await import('./Administrar.tsx');
    expect(direccionCasa({ modo: 'directo', host: '192.168.1.10', puerto: 80 })).toBe('http://192.168.1.10');
    expect(direccionCasa({ modo: 'directo', host: 'http://servidor/', puerto: 0 })).toBe('http://servidor');
    expect(direccionCasa({ modo: 'directo', host: 'sidape', puerto: 8080 })).toBe('http://sidape:8080');
    expect(direccionCasa({ modo: 'tailscale', host: '100.64.0.1', puerto: 80 })).toBe('http://servidor');
    const t = textoParaAmigo({ usuario: 'lucia', contrasena: 'abcdef', codigo: null, biblioteca: 'B', direccion: 'http://sidape' });
    expect(t).toContain('http://sidape');
  });
});

describe('mensajes de RomM', () => {
  it('traduce los errores más comunes', async () => {
    const { msg } = await import('./Administrar.tsx');
    expect(msg(new Error('Username lucia already exists'))).toBe('Ya existe una cuenta llamada «lucia».');
    expect(msg(new Error('Algo raro'))).toBe('Algo raro');
  });
});

describe('permiso de cada cuenta', () => {
  it('combina el rol de RomM, el grupo Editor y el rol de colaborador', async () => {
    const { permisoDe } = await import('./Administrar.tsx');
    const roles = [{ usuario_id: 3, nivel: 'colaborador' }];
    expect(permisoDe({ id: 1, role: 'admin', permission_group_id: null }, 2, roles)).toBe('admin');
    expect(permisoDe({ id: 3, role: 'user', permission_group_id: 2 }, 2, roles)).toBe('colaborador');
    expect(permisoDe({ id: 4, role: 'user', permission_group_id: 2 }, 2, roles)).toBe('subir');
    expect(permisoDe({ id: 5, role: 'user', permission_group_id: 1 }, 2, roles)).toBe('jugar');
    expect(permisoDe({ id: 5, role: 'user', permission_group_id: 1 }, null, [])).toBe('jugar');
  });
});
