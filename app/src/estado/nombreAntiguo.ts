// La app se llamaba El Baúl y guardaba lo suyo con claves «baul.*». Al pasar a
// Sidape se copian a «sidape.*» una sola vez, antes de que nada las lea: por eso
// este módulo es el primero que importa main.tsx.

type Almacen = Pick<Storage, 'length' | 'key' | 'getItem' | 'setItem' | 'removeItem'>;

const ANTES = 'baul.';
const AHORA = 'sidape.';

export function migrarClaves(s: Almacen): number {
  const viejas: string[] = [];
  for (let i = 0; i < s.length; i++) {
    const k = s.key(i);
    if (k?.startsWith(ANTES)) viejas.push(k);
  }
  for (const k of viejas) {
    const nueva = AHORA + k.slice(ANTES.length);
    let valor = s.getItem(k);
    if (valor === null) continue;
    if (nueva === `${AHORA}ajustes`) valor = renombrarAjuste(valor);
    if (s.getItem(nueva) === null) s.setItem(nueva, valor);
    s.removeItem(k);
  }
  return viejas.length;
}

// «nuevoEnElBaul» pasó a llamarse «nuevoEnSidape»
function renombrarAjuste(json: string): string {
  try {
    const a = JSON.parse(json) as Record<string, unknown>;
    if ('nuevoEnElBaul' in a) {
      a.nuevoEnSidape ??= a.nuevoEnElBaul;
      delete a.nuevoEnElBaul;
    }
    return JSON.stringify(a);
  } catch {
    return json;
  }
}

if (typeof localStorage !== 'undefined') {
  try {
    migrarClaves(localStorage);
  } catch {
    // Sin almacenamiento (modo privado del navegador): nada que migrar
  }
}
