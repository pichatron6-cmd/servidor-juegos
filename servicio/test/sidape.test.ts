import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { abrirDB } from '../src/db.ts';
import { rutasCarpetas } from '../src/rutas/carpetas.ts';

test('las guías escritas con El Baúl pasan a decir Sidape', () => {
  const ruta = join(mkdtempSync(join(tmpdir(), 'sidape-db-')), 'servicio.db');
  let db = abrirDB(ruta);
  const version = (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
  db.prepare("INSERT INTO emulador_guias (emulador, texto, editado_por) VALUES ('pcsx2', 'Abre El Baúl y pulsa Jugar. El Baúl lo hace solo.', 'ader')").run();
  db.prepare("INSERT INTO emulador_consejos (emulador, tipo, texto, usuario_id, usuario) VALUES ('pcsx2', 'truco', 'Desde El Baúl va mejor', 1, 'ader')").run();
  db.exec(`PRAGMA user_version = ${version - 1}`);
  db.close();
  db = abrirDB(ruta);
  assert.equal((db.prepare('SELECT texto FROM emulador_guias').get() as { texto: string }).texto, 'Abre Sidape y pulsa Jugar. Sidape lo hace solo.');
  assert.equal((db.prepare('SELECT texto FROM emulador_consejos').get() as { texto: string }).texto, 'Desde Sidape va mejor');
  db.close();
});

test('las subidas a medias de antes del cambio de nombre no se pierden', () => {
  const libreria = mkdtempSync(join(tmpdir(), 'sidape-lib-'));
  mkdirSync(join(libreria, 'roms'));
  mkdirSync(join(libreria, '.estanteria-subidas', 'una-subida'), { recursive: true });
  rutasCarpetas(libreria);
  assert.deepEqual(readdirSync(join(libreria, '.sidape-subidas')), ['una-subida']);
  assert.ok(!readdirSync(libreria).includes('.estanteria-subidas'));
});
