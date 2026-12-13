// Pregunta antes de algo que no se puede deshacer.
// En Tauri, window.confirm devuelve una promesa (siempre «verdadera» si no se espera)
// y además necesita el permiso dialog:allow-message: sin esto se borraba sin preguntar.
import { ask } from '@tauri-apps/plugin-dialog';
import { enTauri } from '../api/plataforma.ts';

export async function confirmar(texto: string): Promise<boolean> {
  if (!enTauri) return window.confirm(texto);
  try {
    return await ask(texto, { title: 'El Baúl', kind: 'warning', okLabel: 'Sí', cancelLabel: 'Cancelar' });
  } catch {
    // Sin diálogo no se hace nada: mejor no borrar que borrar sin preguntar.
    return false;
  }
}
