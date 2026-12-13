// Emuladores que el grupo añade a mano porque no están en el catálogo. Se
// guardan el nombre, la web, el repositorio de GitHub (si publica ahí, para
// avisar de versiones y descargarlo), los sistemas y cómo se le pasa el juego.
// Cada persona elige luego su programa en la app.
import { Hono } from 'hono';
import type { DB } from '../db.ts';
import { registrarActividad } from '../db.ts';
import { requiere, type Variables } from '../auth.ts';
import type { Catalogo, Emulador, Sistema } from '../emuladores.ts';
import { emuladoresPropios } from '../emuladores.ts';
import { cuerpo, error, texto } from '../util.ts';
import { SLUG_VALIDO } from './consolas.ts';

const SISTEMAS: Sistema[] = ['windows', 'linux', 'macos', 'android'];
const REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

/** Id a partir del nombre: "Mi Emu 2" → "mi-emu-2". */
export function idDeNombre(nombre: string): string {
  return nombre
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

interface Comprobador {
  comprobarUno: (e: Emulador) => Promise<void>;
  listar: () => Array<{ id: string }>;
}

function web(v: unknown): string | null {
  const w = texto(v, 'web', 300, true);
  if (w && !/^https?:\/\//.test(w)) error(400, 'La web tiene que empezar por http:// o https://');
  return w;
}

function github(v: unknown): string | null {
  let g = texto(v, 'github', 200, true);
  if (!g) return null;
  g = g.replace(/^https?:\/\/github\.com\//, '').replace(/\/+$/, '').replace(/\.git$/, '');
  if (!REPO.test(g)) error(400, 'GitHub tiene que ser usuario/repositorio, por ejemplo "mgba-emu/mgba"');
  return g;
}

function sistemas(v: unknown): Sistema[] {
  if (!Array.isArray(v) || !v.length) error(400, 'Elige al menos un sistema');
  const lista = [...new Set(v as string[])];
  const malo = lista.find((s) => !SISTEMAS.includes(s as Sistema));
  if (malo) error(400, `Sistema desconocido: ${malo}`);
  return lista as Sistema[];
}

function argumentos(v: unknown): string | null {
  const a = texto(v, 'argumentos', 300, true);
  if (a && !a.includes('{juego}')) error(400, 'Los argumentos tienen que llevar {juego} donde va el juego');
  return a;
}

export function rutasEmuladores(db: DB, catalogo: Catalogo, comprobador: Comprobador) {
  const r = new Hono<{ Variables: Variables }>();
  const delCatalogo = new Set(catalogo.emuladores.map((e) => e.id));
  const buscar = (id: string) => emuladoresPropios(db).find((e) => e.id === id);
  const entrada = (id: string) => comprobador.listar().find((e) => e.id === id);

  // Añade el emulador a la lista de cada consola (al final: el recomendado sigue igual).
  function ponerEnConsolas(id: string, slugs: string[], usuario: string) {
    for (const slug of slugs) {
      const f = db.prepare('SELECT emuladores FROM consolas_info WHERE slug = ?').get(slug) as { emuladores: string | null } | undefined;
      const base = catalogo.consolas[slug]?.emulador;
      const lista: string[] = f?.emuladores ? JSON.parse(f.emuladores) : base ? [base] : [];
      if (lista.includes(id)) continue;
      lista.push(id);
      db.prepare(
        `INSERT INTO consolas_info (slug, emuladores, actualizada_por) VALUES (?, ?, ?)
         ON CONFLICT(slug) DO UPDATE SET emuladores = excluded.emuladores, actualizada_por = excluded.actualizada_por, actualizada_en = datetime('now')`,
      ).run(slug, JSON.stringify(lista), usuario);
    }
  }

  // Lo quita de las consolas que lo usan, menos de las de `salvo`.
  function quitarDeConsolas(id: string, salvo: string[] = []) {
    const filas = db.prepare('SELECT slug, emuladores FROM consolas_info WHERE emuladores IS NOT NULL').all() as Array<{ slug: string; emuladores: string }>;
    for (const f of filas) {
      if (salvo.includes(f.slug)) continue;
      const lista = JSON.parse(f.emuladores) as string[];
      if (lista.includes(id)) db.prepare('UPDATE consolas_info SET emuladores = ? WHERE slug = ?').run(JSON.stringify(lista.filter((e) => e !== id)), f.slug);
    }
  }

  function consolas(v: unknown): string[] {
    if (v === undefined || v === null) return [];
    if (!Array.isArray(v) || v.some((s) => typeof s !== 'string' || !SLUG_VALIDO.test(s))) error(400, 'consolas tiene que ser una lista de carpetas de consola');
    return [...new Set(v as string[])];
  }

  r.post('/', requiere('colaborador'), async (c) => {
    const b = await cuerpo(c);
    const nombre = texto(b.nombre, 'nombre', 60)!;
    const id = typeof b.id === 'string' && b.id ? b.id : idDeNombre(nombre);
    if (!SLUG_VALIDO.test(id)) error(400, 'El nombre tiene que llevar alguna letra o número');
    if (delCatalogo.has(id) || buscar(id)) error(409, `Ya hay un emulador "${id}"`);
    const fila = {
      web: web(b.web),
      github: github(b.github),
      sistemas: sistemas(b.sistemas),
      argumentos: argumentos(b.argumentos),
      nota: texto(b.nota, 'nota', 1000, true),
    };
    const paraConsolas = consolas(b.consolas);
    const usuario = c.get('usuario').nombre;
    db.prepare('INSERT INTO emuladores_propios (id, nombre, web, github, sistemas, argumentos, nota, creado_por) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
      id,
      nombre,
      fila.web,
      fila.github,
      JSON.stringify(fila.sistemas),
      fila.argumentos,
      fila.nota,
      usuario,
    );
    ponerEnConsolas(id, paraConsolas, usuario);
    registrarActividad(db, 'emulador-anadido', usuario, null, { emulador: id, nombre });
    const nuevo = buscar(id)!;
    if (nuevo.github) await comprobador.comprobarUno(nuevo);
    return c.json(entrada(id), 201);
  });

  r.patch('/:id', requiere('colaborador'), async (c) => {
    const id = c.req.param('id');
    const antes = buscar(id);
    if (!antes) error(delCatalogo.has(id) ? 403 : 404, delCatalogo.has(id) ? 'Los emuladores del catálogo no se pueden cambiar' : 'No existe ese emulador');
    const b = await cuerpo(c);
    const cambios: Record<string, string | null> = {};
    if ('nombre' in b) cambios.nombre = texto(b.nombre, 'nombre', 60)!;
    if ('web' in b) cambios.web = web(b.web);
    if ('github' in b) cambios.github = github(b.github);
    if ('sistemas' in b) cambios.sistemas = JSON.stringify(sistemas(b.sistemas));
    if ('argumentos' in b) cambios.argumentos = argumentos(b.argumentos);
    if ('nota' in b) cambios.nota = texto(b.nota, 'nota', 1000, true);
    const campos = Object.keys(cambios);
    if (campos.length) db.prepare(`UPDATE emuladores_propios SET ${campos.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...Object.values(cambios), id);
    const usuario = c.get('usuario').nombre;
    // Con `consolas`, queda exactamente en esas.
    if ('consolas' in b) {
      const lista = consolas(b.consolas);
      quitarDeConsolas(id, lista);
      ponerEnConsolas(id, lista, usuario);
    }
    if ('github' in b) {
      db.prepare('DELETE FROM emulador_versiones WHERE emulador = ?').run(id);
      const ahora = buscar(id)!;
      if (ahora.github) await comprobador.comprobarUno(ahora);
    }
    registrarActividad(db, 'emulador-editado', usuario, null, { emulador: id, nombre: cambios.nombre ?? antes.nombre });
    return c.json(entrada(id));
  });

  r.delete('/:id', requiere('colaborador'), (c) => {
    const id = c.req.param('id');
    const antes = buscar(id);
    if (!antes) error(delCatalogo.has(id) ? 403 : 404, delCatalogo.has(id) ? 'Los emuladores del catálogo no se pueden quitar' : 'No existe ese emulador');
    db.prepare('DELETE FROM emuladores_propios WHERE id = ?').run(id);
    db.prepare('DELETE FROM emulador_versiones WHERE emulador = ?').run(id);
    db.prepare('DELETE FROM emulador_guias WHERE emulador = ?').run(id);
    db.prepare('DELETE FROM emulador_consejos WHERE emulador = ?').run(id);
    db.prepare('UPDATE juego_info SET emulador = NULL WHERE emulador = ?').run(id);
    quitarDeConsolas(id);
    registrarActividad(db, 'emulador-quitado', c.get('usuario').nombre, null, { emulador: id, nombre: antes.nombre });
    return c.json({ ok: true });
  });

  return r;
}
