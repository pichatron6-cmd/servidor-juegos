// Catálogo de emuladores y comprobación diaria de versiones nuevas en las
// publicaciones oficiales de GitHub. No se descarga ni se guarda ningún
// emulador en el servidor: solo se apunta la versión y los enlaces oficiales.
import { readFileSync } from 'node:fs';
import type { DB } from './db.ts';

export type Sistema = 'windows' | 'linux' | 'macos' | 'android';

export interface Emulador {
  id: string;
  nombre: string;
  web: string;
  github: string | Partial<Record<Sistema, string>> | null;
  sistemas: Sistema[];
  necesita: string | null;
  descargas?: Partial<Record<Sistema, string>>;
  /** Solo en los emuladores añadidos por el grupo. */
  propio?: boolean;
  /** Cómo se le pasa el juego al programa; `{juego}` es la ruta. Por defecto, solo la ruta. */
  argumentos?: string | null;
  nota?: string | null;
}

/** Emuladores que el grupo ha añadido a mano. */
export function emuladoresPropios(db: DB): Emulador[] {
  const filas = db.prepare('SELECT * FROM emuladores_propios ORDER BY nombre COLLATE NOCASE').all() as Array<Record<string, string | null>>;
  return filas.map((f) => ({
    id: f.id!,
    nombre: f.nombre!,
    web: f.web ?? '',
    github: f.github,
    sistemas: JSON.parse(f.sistemas!) as Sistema[],
    necesita: null,
    propio: true,
    argumentos: f.argumentos,
    nota: f.nota,
  }));
}

/** Todos los emuladores: los del catálogo y los propios. */
export function todosLosEmuladores(db: DB, catalogo: Catalogo): Emulador[] {
  return [...catalogo.emuladores, ...emuladoresPropios(db)];
}

export interface Catalogo {
  emuladores: Emulador[];
  consolas: Record<string, { nombre: string; emulador: string | null; bios: boolean }>;
}

export interface Descarga {
  sistema: Sistema;
  nombre: string;
  url: string;
  tamano: number;
}

const GENERICAS: Record<Exclude<Sistema, 'android'>, RegExp> = {
  windows: /(win|windows).*\.(zip|7z|exe|msi)$/i,
  linux: /\.appimage$/i,
  macos: /(mac|macos|darwin|osx).*\.(dmg|zip|tar\.xz)$/i,
};
const DESCARTAR = /(debug|symbols|pdb|\.sha256|\.sig|source)/i;
// La app se compila para x86_64 en Windows y Linux: los binarios ARM no arrancan
// ahí (en Windows, "os error 216"). En macOS valen los universales o los de Apple.
const OTRA_ARQUITECTURA = /(arm64|aarch64|armhf|armv7|\barm\b)/i;

export function cargarCatalogo(ruta: string): Catalogo {
  const datos = JSON.parse(readFileSync(ruta, 'utf8')) as Catalogo;
  const ids = new Set(datos.emuladores.map((e) => e.id));
  for (const [slug, c] of Object.entries(datos.consolas)) {
    if (c.emulador && !ids.has(c.emulador)) throw new Error(`La consola ${slug} usa el emulador ${c.emulador}, que no está en el catálogo`);
  }
  return datos;
}

function reposDe(e: Emulador): Array<[Sistema | null, string]> {
  if (!e.github) return [];
  if (typeof e.github === 'string') return [[null, e.github]];
  return Object.entries(e.github).map(([s, repo]) => [s as Sistema, repo!]);
}

interface ReleaseGitHub {
  tag_name: string;
  name?: string;
  html_url: string;
  published_at: string;
  assets: Array<{ name: string; browser_download_url: string; size: number }>;
}

export function elegirDescargas(e: Emulador, sistemaDelRepo: Sistema | null, release: ReleaseGitHub): Descarga[] {
  const sistemas = (sistemaDelRepo ? [sistemaDelRepo] : e.sistemas).filter((s) => s !== 'android') as Array<Exclude<Sistema, 'android'>>;
  const salida: Descarga[] = [];
  for (const s of sistemas) {
    const patron = e.descargas?.[s] ? new RegExp(e.descargas[s]!, 'i') : GENERICAS[s];
    const asset = release.assets.find((a) => patron.test(a.name) && !DESCARTAR.test(a.name) && (s === 'macos' || !OTRA_ARQUITECTURA.test(a.name)));
    if (asset) salida.push({ sistema: s, nombre: asset.name, url: asset.browser_download_url, tamano: asset.size });
  }
  return salida;
}

export function crearComprobador(db: DB, catalogo: Catalogo, opciones: { githubToken?: string; fetcher?: typeof fetch } = {}) {
  const fetcher = opciones.fetcher ?? fetch;

  async function ultimaRelease(repo: string): Promise<ReleaseGitHub> {
    const headers: Record<string, string> = {
      accept: 'application/vnd.github+json',
      'user-agent': 'biblioteca-servicio',
      'x-github-api-version': '2022-11-28',
    };
    if (opciones.githubToken) headers.authorization = `Bearer ${opciones.githubToken}`;
    const res = await fetcher(`https://api.github.com/repos/${repo}/releases/latest`, { headers });
    if (!res.ok) throw new Error(`GitHub respondió ${res.status} para ${repo}`);
    return (await res.json()) as ReleaseGitHub;
  }

  async function comprobarUno(e: Emulador): Promise<void> {
    const repos = reposDe(e);
    if (!repos.length) return;
    const guardar = db.prepare(
      `INSERT INTO emulador_versiones (emulador, version, publicada_en, pagina, descargas, error, comprobado_en)
       VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
       ON CONFLICT(emulador) DO UPDATE SET version = excluded.version, publicada_en = excluded.publicada_en,
         pagina = excluded.pagina, descargas = excluded.descargas, error = excluded.error, comprobado_en = excluded.comprobado_en`,
    );
    try {
      let version: string | null = null;
      let fecha: string | null = null;
      let pagina: string | null = null;
      const descargas: Descarga[] = [];
      for (const [sistema, repo] of repos) {
        const rel = await ultimaRelease(repo);
        if (!version || (sistema ?? 'windows') === 'windows') {
          version = rel.tag_name;
          fecha = rel.published_at;
          pagina = rel.html_url;
        }
        descargas.push(...elegirDescargas(e, sistema, rel));
      }
      guardar.run(e.id, version, fecha, pagina, JSON.stringify(descargas), null);
    } catch (err) {
      // Se conserva la última versión buena y se apunta el error.
      const previo = db.prepare('SELECT 1 FROM emulador_versiones WHERE emulador = ?').get(e.id);
      if (previo) {
        db.prepare("UPDATE emulador_versiones SET error = ?, comprobado_en = datetime('now') WHERE emulador = ?").run(String(err), e.id);
      } else {
        guardar.run(e.id, null, null, null, '[]', String(err));
      }
    }
  }

  async function comprobarTodos(): Promise<void> {
    for (const e of todosLosEmuladores(db, catalogo)) await comprobarUno(e);
  }

  function listar() {
    const versiones = new Map(
      (db.prepare('SELECT * FROM emulador_versiones').all() as Array<Record<string, string | null>>).map((f) => [f.emulador!, f]),
    );
    // Consolas que el grupo ha cambiado: su lista de emuladores manda sobre la del catálogo.
    const cambiadas = new Map(
      (db.prepare('SELECT slug, emuladores FROM consolas_info WHERE emuladores IS NOT NULL').all() as Array<{ slug: string; emuladores: string }>).map((f) => [
        f.slug,
        JSON.parse(f.emuladores) as string[],
      ]),
    );
    const consolasDe = (id: string) => {
      const slugs = new Set<string>();
      for (const [slug, c] of Object.entries(catalogo.consolas)) if (!cambiadas.has(slug) && c.emulador === id) slugs.add(slug);
      for (const [slug, lista] of cambiadas) if (lista.includes(id)) slugs.add(slug);
      return [...slugs].sort();
    };
    return todosLosEmuladores(db, catalogo).map((e) => {
      const v = versiones.get(e.id);
      return {
        id: e.id,
        nombre: e.nombre,
        web: e.web,
        sistemas: e.sistemas,
        necesita: e.necesita,
        consolas: consolasDe(e.id),
        propio: !!e.propio,
        github: e.propio && typeof e.github === 'string' ? e.github : null,
        argumentos: e.argumentos ?? null,
        nota: e.nota ?? null,
        version: v?.version ?? null,
        publicada_en: v?.publicada_en ?? null,
        pagina_version: v?.pagina ?? null,
        descargas: v?.descargas ? (JSON.parse(v.descargas) as Descarga[]) : [],
        comprobado_en: v?.comprobado_en ?? null,
        error: v?.error ?? null,
      };
    });
  }

  let temporizador: NodeJS.Timeout | undefined;
  function programar(cadaHoras = 24) {
    const ejecutar = () => comprobarTodos().catch((e) => console.error('[emuladores]', e));
    setTimeout(ejecutar, 10_000).unref();
    temporizador = setInterval(ejecutar, cadaHoras * 3_600_000);
    temporizador.unref();
  }

  return { comprobarTodos, comprobarUno, listar, programar };
}
