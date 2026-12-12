// Actualizaciones de la app de escritorio, servidas desde casa.
//
// La CI publica en cada versión (etiqueta app-v*) el paquete de actualización
// de cada sistema, firmado con la clave del actualizador de Tauri, y un
// actualizacion-<plataforma>.json con su firma. Como el repositorio es privado
// y los amigos no tienen cuenta de GitHub, el servicio baja la última versión
// publicada (con GITHUB_TOKEN) a su carpeta y se la da a la app por Tailscale.
// La app comprueba la firma antes de instalar, así que el servidor no puede
// colar nada que no venga de la CI.
import { Hono } from 'hono';
import { createReadStream, existsSync } from 'node:fs';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { requiere, type Variables } from '../auth.ts';
import { error } from '../util.ts';

export interface Plataforma {
  archivo: string;
  firma: string;
}

export interface Manifiesto {
  version: string;
  notas: string;
  fecha: string;
  plataformas: Record<string, Plataforma>;
}

interface Asset {
  id: number;
  name: string;
  url: string;
}

const PLATAFORMA = /^[a-z0-9]+-[a-z0-9_]+(-[a-z]+)?$/;
const ARCHIVO = /^[A-Za-z0-9._-]+$/;

/** Compara versiones x.y.z: >0 si a es más nueva. */
export function compararVersiones(a: string, b: string): number {
  const pa = a.split(/[.+-]/).map((x) => Number.parseInt(x, 10) || 0);
  const pb = b.split(/[.+-]/).map((x) => Number.parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

export function crearActualizaciones(o: { dir: string; repo?: string; githubToken?: string; fetcher?: typeof fetch }) {
  const fetcher = o.fetcher ?? fetch;
  let ultimoError: string | null = null;
  let comprobadoEn: string | null = null;

  async function manifiesto(): Promise<Manifiesto | null> {
    try {
      return JSON.parse(await readFile(join(o.dir, 'ultima.json'), 'utf8'));
    } catch {
      return null;
    }
  }

  async function github(ruta: string, binario = false): Promise<Response> {
    const res = await fetcher(ruta.startsWith('https://') ? ruta : `https://api.github.com${ruta}`, {
      headers: {
        accept: binario ? 'application/octet-stream' : 'application/vnd.github+json',
        'user-agent': 'biblioteca-servicio',
        ...(o.githubToken ? { authorization: `Bearer ${o.githubToken}` } : {}),
      },
    });
    if (!res.ok) throw new Error(`GitHub respondió ${res.status} en ${ruta}`);
    return res;
  }

  /** Baja la última versión publicada si es más nueva que la que hay. */
  async function comprobar(): Promise<Manifiesto | null> {
    comprobadoEn = new Date().toISOString();
    if (!o.repo) {
      ultimoError = 'Falta APP_REPO';
      return manifiesto();
    }
    try {
      const rel = (await (await github(`/repos/${o.repo}/releases/latest`)).json()) as { tag_name: string; body?: string; published_at?: string; assets: Asset[] };
      const version = rel.tag_name.replace(/^app-v/, '').replace(/^v/, '');
      const actual = await manifiesto();
      if (actual && compararVersiones(version, actual.version) <= 0) {
        ultimoError = null;
        return actual;
      }
      const fragmentos = rel.assets.filter((a) => /^actualizacion-[a-z0-9_-]+\.json$/.test(a.name));
      if (!fragmentos.length) throw new Error(`La versión ${version} no trae paquetes de actualización (¿falta la clave de firma en la CI?)`);
      const tmp = join(o.dir, `.bajando-${version}`);
      await rm(tmp, { recursive: true, force: true });
      await mkdir(tmp, { recursive: true });
      const plataformas: Record<string, Plataforma> = {};
      for (const f of fragmentos) {
        const datos = (await (await github(f.url, true)).json()) as { plataforma: string; archivo: string; firma: string };
        if (!PLATAFORMA.test(datos.plataforma) || !ARCHIVO.test(datos.archivo) || typeof datos.firma !== 'string') {
          throw new Error(`${f.name} no es válido`);
        }
        const asset = rel.assets.find((a) => a.name === datos.archivo);
        if (!asset) throw new Error(`Falta ${datos.archivo} en la versión ${version}`);
        const res = await github(asset.url, true);
        await writeFile(join(tmp, datos.archivo), Readable.fromWeb(res.body as import('node:stream/web').ReadableStream));
        plataformas[datos.plataforma] = { archivo: datos.archivo, firma: datos.firma };
      }
      const m: Manifiesto = { version, notas: rel.body ?? '', fecha: rel.published_at ?? new Date().toISOString(), plataformas };
      await writeFile(join(tmp, 'manifiesto.json'), JSON.stringify(m));
      const destino = join(o.dir, version);
      await rm(destino, { recursive: true, force: true });
      await rename(tmp, destino);
      await writeFile(join(o.dir, 'ultima.json.tmp'), JSON.stringify(m));
      await rename(join(o.dir, 'ultima.json.tmp'), join(o.dir, 'ultima.json'));
      // Solo se queda la versión anterior, por si alguien está a medio bajar.
      if (actual && actual.version !== version) {
        const { readdir } = await import('node:fs/promises');
        for (const d of await readdir(o.dir)) {
          if (d !== version && d !== actual.version && !d.endsWith('.json') && !d.startsWith('.')) await rm(join(o.dir, d), { recursive: true, force: true });
        }
      }
      ultimoError = null;
      console.log(`[actualizaciones] versión ${version} de la app lista para ${Object.keys(plataformas).join(', ')}`);
      return m;
    } catch (e) {
      ultimoError = (e as Error).message;
      console.error('[actualizaciones]', ultimoError);
      return manifiesto();
    }
  }

  function programar(cadaHoras = 6) {
    const ejecutar = () => comprobar().catch(() => {});
    setTimeout(ejecutar, 20_000).unref();
    setInterval(ejecutar, cadaHoras * 3_600_000).unref();
  }

  function rutas() {
    const r = new Hono<{ Variables: Variables }>();

    // Formato del actualizador de Tauri. 204 si no hay nada más nuevo.
    // `base` es la dirección local del conector de la app: la descarga tiene que pasar por él.
    r.get('/actualizacion/:plataforma/:version', async (c) => {
      const plataforma = c.req.param('plataforma');
      const m = await manifiesto();
      const p = m?.plataformas[plataforma];
      if (!m || !p || compararVersiones(m.version, c.req.param('version')) <= 0) return c.body(null, 204);
      const base = c.req.query('base') ?? '';
      if (!/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(base)) error(400, 'base no es válida');
      return c.json({
        version: m.version,
        notes: m.notas,
        pub_date: m.fecha,
        url: `${base}/extra/app/archivos/${encodeURIComponent(m.version)}/${encodeURIComponent(p.archivo)}`,
        signature: p.firma,
      });
    });

    r.get('/archivos/:version/:archivo', async (c) => {
      const version = c.req.param('version');
      const archivo = c.req.param('archivo');
      if (!/^[0-9A-Za-z.+-]+$/.test(version) || !ARCHIVO.test(archivo)) error(404, 'No existe');
      const ruta = join(o.dir, version, archivo);
      const s = existsSync(ruta) ? await stat(ruta) : null;
      if (!s?.isFile()) error(404, 'No existe');
      return new Response(Readable.toWeb(createReadStream(ruta)) as ReadableStream, {
        headers: { 'content-type': 'application/octet-stream', 'content-length': String(s.size) },
      });
    });

    r.get('/', async (c) => {
      const m = await manifiesto();
      return c.json({ version: m?.version ?? null, fecha: m?.fecha ?? null, plataformas: Object.keys(m?.plataformas ?? {}), comprobado_en: comprobadoEn, error: ultimoError });
    });

    r.post('/comprobar', requiere('admin'), async (c) => {
      await comprobar();
      const m = await manifiesto();
      return c.json({ version: m?.version ?? null, plataformas: Object.keys(m?.plataformas ?? {}), error: ultimoError });
    });

    return r;
  }

  return { comprobar, programar, rutas };
}
