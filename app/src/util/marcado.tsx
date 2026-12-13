// Formato sencillo para las guías, sin HTML: "## Título", "### Subtítulo",
// listas con "- " o "1. ", **negrita**, `código` y [texto](https://…).
// Se pinta con elementos de React, así que nada de lo escrito se ejecuta.
import { Fragment, type ReactNode } from 'react';

export type Bloque =
  | { t: 'titulo'; nivel: 2 | 3; texto: string }
  | { t: 'lista'; ordenada: boolean; items: string[] }
  | { t: 'parrafo'; texto: string };

export function bloques(fuente: string): Bloque[] {
  const salida: Bloque[] = [];
  let parrafo: string[] = [];
  const cerrar = () => {
    if (parrafo.length) salida.push({ t: 'parrafo', texto: parrafo.join('\n') });
    parrafo = [];
  };
  for (const linea of fuente.replace(/\r\n?/g, '\n').split('\n')) {
    const l = linea.trimEnd();
    const titulo = l.match(/^(#{2,3})\s+(.*)$/);
    const vineta = l.match(/^\s*[-*]\s+(.*)$/);
    const numero = l.match(/^\s*\d+[.)]\s+(.*)$/);
    if (titulo) {
      cerrar();
      salida.push({ t: 'titulo', nivel: titulo[1].length as 2 | 3, texto: titulo[2] });
    } else if (vineta || numero) {
      cerrar();
      const ordenada = !!numero;
      const ultimo = salida[salida.length - 1];
      const item = (vineta ?? numero)![1];
      if (ultimo?.t === 'lista' && ultimo.ordenada === ordenada) ultimo.items.push(item);
      else salida.push({ t: 'lista', ordenada, items: [item] });
    } else if (!l.trim()) {
      cerrar();
    } else {
      parrafo.push(l.replace(/^#\s+/, ''));
    }
  }
  cerrar();
  return salida;
}

/** Negrita, código y enlaces dentro de una línea. */
export function enLinea(texto: string, abrir?: (url: string) => void): ReactNode[] {
  const re = /\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>()]+[^\s<>().,;:!?])/g;
  const salida: ReactNode[] = [];
  let desde = 0;
  let n = 0;
  for (const m of texto.matchAll(re)) {
    if (m.index! > desde) salida.push(<Fragment key={n++}>{texto.slice(desde, m.index)}</Fragment>);
    if (m[1]) salida.push(<b key={n++}>{m[1]}</b>);
    else if (m[2]) salida.push(<code key={n++}>{m[2]}</code>);
    else {
      const url = m[4] ?? m[5];
      salida.push(
        <a
          key={n++}
          href={url}
          target="_blank"
          rel="noreferrer"
          onClick={(e) => {
            if (abrir) {
              e.preventDefault();
              abrir(url);
            }
          }}
        >
          {m[3] ?? url}
        </a>,
      );
    }
    desde = m.index! + m[0].length;
  }
  if (desde < texto.length) salida.push(<Fragment key={n++}>{texto.slice(desde)}</Fragment>);
  return salida;
}

export function Marcado({ texto, abrir }: { texto: string; abrir?: (url: string) => void }) {
  return (
    <div className="marcado">
      {bloques(texto).map((b, i) =>
        b.t === 'titulo' ? (
          b.nivel === 2 ? <h3 key={i}>{enLinea(b.texto, abrir)}</h3> : <h4 key={i}>{enLinea(b.texto, abrir)}</h4>
        ) : b.t === 'lista' ? (
          b.ordenada ? (
            <ol key={i}>
              {b.items.map((it, j) => (
                <li key={j}>{enLinea(it, abrir)}</li>
              ))}
            </ol>
          ) : (
            <ul key={i}>
              {b.items.map((it, j) => (
                <li key={j}>{enLinea(it, abrir)}</li>
              ))}
            </ul>
          )
        ) : (
          <p key={i}>{enLinea(b.texto, abrir)}</p>
        ),
      )}
    </div>
  );
}
