// Base de datos SQLite del servicio. Usa el módulo node:sqlite que trae Node,
// así la imagen no necesita compilar nada nativo.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export type DB = DatabaseSync;

const MIGRACIONES: string[] = [
  // 1: esquema inicial
  `
  CREATE TABLE etiquetas (
    id          INTEGER PRIMARY KEY,
    nombre      TEXT NOT NULL UNIQUE COLLATE NOCASE,
    categoria   TEXT NOT NULL DEFAULT 'grupo',
    color       TEXT,
    creada_por  TEXT,
    creada_en   TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE juego_etiquetas (
    rom_id       INTEGER NOT NULL,
    etiqueta_id  INTEGER NOT NULL REFERENCES etiquetas(id) ON DELETE CASCADE,
    marcada_por  TEXT,
    marcada_en   TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (rom_id, etiqueta_id)
  );
  CREATE INDEX juego_etiquetas_etiqueta ON juego_etiquetas(etiqueta_id);

  CREATE TABLE juego_info (
    rom_id          INTEGER PRIMARY KEY,
    emulador        TEXT,
    ajustes         TEXT,
    subido_por      TEXT,
    actualizado_por TEXT,
    actualizado_en  TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX juego_info_subido_por ON juego_info(subido_por);

  CREATE TABLE notas (
    id          INTEGER PRIMARY KEY,
    rom_id      INTEGER NOT NULL,
    autor       TEXT NOT NULL,
    texto       TEXT NOT NULL,
    creada_en   TEXT NOT NULL DEFAULT (datetime('now')),
    editada_en  TEXT
  );
  CREATE INDEX notas_rom ON notas(rom_id);

  CREATE TABLE actividad (
    id         INTEGER PRIMARY KEY,
    tipo       TEXT NOT NULL,
    usuario    TEXT NOT NULL,
    rom_id     INTEGER,
    detalle    TEXT,
    creada_en  TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX actividad_fecha ON actividad(creada_en DESC);

  CREATE TABLE destacados (
    id         INTEGER PRIMARY KEY,
    rom_id     INTEGER NOT NULL,
    texto      TEXT,
    puesto_por TEXT NOT NULL,
    desde      TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE invitaciones (
    id          INTEGER PRIMARY KEY,
    para        TEXT NOT NULL,
    creada_por  TEXT NOT NULL,
    creada_en   TEXT NOT NULL DEFAULT (datetime('now')),
    expira_en   TEXT,
    ts_clave_id TEXT,
    origen      TEXT NOT NULL,
    estado      TEXT NOT NULL DEFAULT 'activa'
  );

  CREATE TABLE emulador_versiones (
    emulador     TEXT PRIMARY KEY,
    version      TEXT,
    publicada_en TEXT,
    pagina       TEXT,
    descargas    TEXT,
    error        TEXT,
    comprobado_en TEXT NOT NULL
  );
  `,
  // 2: partidas guardadas de cada persona, por emulador
  `
  CREATE TABLE partidas (
    usuario_id  INTEGER NOT NULL,
    usuario     TEXT NOT NULL,
    emulador    TEXT NOT NULL,
    version     INTEGER NOT NULL,
    tamano      INTEGER NOT NULL,
    sha256      TEXT NOT NULL,
    equipo      TEXT,
    creada_en   TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (usuario_id, emulador, version)
  );
  `,
  // 2: rol colaborador (RomM solo distingue admin y usuario; este rol lo lleva el servicio)
  `
  CREATE TABLE roles (
    usuario_id  INTEGER PRIMARY KEY,
    usuario     TEXT NOT NULL,
    nivel       TEXT NOT NULL CHECK (nivel IN ('colaborador')),
    puesto_por  TEXT NOT NULL,
    puesto_en   TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX actividad_tipo ON actividad(tipo, creada_en DESC);
  CREATE INDEX actividad_usuario ON actividad(usuario, creada_en DESC);
  `,
  // 3: información de cada consola editada por el grupo
  `
  CREATE TABLE consolas_info (
    slug            TEXT PRIMARY KEY,
    nombre          TEXT,
    corto           TEXT,
    color           TEXT,
    descripcion     TEXT,
    guias           TEXT,
    emuladores      TEXT,
    bios            INTEGER,
    imagen          TEXT,
    actualizada_por TEXT NOT NULL,
    actualizada_en  TEXT NOT NULL DEFAULT (datetime('now'))
  );
  `,
  // 4: sugerencias de juegos y partidas guardadas subidas a mano para un juego
  `
  CREATE TABLE sugerencias (
    id             INTEGER PRIMARY KEY,
    titulo         TEXT NOT NULL,
    consola        TEXT,
    comentario     TEXT,
    usuario_id     INTEGER NOT NULL,
    usuario        TEXT NOT NULL,
    estado         TEXT NOT NULL DEFAULT 'abierta' CHECK (estado IN ('abierta', 'aceptada', 'rechazada', 'subida')),
    respuesta      TEXT,
    respondida_por TEXT,
    rom_id         INTEGER,
    creada_en      TEXT NOT NULL DEFAULT (datetime('now')),
    actualizada_en TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX sugerencias_estado ON sugerencias(estado, creada_en DESC);

  CREATE TABLE sugerencia_votos (
    sugerencia_id INTEGER NOT NULL REFERENCES sugerencias(id) ON DELETE CASCADE,
    usuario_id    INTEGER NOT NULL,
    usuario       TEXT NOT NULL,
    PRIMARY KEY (sugerencia_id, usuario_id)
  );

  CREATE TABLE sugerencia_comentarios (
    id            INTEGER PRIMARY KEY,
    sugerencia_id INTEGER NOT NULL REFERENCES sugerencias(id) ON DELETE CASCADE,
    usuario       TEXT NOT NULL,
    texto         TEXT NOT NULL,
    creada_en     TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX sugerencia_comentarios_s ON sugerencia_comentarios(sugerencia_id, id);

  CREATE TABLE partidas_juego (
    id          INTEGER PRIMARY KEY,
    rom_id      INTEGER NOT NULL,
    usuario_id  INTEGER NOT NULL,
    usuario     TEXT NOT NULL,
    nombre      TEXT NOT NULL,
    tamano      INTEGER NOT NULL,
    sha256      TEXT NOT NULL,
    nota        TEXT,
    compartida  INTEGER NOT NULL DEFAULT 0,
    creada_en   TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX partidas_juego_rom ON partidas_juego(rom_id, id DESC);
  `,
  // 5: emuladores que el grupo añade a mano (los que no están en el catálogo)
  `
  CREATE TABLE emuladores_propios (
    id          TEXT PRIMARY KEY,
    nombre      TEXT NOT NULL,
    web         TEXT,
    github      TEXT,
    sistemas    TEXT NOT NULL,
    argumentos  TEXT,
    nota        TEXT,
    creado_por  TEXT NOT NULL,
    creado_en   TEXT NOT NULL DEFAULT (datetime('now'))
  );
  `,
  // 6: tablón de mensajes del grupo
  `
  CREATE TABLE tablon (
    id          INTEGER PRIMARY KEY,
    usuario_id  INTEGER NOT NULL,
    usuario     TEXT NOT NULL,
    texto       TEXT NOT NULL,
    fijado      INTEGER NOT NULL DEFAULT 0,
    fijado_por  TEXT,
    creado_en   TEXT NOT NULL DEFAULT (datetime('now')),
    editado_en  TEXT
  );
  CREATE INDEX tablon_fijado ON tablon(fijado) WHERE fijado = 1;
  `,
  // 7: guías de los emuladores (texto que escribe el grupo) y consejos con votos
  `
  CREATE TABLE emulador_guias (
    emulador    TEXT PRIMARY KEY,
    texto       TEXT NOT NULL,
    editado_por TEXT NOT NULL,
    editado_en  TEXT NOT NULL DEFAULT (datetime('now')),
    ediciones   INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE emulador_consejos (
    id          INTEGER PRIMARY KEY,
    emulador    TEXT NOT NULL,
    tipo        TEXT NOT NULL,
    texto       TEXT NOT NULL,
    usuario_id  INTEGER NOT NULL,
    usuario     TEXT NOT NULL,
    creado_en   TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX emulador_consejos_emu ON emulador_consejos(emulador);

  CREATE TABLE emulador_consejo_votos (
    consejo_id  INTEGER NOT NULL REFERENCES emulador_consejos(id) ON DELETE CASCADE,
    usuario_id  INTEGER NOT NULL,
    PRIMARY KEY (consejo_id, usuario_id)
  );
  `,
  // 2: cómo se coloca la portada de cada juego en su recuadro (igual para todos)
  `
  CREATE TABLE juego_portada (
    rom_id          INTEGER PRIMARY KEY,
    modo            TEXT NOT NULL CHECK (modo IN ('encajar', 'rellenar')),
    zoom            REAL NOT NULL DEFAULT 1,
    x               REAL NOT NULL DEFAULT 50,
    y               REAL NOT NULL DEFAULT 50,
    actualizado_por TEXT,
    actualizado_en  TEXT NOT NULL DEFAULT (datetime('now'))
  );
  `,
  // La app pasó de llamarse El Baúl a Sidape: las guías y consejos escritos por el grupo también
  `
  UPDATE emulador_guias SET texto = replace(texto, 'El Baúl', 'Sidape') WHERE texto LIKE '%El Baúl%';
  UPDATE emulador_consejos SET texto = replace(texto, 'El Baúl', 'Sidape') WHERE texto LIKE '%El Baúl%';
  `,
];

// Etiquetas iniciales, las del diseño de la app.
const ETIQUETAS_INICIALES: Array<[string, string]> = [
  ['Multijugador local', 'como-se-juega'],
  ['Cooperativo', 'como-se-juega'],
  ['Corto (menos de 10 h)', 'como-se-juega'],
  ['Funciona perfecto', 'estado-emulador'],
  ['Tiene fallos', 'estado-emulador'],
  ['Con parches o mods', 'estado-emulador'],
  ['En español', 'grupo'],
  ['Recomendado', 'grupo'],
];

export function abrirDB(ruta: string): DB {
  if (ruta !== ':memory:') mkdirSync(dirname(ruta), { recursive: true });
  const db = new DatabaseSync(ruta);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  migrar(db);
  return db;
}

function migrar(db: DB): void {
  const version = (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
  for (let i = version; i < MIGRACIONES.length; i++) {
    db.exec('BEGIN');
    try {
      db.exec(MIGRACIONES[i]);
      if (i === 0) {
        const ins = db.prepare('INSERT INTO etiquetas (nombre, categoria, creada_por) VALUES (?, ?, ?)');
        for (const [nombre, cat] of ETIQUETAS_INICIALES) ins.run(nombre, cat, 'sistema');
      }
      db.exec(`PRAGMA user_version = ${i + 1}`);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
}

export function enTransaccion<T>(db: DB, fn: () => T): T {
  db.exec('BEGIN');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

export function registrarActividad(
  db: DB,
  tipo: string,
  usuario: string,
  romId: number | null,
  detalle?: Record<string, unknown>,
): void {
  db.prepare('INSERT INTO actividad (tipo, usuario, rom_id, detalle) VALUES (?, ?, ?, ?)').run(
    tipo,
    usuario,
    romId,
    detalle ? JSON.stringify(detalle) : null,
  );
}
