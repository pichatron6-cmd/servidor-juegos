import { describe, expect, it } from 'vitest';
import { POR_DEFECTO, limpiar } from './ajustes.ts';
import { sinSecretos } from './registro.ts';
import { formatoHora } from '../util/formato.ts';

describe('ajustes', () => {
  it('corrige valores raros guardados', () => {
    const a = limpiar({ ...POR_DEFECTO, tema: 'inventado' as never, acento: 'rojo', escala: 9, tarjetas: 'x' as never, alAbrir: 'perfil' as never });
    expect(a.tema).toBe('noche');
    expect(a.acento).toBe('#ff8a3d');
    expect(a.escala).toBe(1.25);
    expect(a.tarjetas).toBe('normales');
    expect(a.alAbrir).toBe('inicio');
  });

  it('formatea la hora en 24 y 12 horas', () => {
    const d = new Date(2026, 0, 1, 15, 4, 9);
    expect(formatoHora(d, true, false)).toBe('15:04');
    expect(formatoHora(d, true, true)).toBe('15:04:09');
    expect(formatoHora(d, false, false)).toMatch(/03:04/);
  });
});

describe('registro', () => {
  it('no guarda tokens, claves ni códigos', () => {
    expect(sinSecretos('Authorization: Bearer abc.def-123')).not.toContain('abc.def');
    expect(sinSecretos('clave tskey-auth-k123-secreto')).toBe('clave tskey-…');
    expect(sinSecretos('código BIBLIO1.eyJ2IjoxfQ')).toBe('código BIBLIO1.…');
    expect(sinSecretos('password=hunter22 y más')).toBe('password=… y más');
  });
});
