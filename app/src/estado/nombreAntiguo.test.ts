import { describe, expect, it } from 'vitest';
import { migrarClaves } from './nombreAntiguo.ts';

function almacen(datos: Record<string, string>) {
  const m = new Map(Object.entries(datos));
  return {
    m,
    get length() {
      return m.size;
    },
    key: (i: number) => [...m.keys()][i] ?? null,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
}

describe('paso de El Baúl a Sidape', () => {
  it('copia las claves baul.* a sidape.* y quita las viejas', () => {
    const s = almacen({
      'baul.ajustes': JSON.stringify({ tema: 'dia', nuevoEnElBaul: false }),
      'baul.registro': '[1]',
      'baul.emulador.ps2': 'pcsx2',
      'baul.tablon.visto.3': '42',
      otra: 'x',
    });
    expect(migrarClaves(s)).toBe(4);
    expect([...s.m.keys()].sort()).toEqual(['otra', 'sidape.ajustes', 'sidape.emulador.ps2', 'sidape.registro', 'sidape.tablon.visto.3']);
    expect(JSON.parse(s.m.get('sidape.ajustes')!)).toEqual({ tema: 'dia', nuevoEnSidape: false });
    expect(s.m.get('sidape.tablon.visto.3')).toBe('42');
    expect(migrarClaves(s)).toBe(0);
  });

  it('no pisa lo que ya se guardó con el nombre nuevo', () => {
    const s = almacen({ 'baul.registro': 'viejo', 'sidape.registro': 'nuevo' });
    migrarClaves(s);
    expect(s.m.get('sidape.registro')).toBe('nuevo');
    expect(s.m.has('baul.registro')).toBe(false);
  });
});
