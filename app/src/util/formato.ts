export function bytes(n: number | null | undefined): string {
  if (!n) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toLocaleString('es-ES', { maximumFractionDigits: v < 10 && i > 0 ? 1 : 0 })} ${u[i]}`;
}

/** "hace 2 h", "ayer", "12 dic." a partir de una fecha de SQLite (UTC) o ISO. */
export function haceCuanto(fecha: string | number | null | undefined, ahora = Date.now()): string {
  if (fecha === null || fecha === undefined || fecha === '') return '';
  const t =
    typeof fecha === 'number'
      ? fecha * (fecha < 1e12 ? 1000 : 1)
      : Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(fecha) ? fecha : fecha.replace(' ', 'T') + 'Z');
  if (Number.isNaN(t)) return '';
  const s = Math.max(0, (ahora - t) / 1000);
  if (s < 60) return 'ahora';
  if (s < 3600) return `hace ${Math.floor(s / 60)} min`;
  if (s < 86400) return `hace ${Math.floor(s / 3600)} h`;
  if (s < 2 * 86400) return 'ayer';
  if (s < 7 * 86400) return `hace ${Math.floor(s / 86400)} días`;
  return new Date(t).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
}

export function porcentaje(hechos: number, total: number): number {
  if (!total) return 0;
  return Math.min(100, Math.round((hechos / total) * 100));
}

export function inicial(nombre: string | null | undefined): string {
  return (nombre ?? '?').trim().charAt(0).toUpperCase() || '?';
}

/** Color estable para un nombre (avatares y portadas sin imagen). */
export function colorDe(texto: string): string {
  let h = 0;
  for (const c of texto) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `hsl(${h % 360} 32% 42%)`;
}

export function formatoHora(d: Date, h24: boolean, segundos: boolean): string {
  return d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', second: segundos ? '2-digit' : undefined, hour12: !h24 });
}
