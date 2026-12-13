import { describe, expect, it } from 'vitest';
import { deducir } from './archivos.ts';
import { bytes, haceCuanto, porcentaje } from './formato.ts';

describe('deducir', () => {
  it('lee título y región del nombre', () => {
    const d = deducir('Okami (Europe) (En,Fr,De,Es,It).iso', 4.1 * 1024 ** 3);
    expect(d.titulo).toBe('Okami');
    expect(d.region).toBe('Europa (PAL)');
    expect(d.consolas[0]).toBe('ps2');
  });
  it('usa la extensión cuando no hay duda', () => {
    expect(deducir('Super Mario Galaxy (USA).rvz', 1e9).consolas).toEqual(['ngc', 'wii']);
    expect(deducir('Patapon.cso', 3e8).consolas).toEqual(['psp']);
  });
  it('se queda con las consolas que tiene el servidor', () => {
    expect(deducir('Juego.rvz', 1e9, ['wii', 'ps2']).consolas).toEqual(['wii']);
    expect(deducir('Juego.rvz', 1e9, ['ps2']).consolas).toEqual(['ngc', 'wii']);
  });
  it('limpia guiones bajos', () => {
    expect(deducir('Gran_Turismo_4.iso', 4e9).titulo).toBe('Gran Turismo 4');
  });
});

describe('formato', () => {
  it('bytes', () => {
    expect(bytes(0)).toBe('0 B');
    expect(bytes(2.4 * 1024 ** 3)).toBe('2,4 GB');
    expect(bytes(512)).toBe('512 B');
  });
  it('haceCuanto con fechas de SQLite en UTC', () => {
    const ahora = Date.parse('2026-12-12T20:00:00Z');
    expect(haceCuanto('2026-12-12 18:00:00', ahora)).toBe('hace 2 h');
    expect(haceCuanto('2026-12-11 12:00:00', ahora)).toBe('ayer');
    expect(haceCuanto('2026-12-12T19:59:30Z', ahora)).toBe('ahora');
  });
  it('porcentaje', () => {
    expect(porcentaje(1, 4)).toBe(25);
    expect(porcentaje(1, 0)).toBe(0);
  });
});

it('deducir: una carpeta no tiene extensión y la consola sale de lo que hay dentro', () => {
  const d = deducir('Juego v1.02 (Europe)', 30e9, ['ps3', 'win'], ['ps3']);
  expect(d.titulo).toBe('Juego v1 02');
  expect(d.region).not.toBeNull();
  expect(d.consolas).toEqual(['ps3']);
});

describe('Nintendo DS y DSi', () => {
  it('reconoce los juegos de DS y DSi por la extensión', () => {
    expect(deducir('Pokemon Platino (Europe).nds', 128 << 20).consolas).toEqual(['nds', 'nintendo-dsi']);
    expect(deducir('Flipnote Studio.dsi', 16 << 20).consolas).toEqual(['nintendo-dsi']);
    expect(deducir('Mario Kart DS.nds', 32 << 20, ['nds', 'snes']).consolas).toEqual(['nds']);
  });
});
