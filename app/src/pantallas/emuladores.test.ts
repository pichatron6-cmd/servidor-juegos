import { describe, expect, it } from 'vitest';
import { filtrarEmuladores, validarEmulador, versionLegible } from './Emuladores.tsx';
import type { Emulador } from '../api/servicio.ts';

describe('versionLegible', () => {
  it('recorta los hashes y quita «latest»', () => {
    expect(versionLegible('build-33afa21ffc9df88724b54fe610661dff569353ef')).toBe('33afa21');
    expect(versionLegible('latest')).toBe('');
    expect(versionLegible('v2.4.0')).toBe('v2.4.0');
    expect(versionLegible(null)).toBe('');
  });
});

describe('validarEmulador', () => {
  const base = { nombre: 'Mesen', web: 'https://mesen.ca', github: null, sistemas: ['windows'], argumentos: null, nota: null };
  it('acepta un emulador completo', () => {
    expect(validarEmulador(base)).toBeNull();
    expect(validarEmulador({ ...base, github: 'https://github.com/SourMesen/Mesen2', argumentos: '--fullscreen {juego}' })).toBeNull();
  });
  it('explica qué falta', () => {
    expect(validarEmulador({ ...base, nombre: ' ' })).toMatch(/nombre/);
    expect(validarEmulador({ ...base, sistemas: [] })).toMatch(/sistema/);
    expect(validarEmulador({ ...base, web: 'mesen.ca' })).toMatch(/http/);
    expect(validarEmulador({ ...base, github: 'no vale' })).toMatch(/usuario\/repositorio/);
    expect(validarEmulador({ ...base, argumentos: '--fullscreen' })).toMatch(/\{juego\}/);
  });
});

describe('filtrarEmuladores', () => {
  const emu = (id: string, nombre: string, consolas: string[]) => ({ id, nombre, consolas }) as unknown as Emulador;
  const lista = [emu('pcsx2', 'PCSX2', ['ps2']), emu('dolphin', 'Dolphin', ['ngc', 'wii']), emu('retroarch', 'RetroArch', ['nes', 'snes'])];
  const nombres: Record<string, string> = { ps2: 'PlayStation 2', ngc: 'GameCube', wii: 'Wii', nes: 'NES', snes: 'Super Nintendo' };
  const consolasDe = (e: Emulador) => e.consolas.map((c) => nombres[c]).join(', ');
  const ids = (t: string) => filtrarEmuladores(lista, t, consolasDe).map((e) => e.id);
  it('busca por nombre, consola y sin acentos', () => {
    expect(ids('')).toEqual(['pcsx2', 'dolphin', 'retroarch']);
    expect(ids('dolph')).toEqual(['dolphin']);
    expect(ids('gamecube')).toEqual(['dolphin']);
    expect(ids('PlayStation')).toEqual(['pcsx2']);
    expect(ids('súper nintendo')).toEqual(['retroarch']);
    expect(ids('nes')).toEqual(['retroarch']);
    expect(ids('xbox')).toEqual([]);
  });
});
