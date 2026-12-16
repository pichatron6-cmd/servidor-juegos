// Administrar (solo administradores): las consolas de la biblioteca, las
// cuentas de los amigos y sus códigos de invitación, todo en un sitio.
//
// Cómo entra un amigo nuevo:
//   1. Aquí se le crea la cuenta de RomM (usuario y contraseña) y, a la vez,
//      un código de invitación con una clave de Tailscale de un solo uso.
//   2. Se le pasa el texto con el código y sus datos.
//   3. Instala la app, pega el código (su equipo entra en la red privada y
//      solo ve la biblioteca) y entra con su usuario y contraseña.
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import * as romm from '../api/romm.ts';
import * as servicio from '../api/servicio.ts';
import { estiloConsola, Fallo, Icono } from '../componentes/piezas.tsx';
import { useApp, useConsolas, usePlataformas } from '../estado/contexto.tsx';
import { haceCuanto } from '../util/formato.ts';
import { describirActividad } from './Novedades.tsx';
import { confirmar } from '../util/confirmar.ts';

// RomM contesta en inglés: lo más habitual, en castellano.
const TRADUCCIONES: Array<[RegExp, (m: RegExpMatchArray) => string]> = [
  [/Username (.+) already exists/i, (m) => `Ya existe una cuenta llamada «${m[1]}».`],
  [/User with email .* already exists/i, () => 'Ya hay una cuenta con ese correo.'],
  [/Username can only contain/i, () => 'El usuario solo puede llevar letras, números, - y _.'],
  [/Username must be at least/i, () => 'El usuario necesita al menos 3 caracteres.'],
  [/Password must be at least/i, () => 'La contraseña necesita al menos 6 caracteres.'],
  [/Only an administrator can/i, () => 'Solo un administrador puede hacer eso.'],
  [/^Forbidden$/i, () => 'Tu cuenta no tiene permiso para esto. Cierra sesión y vuelve a entrar para renovar los permisos.'],
];

export function msg(e: unknown): string {
  const t = e instanceof Error ? e.message : String(e);
  for (const [re, f] of TRADUCCIONES) {
    const m = t.match(re);
    if (m) return f(m);
  }
  return t;
}

export function Administrar() {
  const { yo } = useApp();
  const admin = servicio.puede(yo, 'admin');
  return (
    <div className="col" style={{ gap: 18 }}>
      <div>
        <h1>Administrar</h1>
        <span className="tenue">
          {admin ? 'Consolas, etiquetas, registro y quién puede entrar.' : 'Consolas, etiquetas y registro. Las cuentas y las invitaciones las lleva un administrador.'}
        </span>
      </div>
      <Consolas />
      {admin && <Amigos />}
      <Etiquetas />
      <Registro />
      {admin && <Invitaciones />}
    </div>
  );
}

// ---------------------------------------------------------------- Consolas

/** Nombre de carpeta a partir del nombre de la consola: "Sega Saturn" → "sega-saturn". */
export function carpetaDe(nombre: string): string {
  return nombre
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

function Consolas() {
  const qc = useQueryClient();
  const { yo, ir } = useApp();
  const [nueva, setNueva] = useState({ nombre: '', carpeta: '', corto: '', color: '#7f8fa6' });
  const [carpetaTocada, setCarpetaTocada] = useState(false);
  const plataformas = usePlataformas();
  const catalogo = useConsolas();
  const [verTodas, setVerTodas] = useState(false);
  const soportadas = useQuery({ queryKey: ['plataformas-soportadas'], queryFn: romm.plataformasSoportadas, enabled: verTodas, staleTime: 3600_000 });
  const [elegida, setElegida] = useState('');
  const [enCurso, setEnCurso] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hecho, setHecho] = useState<string | null>(null);

  const tiene = useMemo(() => new Set((plataformas.data ?? []).map((p) => p.fs_slug)), [plataformas.data]);
  const recomendadas = Object.entries(catalogo.data ?? {}).filter(([slug]) => !tiene.has(slug));
  const otras = (soportadas.data ?? [])
    .filter((p) => !tiene.has(p.fs_slug) && !(p.fs_slug in (catalogo.data ?? {})))
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));

  async function anadir() {
    setError(null);
    setHecho(null);
    setEnCurso(true);
    try {
      const p = await romm.anadirPlataforma(elegida);
      setHecho(`${catalogo.data?.[p.fs_slug]?.nombre ?? romm.nombrePlataforma(p)} añadida. Su carpeta en el servidor es roms/${p.fs_slug}: mete ahí los juegos o súbelos desde «Subir juego».`);
      setElegida('');
      qc.invalidateQueries({ queryKey: ['plataformas'] });
    } catch (e) {
      setError(msg(e));
    } finally {
      setEnCurso(false);
    }
  }

  async function crearNueva() {
    setError(null);
    setHecho(null);
    const slug = nueva.carpeta;
    if (tiene.has(slug)) return setError(`Ya hay una consola con la carpeta roms/${slug}.`);
    setEnCurso(true);
    try {
      await romm.anadirPlataforma(slug);
      await servicio.guardarConsola(slug, { nombre: nueva.nombre.trim(), corto: nueva.corto.trim() || null, color: nueva.color });
      // Esperar a tener las consolas nuevas: el editor saca su borrador de ellas
      await Promise.all([qc.refetchQueries({ queryKey: ['plataformas'] }), qc.refetchQueries({ queryKey: ['consolas'] })]);
      setNueva({ nombre: '', carpeta: '', corto: '', color: '#7f8fa6' });
      setCarpetaTocada(false);
      ir({ p: 'consola-editar', slug });
    } catch (e) {
      setError(msg(e));
    } finally {
      setEnCurso(false);
    }
  }

  async function borrar(p: romm.Plataforma) {
    if (!(await confirmar(`¿Quitar ${romm.nombrePlataforma(p)} de la biblioteca? No tiene juegos; se borra también su carpeta vacía roms/${p.fs_slug}.`))) return;
    setError(null);
    try {
      await romm.borrarPlataforma(p.id);
      await servicio.borrarCarpetaConsola(p.fs_slug);
      setHecho(`${romm.nombrePlataforma(p)} quitada.`);
    } catch (e) {
      setError(msg(e));
    }
    qc.invalidateQueries({ queryKey: ['plataformas'] });
    qc.invalidateQueries({ queryKey: ['consolas'] });
  }

  return (
    <section className="tarjeta col" style={{ gap: 12 }}>
      <h2>Consolas</h2>
      <span className="tenue pequeno">Cada consola es una carpeta dentro de la biblioteca del servidor. Al añadir una, se crea su carpeta y aparece en Inicio. Pulsa una para cambiar su imagen, información, guías y emuladores.</span>
      {plataformas.error && <Fallo error={plataformas.error} />}
      <div className="consolas-admin">
        {plataformas.data?.map((p) => {
          const e = estiloConsola(p.fs_slug, romm.nombrePlataforma(p));
          return (
            <div key={p.id} className="consola-admin-caja">
              <button className="consola-admin" style={{ ['--c' as string]: e.color }} onClick={() => ir({ p: 'consola-editar', slug: p.fs_slug })} aria-label={`Editar ${romm.nombrePlataforma(p)}`}>
                <b>{e.corto}</b>
                <span className="pequeno">{romm.nombrePlataforma(p)}</span>
                <span className="pequeno tenue">
                  {p.rom_count} {p.rom_count === 1 ? 'juego' : 'juegos'} · roms/{p.fs_slug}
                </span>
              </button>
              {servicio.puede(yo, 'admin') && p.rom_count === 0 && (
                <button className="boton texto peligro quitar-consola" aria-label={`Quitar ${romm.nombrePlataforma(p)}`} onClick={() => borrar(p)}>
                  Quitar
                </button>
              )}
            </div>
          );
        })}
      </div>
      <div className="fila" style={{ alignItems: 'flex-end', flexWrap: 'wrap' }}>
        <label className="campo" style={{ minWidth: 280 }}>
          <span>Añadir una consola</span>
          <select className="entrada" value={elegida} onChange={(e) => setElegida(e.target.value)}>
            <option value="">Elige la consola</option>
            {recomendadas.length > 0 && (
              <optgroup label="Con emulador preparado">
                {recomendadas.map(([slug, c]) => (
                  <option key={slug} value={slug}>
                    {c.nombre}
                  </option>
                ))}
              </optgroup>
            )}
            {otras.length > 0 && (
              <optgroup label="Otras que reconoce RomM">
                {otras.map((p) => (
                  <option key={p.fs_slug} value={p.fs_slug}>
                    {p.name}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </label>
        <button className="boton primario" onClick={anadir} disabled={!elegida || enCurso}>
          {enCurso ? 'Añadiendo…' : 'Añadir'}
        </button>
        {!verTodas && (
          <button className="boton texto" onClick={() => setVerTodas(true)}>
            Ver más consolas
          </button>
        )}
      </div>
      <details className="crear-consola">
        <summary>¿No está en la lista? Crear una consola nueva</summary>
        <span className="tenue pequeno">Para consolas que RomM todavía no conoce. Luego podrás ponerle imagen, información, guías y emuladores.</span>
        <div className="fila" style={{ alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <label className="campo" style={{ width: 220 }}>
            <span>Nombre</span>
            <input
              className="entrada"
              value={nueva.nombre}
              maxLength={60}
              placeholder="por ejemplo, Consola nueva"
              onChange={(e) => setNueva({ ...nueva, nombre: e.target.value, carpeta: carpetaTocada ? nueva.carpeta : carpetaDe(e.target.value) })}
            />
          </label>
          <label className="campo" style={{ width: 180 }}>
            <span>Carpeta en el servidor</span>
            <input
              className="entrada codigo"
              value={nueva.carpeta}
              maxLength={40}
              onChange={(e) => (setCarpetaTocada(true), setNueva({ ...nueva, carpeta: e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, '') }))}
            />
          </label>
          <label className="campo" style={{ width: 110 }}>
            <span>Abreviatura</span>
            <input className="entrada" value={nueva.corto} maxLength={8} onChange={(e) => setNueva({ ...nueva, corto: e.target.value })} />
          </label>
          <label className="campo" style={{ width: 80 }}>
            <span>Color</span>
            <input type="color" className="entrada" style={{ padding: 4 }} value={nueva.color} onChange={(e) => setNueva({ ...nueva, color: e.target.value })} />
          </label>
          <button className="boton primario" disabled={!nueva.nombre.trim() || !/^[a-z0-9][a-z0-9_-]*$/.test(nueva.carpeta) || enCurso} onClick={crearNueva}>
            Crear y editar
          </button>
        </div>
      </details>
      {soportadas.error && <Fallo error={soportadas.error} />}
      {error && <div className="error-caja">{error}</div>}
      {hecho && <div className="aviso-caja">{hecho}</div>}
    </section>
  );
}

// ---------------------------------------------------------------- Amigos

export type Permiso = 'jugar' | 'subir' | 'colaborador' | 'admin';

export const NOMBRE_PERMISO: Record<Permiso, string> = {
  jugar: 'Solo jugar',
  subir: 'Puede subir juegos',
  colaborador: 'Colaborador',
  admin: 'Administrador',
};

/** El permiso que se ve en la app a partir de RomM y del rol del servicio. */
export function permisoDe(u: { id: number; role: string; permission_group_id: number | null }, editorId: number | null, roles: Array<{ usuario_id: number; nivel: string }>): Permiso {
  if (u.role === 'admin') return 'admin';
  if (roles.some((r) => r.usuario_id === u.id && r.nivel === 'colaborador')) return 'colaborador';
  if (editorId !== null && u.permission_group_id === editorId) return 'subir';
  return 'jugar';
}

/** Dirección del servidor en la red de casa, para dársela a quien no usa código. */
export function direccionCasa(s: { modo: string; host: string; puerto: number; nombre_equipo?: string } | null | undefined): string {
  if (!s || s.modo !== 'directo' || !s.host || s.host.startsWith('/')) return 'http://servidor';
  const base = /^https?:\/\//.test(s.host) ? s.host.replace(/\/$/, '') : `http://${s.host}`;
  return s.puerto && s.puerto !== 80 && !/:\d+$/.test(base) ? `${base}:${s.puerto}` : base;
}

const USUARIO_VALIDO = /^[A-Za-z0-9_-]{3,40}$/;

/** Contraseña fácil de dictar: sin letras que se confundan (l, 1, O, 0). */
export function contrasenaNueva(azar: (n: number) => number = (n) => crypto.getRandomValues(new Uint32Array(1))[0] % n): string {
  const letras = 'abcdefghjkmnpqrstuvwxyz';
  const cifras = '23456789';
  const trozo = (n: number) => Array.from({ length: n }, () => letras[azar(letras.length)]).join('');
  return `${trozo(4)}-${trozo(4)}-${cifras[azar(cifras.length)]}${cifras[azar(cifras.length)]}`;
}

export function textoParaAmigo(d: { usuario: string; contrasena: string; codigo: string | null; biblioteca: string; direccion?: string }): string {
  const pasos = [
    `Te he dado acceso a ${d.biblioteca} en Sidape.`,
    '',
    '1. Instala la app Sidape (te paso el instalador).',
  ];
  if (d.codigo) pasos.push('2. Ábrela, elige «Tengo un código de invitación» y pega este código:', '', d.codigo, '');
  else pasos.push(`2. Ábrela, elige «Estoy en la red de casa» y escribe la dirección ${d.direccion ?? 'del servidor'}.`);
  pasos.push(`3. Entra con tu usuario «${d.usuario}» y la contraseña «${d.contrasena}».`);
  return pasos.join('\n');
}

function Amigos() {
  const qc = useQueryClient();
  const { yo, app } = useApp();
  const lista = useQuery({ queryKey: ['usuarios'], queryFn: romm.usuarios });
  const grupos = useQuery({ queryKey: ['grupos-permisos'], queryFn: romm.gruposPermisos, staleTime: 600_000 });
  const invs = useQuery({ queryKey: ['invitaciones'], queryFn: servicio.invitaciones });
  const roles = useQuery({ queryKey: ['roles'], queryFn: servicio.roles });
  const [usuario, setUsuario] = useState('');
  const [contrasena, setContrasena] = useState(() => contrasenaNueva());
  const [permiso, setPermiso] = useState<Permiso>('jugar');
  const [conCodigo, setConCodigo] = useState(true);
  const [clave, setClave] = useState('');
  const [enCurso, setEnCurso] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [texto, setTexto] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  const manual = invs.data && !invs.data.tailscale_configurado;
  const editor = grupos.data?.find((g) => g.system_key === 'editor') ?? grupos.data?.find((g) => /editor/i.test(g.name));

  const nombreValido = USUARIO_VALIDO.test(usuario);
  const listo = nombreValido && contrasena.length >= 6 && (!conCodigo || !manual || clave.trim().startsWith('tskey-'));

  const permiso_ = (u: romm.UsuarioRomm) => permisoDe(u, editor?.id ?? null, roles.data ?? []);

  /** Deja RomM y el servicio como pide el permiso: rol, grupo Editor y rol de colaborador. */
  async function aplicarPermiso(u: { id: number; username: string; role: string }, p: Permiso) {
    const rolRomm = p === 'admin' ? 'admin' : 'user';
    if (u.role !== rolRomm) await romm.cambiarRolRomm(u.id, rolRomm);
    if (p === 'subir' || p === 'colaborador') {
      if (!editor) throw new Error('RomM no tiene el grupo Editor: créalo en la web de RomM para dar permiso de subir.');
      await romm.ponerGrupo(u.id, editor.id);
    } else if (p === 'jugar') {
      await romm.ponerGrupo(u.id, null);
    }
    await servicio.ponerRol(u.id, u.username, p === 'colaborador' ? 'colaborador' : null, p);
  }

  async function cambiarPermiso(u: romm.UsuarioRomm, p: Permiso) {
    if (p === 'admin' && !(await confirmar(`¿Hacer administrador a ${u.username}? Podrá crear cuentas, cambiar roles e invitar.`))) return;
    setError(null);
    try {
      await aplicarPermiso(u, p);
    } catch (e) {
      setError(msg(e));
    }
    qc.invalidateQueries({ queryKey: ['usuarios'] });
    qc.invalidateQueries({ queryKey: ['roles'] });
  }

  async function crear() {
    setError(null);
    setTexto(null);
    setEnCurso(true);
    const nombre = usuario.trim();
    let creado: romm.UsuarioRomm | null = null;
    try {
      creado = await romm.crearUsuario(nombre, contrasena, permiso === 'admin');
      if (permiso === 'subir' || permiso === 'colaborador') {
        try {
          await aplicarPermiso(creado, permiso);
        } catch (e) {
          throw new Error(`La cuenta está creada, pero no se le ha podido dar el permiso: ${msg(e)}`);
        }
      }
      let codigo: string | null = null;
      if (conCodigo) {
        try {
          codigo = (await servicio.crearInvitacion(nombre, manual ? clave.trim() : undefined)).codigo;
        } catch (e) {
          throw new Error(`La cuenta está creada, pero no el código de invitación: ${msg(e)}. Puedes crearlo abajo, en «Código para un equipo nuevo».`);
        }
      }
      setTexto(textoParaAmigo({ usuario: creado.username, contrasena, codigo, biblioteca: app.servidor?.nombre ?? 'la biblioteca', direccion: direccionCasa(app.servidor) }));
      setUsuario('');
      setClave('');
      setContrasena(contrasenaNueva());
    } catch (e) {
      setError(msg(e));
    } finally {
      setEnCurso(false);
      if (creado) qc.invalidateQueries({ queryKey: ['usuarios'] });
      qc.invalidateQueries({ queryKey: ['roles'] });
      qc.invalidateQueries({ queryKey: ['invitaciones'] });
    }
  }

  async function cambiarActivo(u: romm.UsuarioRomm) {
    if (u.enabled && !(await confirmar(`¿Desactivar a ${u.username}? No podrá entrar hasta que lo actives otra vez.`))) return;
    try {
      await romm.activarUsuario(u.id, !u.enabled);
    } catch (e) {
      setError(msg(e));
    }
    qc.invalidateQueries({ queryKey: ['usuarios'] });
  }

  return (
    <section className="tarjeta col" style={{ gap: 12 }}>
      <h2>Amigos</h2>
      <span className="tenue pequeno">
        Crea la cuenta de un amigo y su código de invitación de una vez. Con el código, su app entra en la red privada del servidor; con el usuario y la contraseña, inicia sesión.
      </span>
      <span className="tenue pequeno">
        <b>Solo jugar</b>: ver y descargar. <b>Puede subir juegos</b>: además sube y edita datos. <b>Colaborador</b>: además consolas, etiquetas, destacados y registro. <b>Administrador</b>: todo, también cuentas, roles e invitaciones.
      </span>
      <div className="fila" style={{ alignItems: 'flex-end', flexWrap: 'wrap' }}>
        <label className="campo" style={{ width: 200 }}>
          <span>Usuario</span>
          <input className="entrada" value={usuario} onChange={(e) => setUsuario(e.target.value)} placeholder="por ejemplo, lucia" autoComplete="off" />
        </label>
        <label className="campo" style={{ width: 200 }}>
          <span>Contraseña</span>
          <div className="fila" style={{ gap: 6 }}>
            <input className="entrada codigo" value={contrasena} onChange={(e) => setContrasena(e.target.value)} autoComplete="new-password" />
            <button className="boton" title="Otra contraseña" aria-label="Otra contraseña" onClick={() => setContrasena(contrasenaNueva())}>
              <Icono n="recargar" />
            </button>
          </div>
        </label>
        <label className="campo" style={{ width: 190 }}>
          <span>Permiso</span>
          <select className="entrada" value={permiso} onChange={(e) => setPermiso(e.target.value as Permiso)}>
            {(Object.keys(NOMBRE_PERMISO) as Permiso[]).map((p) => (
              <option key={p} value={p}>
                {NOMBRE_PERMISO[p]}
              </option>
            ))}
          </select>
        </label>
        <button className="boton primario" onClick={crear} disabled={!listo || enCurso}>
          {enCurso ? 'Creando…' : 'Crear amigo'}
        </button>
      </div>
      {usuario && !nombreValido && <span className="pequeno aviso">El usuario necesita al menos 3 letras o números, sin espacios ni acentos (vale - y _).</span>}
      {contrasena.length < 6 && <span className="pequeno aviso">La contraseña necesita al menos 6 caracteres.</span>}
      <label className="fila pequeno" style={{ gap: 8 }}>
        <input type="checkbox" aria-label="Crear también su código de invitación" checked={conCodigo} onChange={(e) => setConCodigo(e.target.checked)} />
        Crear también su código de invitación (desmárcalo si ya está en la red de casa)
      </label>
      {conCodigo && manual && (
        <label className="campo">
          <span>Clave de Tailscale (un solo uso, preaprobada, tag:amigos)</span>
          <input className="entrada codigo" value={clave} onChange={(e) => setClave(e.target.value)} placeholder="tskey-auth-…" />
        </label>
      )}
      {conCodigo && manual && !clave.trim().startsWith('tskey-') && (
        <span className="pequeno aviso">
          Para crear el amigo, pega aquí una clave de Tailscale: en login.tailscale.com → Settings → Keys → Generate auth key, sin Reusable, con Pre-approved y la etiqueta tag:amigos. Con el cliente OAuth de Tailscale en el servidor se crea sola.
        </span>
      )}
      {error && <div className="error-caja">{error}</div>}
      {texto && (
        <div className="aviso-caja col" style={{ gap: 8 }}>
          <span>Listo. Envíale esto por privado (la contraseña y el código solo se enseñan ahora):</span>
          <textarea className="entrada codigo" rows={8} readOnly value={texto} onFocus={(e) => e.target.select()} />
          <button
            className="boton"
            style={{ alignSelf: 'flex-start' }}
            onClick={async () => {
              await navigator.clipboard.writeText(texto);
              setCopiado(true);
              setTimeout(() => setCopiado(false), 2000);
            }}
          >
            {copiado ? 'Copiado' : 'Copiar'}
          </button>
        </div>
      )}
      {lista.error && <Fallo error={lista.error} reintentar={() => lista.refetch()} />}
      {!!lista.data?.length && (
        <div className="lista">
          {lista.data.map((u) => (
            <div key={u.id} className="elemento" style={{ padding: '10px 14px' }}>
              <div className="crece">
                <span>
                  <b>{u.username}</b>
                  <span className="pequeno tenue">
                    {' '}
                    {u.id === yo.id && ` · ${NOMBRE_PERMISO[permiso_(u)]} (tú)`}
                    {u.last_active ? ` · entró ${haceCuanto(u.last_active)}` : ' · aún no ha entrado'}
                    {!u.enabled && ' · desactivado'}
                  </span>
                </span>
              </div>
              {u.id !== yo.id && (
                <>
                  <select className="entrada" style={{ width: 190, height: 36 }} aria-label={`Permiso de ${u.username}`} value={permiso_(u)} onChange={(e) => cambiarPermiso(u, e.target.value as Permiso)}>
                    {(Object.keys(NOMBRE_PERMISO) as Permiso[]).map((p) => (
                      <option key={p} value={p}>
                        {NOMBRE_PERMISO[p]}
                      </option>
                    ))}
                  </select>
                  <button className={`boton texto${u.enabled ? ' peligro' : ''}`} onClick={() => cambiarActivo(u)}>
                    {u.enabled ? 'Desactivar' : 'Activar'}
                  </button>
                </>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- Etiquetas

function Etiquetas() {
  const qc = useQueryClient();
  const datos = useQuery({ queryKey: ['etiquetas'], queryFn: servicio.etiquetas });
  const [nombre, setNombre] = useState('');
  const [categoria, setCategoria] = useState('grupo');
  const [editando, setEditando] = useState<{ id: number; nombre: string; categoria: string; color: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const categorias = datos.data?.categorias ?? ['grupo'];

  async function hacer(f: () => Promise<unknown>) {
    setError(null);
    try {
      await f();
      qc.invalidateQueries({ queryKey: ['etiquetas'] });
      return true;
    } catch (e) {
      setError(msg(e));
      return false;
    }
  }

  return (
    <section className="tarjeta col" style={{ gap: 12 }}>
      <h2>Etiquetas</h2>
      <span className="tenue pequeno">Las que todos pueden poner a los juegos. Al borrar una, se quita de todos los juegos que la tengan.</span>
      {datos.error && <Fallo error={datos.error} />}
      {categorias.map((cat) => {
        const deCat = datos.data?.etiquetas.filter((e) => e.categoria === cat) ?? [];
        return (
          <div key={cat} className="col" style={{ gap: 6 }}>
            <span className="pequeno tenue">{servicio.NOMBRES_CATEGORIA[cat] ?? cat}</span>
            <div className="fila" style={{ flexWrap: 'wrap', gap: 8 }}>
              {deCat.map((e) =>
                editando?.id === e.id ? (
                  <div key={e.id} className="fila etiqueta-edicion" style={{ gap: 6 }}>
                    <input className="entrada" style={{ width: 170, height: 34 }} aria-label="Nombre de la etiqueta" value={editando.nombre} onChange={(ev) => setEditando({ ...editando, nombre: ev.target.value })} />
                    <select className="entrada" style={{ width: 170, height: 34 }} aria-label="Categoría" value={editando.categoria} onChange={(ev) => setEditando({ ...editando, categoria: ev.target.value })}>
                      {categorias.map((c) => (
                        <option key={c} value={c}>
                          {servicio.NOMBRES_CATEGORIA[c] ?? c}
                        </option>
                      ))}
                    </select>
                    <input type="color" aria-label="Color" value={editando.color} onChange={(ev) => setEditando({ ...editando, color: ev.target.value })} />
                    <button
                      className="boton primario"
                      disabled={!editando.nombre.trim()}
                      onClick={async () => (await hacer(() => servicio.editarEtiqueta(e.id, { nombre: editando.nombre.trim(), categoria: editando.categoria, color: editando.color }))) && setEditando(null)}
                    >
                      Guardar
                    </button>
                    <button className="boton texto" onClick={() => setEditando(null)}>
                      Cancelar
                    </button>
                  </div>
                ) : (
                  <span key={e.id} className="chip-admin" style={e.color ? { borderColor: e.color } : undefined}>
                    {e.color && <span className="punto-color" style={{ background: e.color }} />}
                    {e.nombre}
                    <span className="tenue pequeno">{e.juegos ?? 0}</span>
                    <button className="boton texto" aria-label={`Editar ${e.nombre}`} onClick={() => setEditando({ id: e.id, nombre: e.nombre, categoria: e.categoria, color: e.color ?? '#ff8a3d' })}>
                      Editar
                    </button>
                    <button
                      className="boton texto peligro"
                      aria-label={`Borrar ${e.nombre}`}
                      onClick={async () => {
                        if (await confirmar(`¿Borrar la etiqueta «${e.nombre}»?${e.juegos ? ` Se quitará de ${e.juegos} juegos.` : ''}`)) hacer(() => servicio.borrarEtiqueta(e.id));
                      }}
                    >
                      Borrar
                    </button>
                  </span>
                ),
              )}
              {deCat.length === 0 && <span className="pequeno tenue">Ninguna todavía.</span>}
            </div>
          </div>
        );
      })}
      <div className="fila" style={{ alignItems: 'flex-end', flexWrap: 'wrap' }}>
        <label className="campo" style={{ width: 220 }}>
          <span>Nueva etiqueta</span>
          <input className="entrada" value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="por ejemplo, Clásico" maxLength={40} />
        </label>
        <label className="campo" style={{ width: 200 }}>
          <span>Categoría</span>
          <select className="entrada" value={categoria} onChange={(e) => setCategoria(e.target.value)}>
            {categorias.map((c) => (
              <option key={c} value={c}>
                {servicio.NOMBRES_CATEGORIA[c] ?? c}
              </option>
            ))}
          </select>
        </label>
        <button className="boton primario" disabled={!nombre.trim()} onClick={async () => (await hacer(() => servicio.crearEtiqueta(nombre.trim(), categoria))) && setNombre('')}>
          Crear etiqueta
        </button>
      </div>
      {error && <div className="error-caja">{error}</div>}
    </section>
  );
}

// ---------------------------------------------------------------- Registro

function Registro() {
  const [tipo, setTipo] = useState('');
  const [usuario, setUsuario] = useState('');
  const datos = useInfiniteQuery({
    queryKey: ['actividad', tipo, usuario],
    queryFn: ({ pageParam }) => servicio.actividad({ tipo: tipo || undefined, usuario: usuario || undefined, antes_de: pageParam, limite: 30 }),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (p) => (p.hay_mas ? p.entradas[p.entradas.length - 1]?.id : undefined),
  });
  const primera = datos.data?.pages[0];
  const entradas = datos.data?.pages.flatMap((p) => p.entradas) ?? [];
  const ids = [...new Set(entradas.map((e) => e.rom_id).filter((x): x is number => !!x))];
  const juegos = useQuery({ queryKey: ['roms-ids', ids], queryFn: () => romm.roms({ ids, limite: ids.length }), enabled: ids.length > 0, staleTime: 300_000 });
  const nombres = new Map((juegos.data?.items ?? []).map((r) => [r.id, romm.tituloRom(r)]));

  return (
    <section className="tarjeta col" style={{ gap: 12 }}>
      <h2>Registro de actividad</h2>
      <span className="tenue pequeno">Todo lo que se ha hecho en la biblioteca: subidas, notas, etiquetas, destacados, invitaciones y cambios de rol.</span>
      <div className="fila" style={{ flexWrap: 'wrap' }}>
        <select className="entrada" style={{ width: 200 }} aria-label="Filtrar por tipo" value={tipo} onChange={(e) => setTipo(e.target.value)}>
          <option value="">Todo</option>
          {primera?.tipos.map((t) => (
            <option key={t} value={t}>
              {NOMBRE_TIPO[t] ?? t}
            </option>
          ))}
        </select>
        <select className="entrada" style={{ width: 200 }} aria-label="Filtrar por persona" value={usuario} onChange={(e) => setUsuario(e.target.value)}>
          <option value="">Todos</option>
          {primera?.usuarios.map((u) => (
            <option key={u} value={u}>
              {u}
            </option>
          ))}
        </select>
      </div>
      {datos.error && <Fallo error={datos.error} reintentar={() => datos.refetch()} />}
      <div className="lista registro">
        {entradas.map((a) => (
          <div key={a.id} className="fila entre pequeno" style={{ gap: 12 }}>
            <span>{describirActividad(a, nombres)}</span>
            <span className="tenue" title={a.creada_en}>
              {haceCuanto(a.creada_en)}
            </span>
          </div>
        ))}
        {datos.isSuccess && entradas.length === 0 && <span className="tenue pequeno">No hay nada con esos filtros.</span>}
      </div>
      {datos.hasNextPage && (
        <button className="boton" style={{ alignSelf: 'flex-start' }} disabled={datos.isFetchingNextPage} onClick={() => datos.fetchNextPage()}>
          {datos.isFetchingNextPage ? 'Cargando…' : 'Ver más'}
        </button>
      )}
    </section>
  );
}

const NOMBRE_TIPO: Record<string, string> = {
  subida: 'Subidas',
  nota: 'Notas',
  etiquetas: 'Etiquetas en juegos',
  destacado: 'Destacados',
  'etiqueta-creada': 'Etiquetas creadas',
  'etiqueta-editada': 'Etiquetas cambiadas',
  'etiqueta-borrada': 'Etiquetas borradas',
  invitacion: 'Invitaciones',
  rol: 'Cambios de rol',
  'consola-editada': 'Consolas cambiadas',
  'consola-restablecida': 'Consolas restablecidas',
  'consola-borrada': 'Consolas quitadas',
  sugerencia: 'Juegos pedidos',
  'sugerencia-estado': 'Respuestas a peticiones',
  'partida-compartida': 'Partidas compartidas',
  'emulador-anadido': 'Emuladores añadidos',
  'emulador-editado': 'Emuladores cambiados',
  'emulador-quitado': 'Emuladores quitados',
  'guia-editada': 'Guías mejoradas',
  consejo: 'Consejos de emuladores',
};

// ---------------------------------------------------------------- Invitaciones

function Invitaciones() {
  const qc = useQueryClient();
  const datos = useQuery({ queryKey: ['invitaciones'], queryFn: servicio.invitaciones });
  const [para, setPara] = useState('');
  const [clave, setClave] = useState('');
  const [codigo, setCodigo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  const manual = datos.data && !datos.data.tailscale_configurado;

  async function crear() {
    setError(null);
    setCodigo(null);
    try {
      const r = await servicio.crearInvitacion(para.trim(), manual ? clave.trim() : undefined);
      setCodigo(r.codigo);
      setPara('');
      setClave('');
      qc.invalidateQueries({ queryKey: ['invitaciones'] });
    } catch (e) {
      setError(msg(e));
    }
  }

  return (
    <section className="tarjeta col" style={{ gap: 12 }}>
      <h2>Código para un equipo nuevo</h2>
      <span className="tenue pequeno">
        Para quien ya tiene cuenta y quiere usar la app en otro PC. El código lleva una clave de Tailscale de un solo uso: pásalo por privado.
      </span>
      {datos.error && <Fallo error={datos.error} />}
      <div className="fila" style={{ alignItems: 'flex-end', flexWrap: 'wrap' }}>
        <label className="campo" style={{ width: 220 }}>
          <span>Para</span>
          <input className="entrada" value={para} onChange={(e) => setPara(e.target.value)} placeholder="Nombre del amigo" />
        </label>
        {manual && (
          <label className="campo" style={{ flex: 1, minWidth: 260 }}>
            <span>Clave de Tailscale (un solo uso, preaprobada, tag:amigos)</span>
            <input className="entrada codigo" value={clave} onChange={(e) => setClave(e.target.value)} placeholder="tskey-auth-…" />
          </label>
        )}
        <button className="boton primario" onClick={crear} disabled={!para.trim() || (manual && !clave.trim())}>
          Crear código
        </button>
      </div>
      {manual && <span className="pequeno aviso">El servidor no tiene cliente OAuth de Tailscale: crea la clave a mano en la consola de Tailscale y pégala aquí.</span>}
      {error && <div className="error-caja">{error}</div>}
      {codigo && (
        <div className="aviso-caja col" style={{ gap: 8 }}>
          <span>Código para pasar a tu amigo (solo se enseña ahora):</span>
          <textarea className="entrada codigo" readOnly value={codigo} onFocus={(e) => e.target.select()} />
          <button
            className="boton"
            style={{ alignSelf: 'flex-start' }}
            onClick={async () => {
              await navigator.clipboard.writeText(codigo);
              setCopiado(true);
              setTimeout(() => setCopiado(false), 2000);
            }}
          >
            {copiado ? 'Copiado' : 'Copiar'}
          </button>
        </div>
      )}
      {!!datos.data?.invitaciones.length && (
        <div className="lista">
          {datos.data.invitaciones.slice(0, 10).map((i) => (
            <div key={i.id} className="elemento" style={{ padding: '10px 14px' }}>
              <div className="crece">
                <span>
                  <b>{i.para}</b> <span className="pequeno tenue">· {i.estado} · creada {haceCuanto(i.creada_en)}</span>
                </span>
              </div>
              {i.estado === 'activa' && (
                <button className="boton texto peligro" onClick={async () => (await servicio.revocarInvitacion(i.id), qc.invalidateQueries({ queryKey: ['invitaciones'] }))}>
                  Revocar
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
