import { describe, expect, it } from 'vitest';
import { sinProveedores } from './Subir.tsx';

describe('sinProveedores', () => {
  it('reconoce el error de RomM sin claves de metadatos', () => {
    expect(sinProveedores(new Error('No metadata providers enabled'))).toBe(true);
    expect(sinProveedores(new Error('Error 500'))).toBe(false);
    expect(sinProveedores(null)).toBe(false);
  });
});
