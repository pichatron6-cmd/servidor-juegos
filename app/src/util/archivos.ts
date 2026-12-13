// Lo que la app deduce del archivo que se va a subir: consola probable, título y región.

export interface Deduccion {
  titulo: string;
  region: string | null;
  /** Slugs de consola posibles, del más probable al menos */
  consolas: string[];
}

const GB = 1024 ** 3;

// Por extensión. Las ambiguas (iso) se deciden por tamaño.
const POR_EXTENSION: Record<string, string[]> = {
  rvz: ['ngc', 'wii'],
  gcz: ['ngc', 'wii'],
  wbfs: ['wii'],
  cso: ['psp'],
  pbp: ['psp', 'psx'],
  pkg: ['ps4', 'ps3'],
  xiso: ['xbox'],
  wua: ['wiiu'],
  wud: ['wiiu'],
  wux: ['wiiu'],
  rpx: ['wiiu'],
  '3ds': ['3ds'],
  cci: ['3ds'],
  cia: ['3ds'],
  nds: ['nds', 'nintendo-dsi'],
  dsi: ['nintendo-dsi'],
  srl: ['nds'],
  nes: ['nes'],
  sfc: ['snes'],
  smc: ['snes'],
  z64: ['n64'],
  n64: ['n64'],
  v64: ['n64'],
  gba: ['gba'],
  cue: ['psx', 'ps2'],
  chd: ['ps2', 'psx'],
  zip: ['win'],
  exe: ['win'],
};

function porIso(tamano: number): string[] {
  if (tamano < 0.9 * GB) return ['psx', 'psp', 'ps2'];
  if (tamano < 1.8 * GB) return ['ngc', 'psp', 'ps2', 'xbox'];
  if (tamano <= 4.7 * GB) return ['ps2', 'wii', 'xbox', 'xbox360', 'ps3'];
  return ['ps2', 'xbox360', 'ps3', 'wii'];
}

const REGIONES: Array<[RegExp, string]> = [
  [/\b(europe|eur|pal|spain|españa|es)\b/i, 'Europa (PAL)'],
  [/\b(usa|us|ntsc-u|america)\b/i, 'EE. UU. (NTSC-U)'],
  [/\b(japan|jpn|jp|ntsc-j)\b/i, 'Japón (NTSC-J)'],
  [/\b(world)\b/i, 'Mundial'],
];

/** Con `pistas` se trata como una carpeta: no tiene extensión y la consola sale de lo que hay dentro. */
export function deducir(nombre: string, tamano: number, disponibles?: string[], pistas?: string[]): Deduccion {
  const ext = pistas ? '' : (nombre.match(/\.([^.]+)$/)?.[1] ?? '').toLowerCase();
  const base = pistas ? nombre : nombre.replace(/\.[^.]+$/, '');
  const etiquetas = [...base.matchAll(/[([]([^)\]]+)[)\]]/g)].map((m) => m[1]);
  let region: string | null = null;
  for (const e of etiquetas) {
    for (const [re, r] of REGIONES) if (re.test(e)) region ??= r;
  }
  const titulo = base
    .replace(/[([][^)\]]*[)\]]/g, '')
    .replace(/[_.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  let consolas = pistas ? [...pistas] : ext === 'iso' || ext === 'bin' ? porIso(tamano) : (POR_EXTENSION[ext] ?? []);
  if (disponibles) {
    const quedan = consolas.filter((c) => disponibles.includes(c));
    consolas = quedan.length ? quedan : consolas;
  }
  return { titulo: titulo || base, region, consolas };
}

export const EXTENSIONES_ACEPTADAS = [
  'iso', 'chd', 'cso', 'rvz', 'gcz', 'wbfs', 'pkg', 'zip', '7z', 'cue', 'bin', 'pbp', 'xiso', 'wua', 'wud', 'wux', 'rpx',
  '3ds', 'cci', 'cia', 'nds', 'dsi', 'srl', 'nes', 'sfc', 'smc', 'z64', 'n64', 'v64', 'gba', 'm3u',
];
