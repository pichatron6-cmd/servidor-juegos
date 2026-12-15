// Subida de juegos que son una carpeta (PS3, PC, Wii U...) sin comprimirlos.
// La API de RomM solo sube archivos sueltos a la carpeta de una consola, así
// que el servicio recibe los archivos en una carpeta de espera dentro de la
// biblioteca y, al terminar, la mueve entera a roms/<consola>/<nombre>. RomM
// vigila esa carpeta y registra el juego solo.
//
// La subida se puede reanudar: cada archivo se envía por trozos indicando
// desde qué byte empieza, y GET dice cuánto ha llegado de cada uno.
import { Hono } from 'hono';
import { randomUUID } from 'node:crypto';
import { createWriteStream, existsSync, renameSync } from 'node:fs';
import { cp, mkdir, readdir, readFile, rename, rm, stat, statfs, truncate, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { requiere, type Variables } from '../auth.ts';
import { cuerpo, error, texto } from '../util.ts';

export const TROZO_MAX = 64 * 1024 * 1024;
const MAX_ARCHIVOS = 20000;
const CADUCA_MS = 7 * 24 * 3600 * 1000;
const ESPERA = '.sidape-subidas';
// Nombre de antes del cambio a Sidape: las subidas a medias se pasan al nuevo.
const ESPERA_ANTIGUA = '.estanteria-subidas';

interface Archivo {
  ruta: string;
  tamano: number;
}

interface Manifiesto {
  id: string;
  usuario: string;
  consola: string;
  nombre: string;
  archivos: Archivo[];
  creada: number;
}

// Un trozo de ruta válido en Linux, Windows y macOS.
function segmentoSeguro(s: string): boolean {
  return (
    s.length > 0 &&
    s.length <= 255 &&
    s !== '.' &&
    s !== '..' &&
    !/[\\/:*?"<>|\u0000-\u001f]/.test(s) &&
    !/[. ]$/.test(s)
  );
}

export function rutaSegura(ruta: unknown): string | null {
  if (typeof ruta !== 'string' || ruta.length > 1024) return null;
  const partes = ruta.split('/');
  if (partes.length > 32 || !partes.every(segmentoSeguro)) return null;
  return partes.join('/');
}

// Mueve una carpeta. Con varios discos juntos (mergerfs), origen y destino pueden
// estar en discos distintos y rename falla con EXDEV: entonces copia y borra.
export async function moverCarpeta(origen: string, destino: string): Promise<void> {
  try {
    await rename(origen, destino);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EXDEV') throw e;
    try {
      await cp(origen, destino, { recursive: true, errorOnExist: true, force: false, preserveTimestamps: true });
    } catch (e2) {
      await rm(destino, { recursive: true, force: true });
      throw e2;
    }
    await rm(origen, { recursive: true, force: true });
  }
}

export function rutasCarpetas(libreria: string | undefined) {
  const r = new Hono<{ Variables: Variables }>();
  const enCurso = new Set<string>();
  if (libreria && existsSync(join(libreria, ESPERA_ANTIGUA)) && !existsSync(join(libreria, ESPERA))) {
    try {
      renameSync(join(libreria, ESPERA_ANTIGUA), join(libreria, ESPERA));
    } catch (e) {
      console.error('[carpetas] no se pudo renombrar la carpeta de subidas', e);
    }
  }

  const raiz = () => {
    if (!libreria || !existsSync(join(libreria, 'roms'))) {
      error(503, 'El servidor no tiene configurada la carpeta de la biblioteca para subir carpetas');
    }
    return libreria;
  };
  const dirEspera = (id: string) => join(raiz(), ESPERA, id);

  async function leer(id: string, usuario: { nombre: string; nivel: string }): Promise<Manifiesto> {
    if (!/^[0-9a-f-]{36}$/.test(id)) error(404, 'No existe esa subida');
    let m: Manifiesto;
    try {
      m = JSON.parse(await readFile(join(dirEspera(id), 'manifiesto.json'), 'utf8'));
    } catch {
      error(404, 'No existe esa subida (puede que haya caducado)');
    }
    if (m.usuario !== usuario.nombre && usuario.nivel !== 'admin') error(403, 'Esa subida es de otra persona');
    return m;
  }

  async function recibidos(id: string, m: Manifiesto): Promise<number[]> {
    const base = join(dirEspera(id), 'archivos');
    return Promise.all(
      m.archivos.map(async (a) => {
        try {
          return (await stat(join(base, a.ruta))).size;
        } catch {
          return 0;
        }
      }),
    );
  }

  // Borra las subidas abandonadas hace más de una semana.
  async function limpiar() {
    const dir = join(raiz(), ESPERA);
    let ids: string[] = [];
    try {
      ids = await readdir(dir);
    } catch {
      return;
    }
    for (const id of ids) {
      try {
        const m: Manifiesto = JSON.parse(await readFile(join(dir, id, 'manifiesto.json'), 'utf8'));
        if (Date.now() - m.creada < CADUCA_MS) continue;
      } catch {
        const s = await stat(join(dir, id)).catch(() => null);
        if (s && Date.now() - s.mtimeMs < CADUCA_MS) continue;
      }
      await rm(join(dir, id), { recursive: true, force: true });
    }
  }

  r.use('*', requiere('editor'));

  r.post('/', async (c) => {
    const b = await cuerpo(c);
    const consola = texto(b.consola, 'consola', 50)!;
    if (!/^[a-z0-9][a-z0-9_-]*$/.test(consola)) error(400, 'consola no es válida');
    const nombre = texto(b.nombre, 'nombre', 200)!;
    if (!segmentoSeguro(nombre)) error(400, 'El nombre de la carpeta tiene caracteres no válidos');
    if (!Array.isArray(b.archivos) || b.archivos.length === 0) error(400, 'Falta la lista de archivos');
    if (b.archivos.length > MAX_ARCHIVOS) error(400, `Como mucho ${MAX_ARCHIVOS} archivos por carpeta`);

    const vistos = new Set<string>();
    const archivos: Archivo[] = b.archivos.map((a: unknown) => {
      const o = (a ?? {}) as Record<string, unknown>;
      const ruta = rutaSegura(o.ruta);
      if (!ruta) error(400, `Ruta no válida: ${String(o.ruta).slice(0, 200)}`);
      const clave = ruta.toLowerCase();
      if (vistos.has(clave)) error(400, `Ruta repetida: ${ruta}`);
      vistos.add(clave);
      const tamano = o.tamano;
      if (typeof tamano !== 'number' || !Number.isSafeInteger(tamano) || tamano < 0) error(400, `Tamaño no válido en ${ruta}`);
      return { ruta, tamano };
    });
    // Un archivo no puede ser a la vez carpeta de otro (a y a/b).
    for (const a of archivos) {
      const partes = a.ruta.toLowerCase().split('/');
      for (let i = 1; i < partes.length; i++) {
        if (vistos.has(partes.slice(0, i).join('/'))) error(400, `Ruta no válida: ${a.ruta}`);
      }
    }

    const base = raiz();
    if (existsSync(join(base, 'roms', consola, nombre))) error(409, `Ya hay un juego llamado "${nombre}" en esa consola`);
    const total = archivos.reduce((s, a) => s + a.tamano, 0);
    const disco = await statfs(base).catch(() => null);
    if (disco && total > disco.bavail * disco.bsize) error(507, 'No queda espacio en el servidor para este juego');

    await limpiar();
    const id = randomUUID();
    const m: Manifiesto = { id, usuario: c.get('usuario').nombre, consola, nombre, archivos, creada: Date.now() };
    const dir = dirEspera(id);
    await mkdir(join(dir, 'archivos'), { recursive: true });
    for (const a of archivos) {
      const destino = join(dir, 'archivos', a.ruta);
      await mkdir(join(destino, '..'), { recursive: true });
      await writeFile(destino, '');
    }
    await writeFile(join(dir, 'manifiesto.json'), JSON.stringify(m));
    return c.json({ id, trozo_max: TROZO_MAX, total }, 201);
  });

  r.get('/:id', async (c) => {
    const id = c.req.param('id');
    const m = await leer(id, c.get('usuario'));
    const rec = await recibidos(id, m);
    return c.json({
      id,
      consola: m.consola,
      nombre: m.nombre,
      archivos: m.archivos.map((a, i) => ({ ...a, recibido: rec[i] })),
    });
  });

  // Añade un trozo al archivo :indice. `desde` tiene que ser lo que ya hay
  // guardado; si no coincide se contesta 409 con el tamaño real.
  r.put('/:id/archivos/:indice', async (c) => {
    const id = c.req.param('id');
    const m = await leer(id, c.get('usuario'));
    const indice = Number(c.req.param('indice'));
    const archivo = m.archivos[indice];
    if (!Number.isInteger(indice) || !archivo) error(404, 'No existe ese archivo en la subida');
    const desde = Number(c.req.query('desde') ?? 0);
    if (!Number.isSafeInteger(desde) || desde < 0) error(400, 'desde no es válido');

    const clave = `${id}/${indice}`;
    if (enCurso.has(clave)) error(409, 'Ese archivo ya se está subiendo');
    enCurso.add(clave);
    try {
      const ruta = join(dirEspera(id), 'archivos', archivo.ruta);
      const actual = (await stat(ruta)).size;
      if (actual !== desde) return c.json({ error: 'El trozo no empieza donde va el archivo', recibido: actual }, 409);
      const largo = Number(c.req.header('content-length') ?? NaN);
      const maximo = Math.min(TROZO_MAX, archivo.tamano - desde);
      if (Number.isFinite(largo) && largo > maximo) error(400, 'El trozo es demasiado grande');
      const body = c.req.raw.body;
      if (body) {
        let llevados = 0;
        const limite = new Transform({
          transform(trozo: Buffer, _enc, sigue) {
            llevados += trozo.length;
            if (llevados > maximo) sigue(new Error('demasiado'));
            else sigue(null, trozo);
          },
        });
        try {
          await pipeline(Readable.fromWeb(body as import('node:stream/web').ReadableStream), limite, createWriteStream(ruta, { flags: 'a' }));
        } catch (e) {
          if ((e as Error).message === 'demasiado') {
            await truncar(ruta, desde);
            error(400, 'El trozo es demasiado grande');
          }
          throw e;
        }
      }
      return c.json({ recibido: (await stat(ruta)).size });
    } finally {
      enCurso.delete(clave);
    }
  });

  r.post('/:id/terminar', async (c) => {
    const id = c.req.param('id');
    const m = await leer(id, c.get('usuario'));
    if ([...enCurso].some((k) => k.startsWith(`${id}/`))) error(409, 'Aún se están subiendo archivos');
    const rec = await recibidos(id, m);
    const faltan = m.archivos.filter((a, i) => rec[i] !== a.tamano);
    if (faltan.length) {
      return c.json({ error: `Faltan ${faltan.length} archivos por terminar de subir`, faltan: faltan.map((a) => a.ruta).slice(0, 20) }, 409);
    }
    const dirConsola = join(raiz(), 'roms', m.consola);
    const destino = join(dirConsola, m.nombre);
    if (existsSync(destino)) error(409, `Ya hay un juego llamado "${m.nombre}" en esa consola`);
    await mkdir(dirConsola, { recursive: true });
    await moverCarpeta(join(dirEspera(id), 'archivos'), destino);
    await rm(dirEspera(id), { recursive: true, force: true });
    return c.json({ ok: true, consola: m.consola, nombre: m.nombre });
  });

  r.delete('/:id', async (c) => {
    const id = c.req.param('id');
    await leer(id, c.get('usuario'));
    await rm(dirEspera(id), { recursive: true, force: true });
    return c.body(null, 204);
  });

  return r;
}

async function truncar(ruta: string, largo: number) {
  await truncate(ruta, largo).catch(() => {});
}
