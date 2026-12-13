import { describe, expect, test } from 'vitest';
import { ambitosDelToken, permisosCambiados } from './AvisoPermisos.tsx';

const jwt = (datos: object) => `x.${btoa(JSON.stringify(datos)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')}.y`;

describe('permisos de la sesión', () => {
  test('lee los ámbitos del token de RomM', () => {
    expect(ambitosDelToken(jwt({ sub: 'tigrex', scopes: 'roms.read me.read' }))).toEqual(new Set(['roms.read', 'me.read']));
    expect(ambitosDelToken('no-es-un-jwt')).toBeNull();
    expect(ambitosDelToken(jwt({ sub: 'x' }))).toBeNull();
  });
  test('avisa si la cuenta tiene permisos que el token no lleva, o al revés', () => {
    const t = new Set(['roms.read', 'me.read']);
    expect(permisosCambiados(t, ['me.read', 'roms.read'])).toBe(false);
    expect(permisosCambiados(t, ['me.read', 'roms.read', 'roms.write'])).toBe(true);
    expect(permisosCambiados(new Set([...t, 'roms.write']), ['me.read', 'roms.read'])).toBe(true);
  });
});
