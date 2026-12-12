import { HTTPException } from 'hono/http-exception';

export function error(status: 400 | 403 | 404 | 409 | 502 | 503 | 507, mensaje: string): never {
  throw new HTTPException(status, { message: mensaje });
}

export function entero(valor: string | undefined, nombre: string): number {
  const n = Number(valor);
  if (!Number.isInteger(n) || n <= 0) error(400, `${nombre} no es un número válido`);
  return n;
}

export function listaEnteros(valor: string | undefined, nombre: string, max = 500): number[] {
  if (!valor) return [];
  const partes = valor.split(',').filter(Boolean);
  if (partes.length > max) error(400, `Como mucho ${max} valores en ${nombre}`);
  return partes.map((p) => entero(p, nombre));
}

export function texto(valor: unknown, nombre: string, max: number, opcional = false): string | null {
  if (valor === undefined || valor === null || valor === '') {
    if (opcional) return null;
    error(400, `Falta ${nombre}`);
  }
  if (typeof valor !== 'string') error(400, `${nombre} tiene que ser texto`);
  const t = valor.trim();
  if (!t && !opcional) error(400, `Falta ${nombre}`);
  if (t.length > max) error(400, `${nombre} es demasiado largo (máximo ${max})`);
  return t || null;
}

export async function cuerpo(c: { req: { json: () => Promise<unknown> } }): Promise<Record<string, unknown>> {
  try {
    const b = await c.req.json();
    if (b && typeof b === 'object' && !Array.isArray(b)) return b as Record<string, unknown>;
  } catch {
    /* cae al error de abajo */
  }
  error(400, 'El cuerpo tiene que ser un objeto JSON');
}

export function marcadores(n: number): string {
  return Array(n).fill('?').join(',');
}
