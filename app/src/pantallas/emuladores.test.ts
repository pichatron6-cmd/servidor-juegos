import { describe, expect, it } from 'vitest';
import { versionLegible } from './Emuladores.tsx';

describe('versionLegible', () => {
  it('recorta los hashes y quita «latest»', () => {
    expect(versionLegible('build-33afa21ffc9df88724b54fe610661dff569353ef')).toBe('33afa21');
    expect(versionLegible('latest')).toBe('');
    expect(versionLegible('v2.4.0')).toBe('v2.4.0');
    expect(versionLegible(null)).toBe('');
  });
});
