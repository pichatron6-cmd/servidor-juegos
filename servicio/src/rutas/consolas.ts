// Información de cada consola: lo que trae el catálogo (nombre, emulador,
// BIOS) más lo que el grupo ha ido cambiando con el tiempo: nombre, abreviatura,
// color, imagen, descripción, guías y emuladores alternativos. También sirve
// para consolas nuevas que el catálogo no conoce.
import { Hono } from 'hono';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, rmdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { DB } from '../db.ts';
import { registrarActividad } from '../db.ts';
import { requiere, type Variables } from '../auth.ts';
import type { Catalogo } from '../emuladores.ts';
import { todosLosEmuladores } from '../emuladores.ts';
import { cuerpo, error, texto } from '../util.ts';

export const SLUG_VALIDO = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const IMAGEN_MAX = 5 * 1024 * 1024;
const TIPOS: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
const MAX_GUIAS = 30;

export interface Guia {
  titulo: string;
  texto: string;
  enlace?: string | null;
}

export interface InfoConsola {
  nombre: string;
  /** Recomendado: el primero de `emuladores`. Se mantiene por compatibilidad con apps viejas. */
  emulador: string | null;
  emuladores: string[];
  bios: boolean;
  corto: string | null;
  color: string | null;
  descripcion: string | null;
  guias: Guia[];
  /** Ruta de la imagen (con ?v= para que la app no se quede con la vieja) o null. */
  imagen: string | null;
  /** true si el grupo la ha cambiado; false si es la del catálogo tal cual. */
  editada: boolean;
}

interface Fila {
  slug: string;
  nombre: string | null;
  corto: string | null;
  color: string | null;
  descripcion: string | null;
  guias: string | null;
  emuladores: string | null;
  bios: number | null;
  imagen: string | null;
  actualizada_en: string;
}

function mezclar(slug: string, base: Catalogo['consolas'][string] | undefined, f: Fila | undefined): InfoConsola {
  const emuladores: string[] = f?.emuladores ? JSON.parse(f.emuladores) : base?.emulador ? [base.emulador] : [];
  return {
    nombre: f?.nombre ?? base?.nombre ?? slug,
    emulador: emuladores[0] ?? null,
    emuladores,
    bios: f?.bios !== null && f?.bios !== undefined ? !!f.bios : (base?.bios ?? false),
    corto: f?.corto ?? null,
    color: f?.color ?? null,
    descripcion: f?.descripcion ?? null,
    guias: f?.guias ? JSON.parse(f.guias) : [],
    imagen: f?.imagen ? `/extra/consolas/${slug}/imagen?v=${encodeURIComponent(f.actualizada_en)}` : null,
    editada: !!f,
  };
}

function guiasValidas(v: unknown): Guia[] {
  if (!Array.isArray(v)) error(400, 'guias tiene que ser una lista');
  if (v.length > MAX_GUIAS) error(400, `Como mucho ${MAX_GUIAS} guías`);
  return v.map((g, i) => {
    if (!g || typeof g !== 'object') error(400, `La guía ${i + 1} no es válida`);
    const o = g as Record<string, unknown>;
    const enlace = texto(o.enlace, `enlace de la guía ${i + 1}`, 500, true);
    if (enlace && !/^https?:\/\//.test(enlace)) error(400, `El enlace de la guía ${i + 1} tiene que empezar por http:// o https://`);
    return { titulo: texto(o.titulo, `título de la guía ${i + 1}`, 120)!, texto: texto(o.texto, `texto de la guía ${i + 1}`, 20000, true) ?? '', enlace };
  });
}

export function rutasConsolas(db: DB, catalogo: Catalogo, dirImagenes: string, libreria?: string) {
  const r = new Hono<{ Variables: Variables }>();
  const fila = (slug: string) => db.prepare('SELECT * FROM consolas_info WHERE slug = ?').get(slug) as unknown as Fila | undefined;
  const slugDe = (s: string) => {
    if (!SLUG_VALIDO.test(s)) error(400, 'El nombre de carpeta solo puede llevar minúsculas, números, - y _');
    return s;
  };
  const tocar = (slug: string, usuario: string) => {
    db.prepare(
      `INSERT INTO consolas_info (slug, actualizada_por) VALUES (?, ?)
       ON CONFLICT(slug) DO UPDATE SET actualizada_por = excluded.actualizada_por, actualizada_en = datetime('now')`,
    ).run(slug, usuario);
  };

  // Todas las consolas: las del catálogo y las que el grupo ha creado o cambiado.
  r.get('/', (c) => {
    const filas = db.prepare('SELECT * FROM consolas_info').all() as unknown as Fila[];
    const porSlug = new Map(filas.map((f) => [f.slug, f]));
    const out: Record<string, InfoConsola> = {};
    for (const slug of new Set([...Object.keys(catalogo.consolas), ...porSlug.keys()])) out[slug] = mezclar(slug, catalogo.consolas[slug], porSlug.get(slug));
    return c.json(out);
  });

  r.get('/:slug', (c) => {
    const slug = slugDe(c.req.param('slug'));
    return c.json(mezclar(slug, catalogo.consolas[slug], fila(slug)));
  });

  // Cambia lo que venga en el cuerpo; lo que no venga se queda como está.
  // Un campo a null vuelve a lo del catálogo.
  r.put('/:slug', requiere('colaborador'), async (c) => {
    const slug = slugDe(c.req.param('slug'));
    const b = await cuerpo(c);
    const cambios: Record<string, string | number | null> = {};
    if ('nombre' in b) cambios.nombre = texto(b.nombre, 'nombre', 60, true);
    if ('corto' in b) cambios.corto = texto(b.corto, 'corto', 8, true);
    if ('color' in b) {
      const color = texto(b.color, 'color', 9, true);
      if (color && !/^#[0-9a-fA-F]{6}$/.test(color)) error(400, 'color tiene que ser como #ff8800');
      cambios.color = color;
    }
    if ('descripcion' in b) cambios.descripcion = texto(b.descripcion, 'descripcion', 5000, true);
    if ('guias' in b) cambios.guias = b.guias === null ? null : JSON.stringify(guiasValidas(b.guias));
    if ('bios' in b) {
      if (b.bios !== null && typeof b.bios !== 'boolean') error(400, 'bios tiene que ser true, false o null');
      cambios.bios = b.bios === null ? null : b.bios ? 1 : 0;
    }
    if ('emuladores' in b) {
      if (b.emuladores === null) cambios.emuladores = null;
      else {
        if (!Array.isArray(b.emuladores) || b.emuladores.some((e) => typeof e !== 'string')) error(400, 'emuladores tiene que ser una lista de ids');
        const lista = [...new Set(b.emuladores as string[])];
        const ids = new Set(todosLosEmuladores(db, catalogo).map((e) => e.id));
        const malo = lista.find((e) => !ids.has(e));
        if (malo) error(400, `No hay ningún emulador "${malo}" en el catálogo`);
        cambios.emuladores = JSON.stringify(lista);
      }
    }
    const usuario = c.get('usuario').nombre;
    tocar(slug, usuario);
    const campos = Object.keys(cambios);
    if (campos.length) db.prepare(`UPDATE consolas_info SET ${campos.map((k) => `${k} = ?`).join(', ')} WHERE slug = ?`).run(...Object.values(cambios), slug);
    registrarActividad(db, 'consola-editada', usuario, null, { consola: slug, campos });
    return c.json(mezclar(slug, catalogo.consolas[slug], fila(slug)));
  });

  // Vuelve a lo del catálogo (y borra la imagen).
  r.delete('/:slug', requiere('colaborador'), async (c) => {
    const slug = slugDe(c.req.param('slug'));
    const f = fila(slug);
    if (f?.imagen) await rm(join(dirImagenes, f.imagen), { force: true });
    db.prepare('DELETE FROM consolas_info WHERE slug = ?').run(slug);
    registrarActividad(db, 'consola-restablecida', c.get('usuario').nombre, null, { consola: slug });
    return c.json(mezclar(slug, catalogo.consolas[slug], undefined));
  });

  r.get('/:slug/imagen', async (c) => {
    const slug = slugDe(c.req.param('slug'));
    const f = fila(slug);
    if (!f?.imagen || !existsSync(join(dirImagenes, f.imagen))) error(404, 'Esta consola no tiene imagen');
    const ext = f.imagen.split('.').pop()!;
    const tipo = Object.entries(TIPOS).find(([, e]) => e === ext)?.[0] ?? 'application/octet-stream';
    return c.body(await readFile(join(dirImagenes, f.imagen)), 200, { 'content-type': tipo, 'cache-control': 'private, max-age=31536000, immutable' });
  });

  // Cuerpo: la imagen tal cual (PNG, JPEG o WebP, hasta 5 MB).
  r.put('/:slug/imagen', requiere('colaborador'), async (c) => {
    const slug = slugDe(c.req.param('slug'));
    const tipo = (c.req.header('content-type') ?? '').split(';')[0].trim();
    const ext = TIPOS[tipo];
    if (!ext) error(400, 'La imagen tiene que ser PNG, JPEG o WebP');
    const datos = Buffer.from(await c.req.arrayBuffer());
    if (!datos.length) error(400, 'La imagen está vacía');
    if (datos.length > IMAGEN_MAX) error(400, 'La imagen pasa de 5 MB');
    await mkdir(dirImagenes, { recursive: true });
    const anterior = fila(slug)?.imagen;
    const nombre = `${slug}-${Date.now()}.${ext}`;
    await writeFile(join(dirImagenes, nombre), datos);
    const usuario = c.get('usuario').nombre;
    tocar(slug, usuario);
    db.prepare('UPDATE consolas_info SET imagen = ? WHERE slug = ?').run(nombre, slug);
    if (anterior && anterior !== nombre) await rm(join(dirImagenes, anterior), { force: true });
    registrarActividad(db, 'consola-editada', usuario, null, { consola: slug, campos: ['imagen'] });
    return c.json(mezclar(slug, catalogo.consolas[slug], fila(slug)));
  });

  r.delete('/:slug/imagen', requiere('colaborador'), async (c) => {
    const slug = slugDe(c.req.param('slug'));
    const f = fila(slug);
    if (f?.imagen) {
      await rm(join(dirImagenes, f.imagen), { force: true });
      tocar(slug, c.get('usuario').nombre);
      db.prepare('UPDATE consolas_info SET imagen = NULL WHERE slug = ?').run(slug);
    }
    return c.json(mezclar(slug, catalogo.consolas[slug], fila(slug)));
  });

  // Quita la carpeta roms/<slug> si está vacía (después de borrar la consola en
  // RomM), para que no vuelva a salir en el siguiente escaneo. Solo admin.
  r.delete('/:slug/carpeta', requiere('admin'), async (c) => {
    const slug = slugDe(c.req.param('slug'));
    if (!libreria) error(503, 'El servicio no tiene la carpeta de la biblioteca (LIBRERIA_DIR)');
    const ruta = join(libreria, 'roms', slug);
    if (existsSync(ruta)) {
      const dentro = (await readdir(ruta)).filter((n) => !n.startsWith('.'));
      if (dentro.length) error(409, `La carpeta roms/${slug} no está vacía: tiene ${dentro.length} archivos o carpetas`);
      await rm(ruta, { recursive: true, force: true }).catch(() => rmdir(ruta));
    }
    const f = fila(slug);
    if (f?.imagen) await rm(join(dirImagenes, f.imagen), { force: true });
    db.prepare('DELETE FROM consolas_info WHERE slug = ?').run(slug);
    registrarActividad(db, 'consola-borrada', c.get('usuario').nombre, null, { consola: slug });
    return c.body(null, 204);
  });

  return r;
}
