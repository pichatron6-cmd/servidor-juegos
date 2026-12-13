// Página de novedades: destacado de la semana y actividad del grupo.
// "Subidos recientemente" sale de RomM (lista de juegos ordenada por fecha);
// aquí está la lista de subidas que la app ha registrado, con quién lo subió.
import { Hono } from 'hono';
import type { DB } from '../db.ts';
import { registrarActividad } from '../db.ts';
import { requiere, type Variables } from '../auth.ts';
import { cuerpo, entero, texto } from '../util.ts';

interface FilaActividad {
  id: number;
  tipo: string;
  usuario: string;
  rom_id: number | null;
  detalle: string | null;
  creada_en: string;
}

export function rutasNovedades(db: DB) {
  const r = new Hono<{ Variables: Variables }>();

  r.get('/', (c) => {
    const limite = Math.min(Number(c.req.query('limite')) || 30, 100);
    const destacado = db.prepare('SELECT rom_id, texto, puesto_por, desde FROM destacados ORDER BY id DESC LIMIT 1').get() ?? null;
    const actividad = (db.prepare('SELECT * FROM actividad ORDER BY id DESC LIMIT ?').all(limite) as unknown as FilaActividad[]).map((f) => ({
      ...f,
      detalle: f.detalle ? JSON.parse(f.detalle) : null,
    }));
    const subidas = db
      .prepare("SELECT rom_id, usuario, creada_en FROM actividad WHERE tipo = 'subida' ORDER BY id DESC LIMIT 12")
      .all();
    return c.json({ destacado, subidas, actividad });
  });

  r.put('/destacado', requiere('colaborador'), async (c) => {
    const b = await cuerpo(c);
    const romId = entero(String(b.rom_id), 'rom_id');
    const t = texto(b.texto, 'texto', 500, true);
    const usuario = c.get('usuario').nombre;
    db.prepare('INSERT INTO destacados (rom_id, texto, puesto_por) VALUES (?, ?, ?)').run(romId, t, usuario);
    registrarActividad(db, 'destacado', usuario, romId, t ? { texto: t } : undefined);
    return c.json({ rom_id: romId, texto: t, puesto_por: usuario });
  });

  return r;
}
