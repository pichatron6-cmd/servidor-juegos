// Administrar (solo administradores): las consolas de la biblioteca, las
// cuentas de los amigos y sus códigos de invitación, todo en un sitio.
//
// Cómo entra un amigo nuevo:
//   1. Aquí se le crea la cuenta de RomM (usuario y contraseña) y, a la vez,
//      un código de invitación con una clave de Tailscale de un solo uso.
//   2. Se le pasa el texto con el código y sus datos.
//   3. Instala la app, pega el código (su equipo entra en la red privada y
//      solo ve la biblioteca) y entra con su usuario y contraseña.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import * as romm from '../api/romm.ts';
import * as servicio from '../api/servicio.ts';
import { estiloConsola, Fallo, Icono } from '../componentes/piezas.tsx';
import { useApp, useConsolas, usePlataformas } from '../estado/contexto.tsx';
import { haceCuanto } from '../util/formato.ts';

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
  return (
    <div className="col" style={{ gap: 18 }}>
      <div>
        <h1>Administrar</h1>
        <span className="tenue">Las consolas de la biblioteca y quién puede entrar. Solo lo ven los administradores.</span>
      </div>
      <Consolas />
      <Amigos />
      <Invitaciones />
    </div>
  );
}

// ---------------------------------------------------------------- Consolas

function Consolas() {
  const qc = useQueryClient();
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

  return (
    <section className="tarjeta col" style={{ gap: 12 }}>
      <h2>Consolas</h2>
      <span className="tenue pequeno">Cada consola es una carpeta dentro de la biblioteca del servidor. Al añadir una, se crea su carpeta y aparece en Inicio.</span>
      {plataformas.error && <Fallo error={plataformas.error} />}
      <div className="consolas-admin">
        {plataformas.data?.map((p) => {
          const e = estiloConsola(p.fs_slug, romm.nombrePlataforma(p));
          return (
            <div key={p.id} className="consola-admin" style={{ ['--c' as string]: e.color }}>
              <b>{e.corto}</b>
              <span className="pequeno">{romm.nombrePlataforma(p)}</span>
              <span className="pequeno tenue">
                {p.rom_count} {p.rom_count === 1 ? 'juego' : 'juegos'} · roms/{p.fs_slug}
              </span>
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
      {soportadas.error && <Fallo error={soportadas.error} />}
      {error && <div className="error-caja">{error}</div>}
      {hecho && <div className="aviso-caja">{hecho}</div>}
    </section>
  );
}

// ---------------------------------------------------------------- Amigos

type Permiso = 'jugar' | 'subir' | 'admin';

const NOMBRE_PERMISO: Record<Permiso, string> = {
  jugar: 'Solo jugar',
  subir: 'Puede subir juegos',
  admin: 'Administrador',
};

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
    `Te he dado acceso a ${d.biblioteca} en El Baúl.`,
    '',
    '1. Instala la app El Baúl (te paso el instalador).',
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

  function permisoDe(u: romm.UsuarioRomm): string {
    if (u.role === 'admin') return NOMBRE_PERMISO.admin;
    if (editor && u.permission_group_id === editor.id) return NOMBRE_PERMISO.subir;
    return NOMBRE_PERMISO.jugar;
  }

  async function crear() {
    setError(null);
    setTexto(null);
    setEnCurso(true);
    const nombre = usuario.trim();
    let creado: romm.UsuarioRomm | null = null;
    try {
      creado = await romm.crearUsuario(nombre, contrasena, permiso === 'admin');
      if (permiso === 'subir') {
        if (!editor) throw new Error('La cuenta está creada, pero RomM no tiene el grupo Editor: ponle el permiso de subir desde la web de RomM.');
        await romm.ponerGrupo(creado.id, editor.id);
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
      qc.invalidateQueries({ queryKey: ['invitaciones'] });
    }
  }

  async function cambiarActivo(u: romm.UsuarioRomm) {
    if (u.enabled && !window.confirm(`¿Desactivar a ${u.username}? No podrá entrar hasta que lo actives otra vez.`)) return;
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
                    · {permisoDe(u)}
                    {u.last_active ? ` · entró ${haceCuanto(u.last_active)}` : ' · aún no ha entrado'}
                    {!u.enabled && ' · desactivado'}
                  </span>
                </span>
              </div>
              {u.id !== yo.id && (
                <button className={`boton texto${u.enabled ? ' peligro' : ''}`} onClick={() => cambiarActivo(u)}>
                  {u.enabled ? 'Desactivar' : 'Activar'}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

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
