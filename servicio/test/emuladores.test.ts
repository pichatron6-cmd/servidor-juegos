import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { cargarCatalogo, elegirDescargas } from '../src/emuladores.ts';

const catalogo = cargarCatalogo(fileURLToPath(new URL('../catalogo/emuladores.json', import.meta.url)));
const release = (nombres: string[]) => ({
  tag_name: '1.1',
  html_url: 'https://github.com/x/y/releases/tag/1.1',
  published_at: '2026-01-01T00:00:00Z',
  assets: nombres.map((name) => ({ name, browser_download_url: `https://x/${name}`, size: 1 })),
});

test('melonDS: se elige la versión x86_64 aunque la de ARM salga antes', () => {
  const melon = catalogo.emuladores.find((e) => e.id === 'melonds')!;
  // Orden alfabético, como en la publicación 1.1 de melonDS.
  const r = release([
    'melonDS-1.1-appimage-aarch64.zip',
    'melonDS-1.1-appimage-x86_64.zip',
    'melonDS-1.1-freebsd-x86_64.zip',
    'melonDS-1.1-macOS-universal.zip',
    'melonDS-1.1-ubuntu-aarch64.zip',
    'melonDS-1.1-ubuntu-x86_64.zip',
    'melonDS-1.1-windows-aarch64.zip',
    'melonDS-1.1-windows-x86_64.zip',
  ]);
  assert.deepEqual(
    elegirDescargas(melon, null, r).map((d) => [d.sistema, d.nombre]),
    [
      ['windows', 'melonDS-1.1-windows-x86_64.zip'],
      ['linux', 'melonDS-1.1-appimage-x86_64.zip'],
      ['macos', 'melonDS-1.1-macOS-universal.zip'],
    ],
  );
});

test('con las expresiones genéricas tampoco se eligen binarios ARM en Windows ni Linux', () => {
  const e = { id: 'x', nombre: 'X', web: '', github: 'x/y', sistemas: ['windows', 'linux', 'macos'] as const, necesita: null };
  const r = release(['x-windows-arm64.zip', 'x-windows-x64.zip', 'x-aarch64.AppImage', 'x-x86_64.AppImage', 'x-macos-arm64.dmg']);
  assert.deepEqual(
    elegirDescargas({ ...e, sistemas: [...e.sistemas] }, null, r).map((d) => d.nombre),
    ['x-windows-x64.zip', 'x-x86_64.AppImage', 'x-macos-arm64.dmg'],
  );
});

test('todos los emuladores del catálogo tienen guía de base', async () => {
  const { GUIAS_BASE } = await import('../src/guiasBase.ts');
  const sin = catalogo.emuladores.filter((e) => !GUIAS_BASE[e.id]).map((e) => e.id);
  assert.deepEqual(sin, []);
});
