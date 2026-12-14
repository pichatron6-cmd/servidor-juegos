//! Conexión con el servidor a través del conector (programa en Go con tsnet
//! que la app arranca a su lado). El conector abre un puerto local y todas las
//! peticiones, de la interfaz y de las descargas, pasan por él.

use crate::ajustes::Servidor;
use crate::estado::{ATexto, Estado};
use base64::Engine;
use rand::Rng;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_shell::process::{CommandChild, CommandEvent};
use tauri_plugin_shell::ShellExt;

pub const CABECERA_CLAVE: &str = "X-Conector-Clave";
const PREFIJO_INVITACION: &str = "BIBLIO1.";

pub struct Conexion {
    pub puerto: u16,
    pub clave: String,
    hijo: Option<CommandChild>,
}

impl Conexion {
    pub fn base(&self) -> String {
        format!("http://127.0.0.1:{}", self.puerto)
    }
    pub fn parar(&mut self) {
        if let Some(h) = self.hijo.take() {
            let _ = h.kill();
        }
    }
}

/// Lo que va dentro del código de invitación (lo genera el servicio propio).
#[derive(Deserialize, Debug, PartialEq)]
pub struct Invitacion {
    pub v: u32,
    pub k: String,
    pub h: String,
    #[serde(default = "puerto_80")]
    pub p: u16,
    #[serde(default)]
    pub n: String,
    #[serde(default)]
    pub para: String,
}

fn puerto_80() -> u16 {
    80
}

pub fn decodificar_invitacion(codigo: &str) -> Result<Invitacion, String> {
    let limpio: String = codigo.chars().filter(|c| !c.is_whitespace()).collect();
    let resto = limpio
        .strip_prefix(PREFIJO_INVITACION)
        .ok_or("Eso no parece un código de invitación: tiene que empezar por BIBLIO1.")?;
    let bytes = base64::engine::general_purpose::URL_SAFE_NO_PAD
        .decode(resto.trim_end_matches('='))
        .map_err(|_| "El código de invitación está incompleto o mal copiado.".to_string())?;
    let inv: Invitacion = serde_json::from_slice(&bytes).map_err(|_| "El código de invitación está incompleto.".to_string())?;
    if inv.v != 1 || inv.k.is_empty() || inv.h.is_empty() {
        return Err("El código de invitación es de otra versión o está incompleto.".into());
    }
    Ok(inv)
}

/// Nombre de este equipo en la red privada: letras, números y guiones.
pub fn nombre_equipo(para: &str) -> String {
    let base: String = para
        .to_lowercase()
        .chars()
        .map(|c| match c {
            'á' | 'à' | 'ä' => 'a',
            'é' | 'è' | 'ë' => 'e',
            'í' | 'ì' | 'ï' => 'i',
            'ó' | 'ò' | 'ö' => 'o',
            'ú' | 'ù' | 'ü' => 'u',
            'ñ' => 'n',
            c if c.is_ascii_alphanumeric() => c,
            _ => '-',
        })
        .collect();
    let base = base.trim_matches('-').to_string();
    if base.is_empty() {
        "sidape".into()
    } else {
        format!("sidape-{}", &base[..base.len().min(40)])
    }
}

#[derive(Serialize, Clone)]
pub struct DatosConexion {
    pub base: String,
    pub clave: String,
}

#[derive(Deserialize)]
struct EventoConector {
    evento: String,
    #[serde(default)]
    puerto: u16,
    #[serde(default)]
    mensaje: String,
}

async fn arrancar_conector(app: &AppHandle, args: Vec<String>) -> Result<Conexion, String> {
    let clave: String = rand::thread_rng()
        .sample_iter(&rand::distributions::Alphanumeric)
        .take(40)
        .map(char::from)
        .collect();
    let (mut rx, hijo) = app
        .shell()
        .sidecar("sidape-conector")
        .txt()?
        .args(args)
        .env("BIBLIO_CLAVE_LOCAL", &clave)
        .spawn()
        .map_err(|e| format!("No se pudo arrancar el conector: {e}"))?;

    let limite = tokio::time::Instant::now() + std::time::Duration::from_secs(120);
    let mut pendiente = String::new();
    let mut hijo = Some(hijo);
    loop {
        let ev = match tokio::time::timeout_at(limite, rx.recv()).await {
            Ok(Some(ev)) => ev,
            Ok(None) => return Err("El conector se cerró sin avisar.".into()),
            Err(_) => {
                if let Some(h) = hijo.take() {
                    let _ = h.kill();
                }
                return Err("El conector tardó demasiado en conectar.".into());
            }
        };
        match ev {
            CommandEvent::Stdout(bytes) => {
                pendiente.push_str(&String::from_utf8_lossy(&bytes));
                while let Some(fin) = pendiente.find('\n') {
                    let linea: String = pendiente.drain(..=fin).collect();
                    let Ok(e) = serde_json::from_str::<EventoConector>(linea.trim()) else { continue };
                    match e.evento.as_str() {
                        "listo" => {
                            // Seguimos leyendo su salida para avisar si se cae.
                            let app2 = app.clone();
                            tauri::async_runtime::spawn(async move {
                                while let Some(ev) = rx.recv().await {
                                    match ev {
                                        CommandEvent::Stderr(b) => eprintln!("[conector] {}", String::from_utf8_lossy(&b).trim_end()),
                                        CommandEvent::Terminated(_) => {
                                            let _ = app2.emit("conexion-perdida", ());
                                            break;
                                        }
                                        _ => {}
                                    }
                                }
                            });
                            return Ok(Conexion { puerto: e.puerto, clave, hijo });
                        }
                        "error" => {
                            if let Some(h) = hijo.take() {
                                let _ = h.kill();
                            }
                            return Err(e.mensaje);
                        }
                        _ => {
                            let _ = app.emit("conexion-estado", e.mensaje);
                        }
                    }
                }
            }
            CommandEvent::Stderr(b) => eprintln!("[conector] {}", String::from_utf8_lossy(&b).trim_end()),
            CommandEvent::Terminated(_) => return Err("El conector se cerró al arrancar.".into()),
            _ => {}
        }
    }
}

fn args_de(estado: &Estado, s: &Servidor, clave_ts: Option<&str>) -> Vec<String> {
    if s.modo == "directo" {
        return vec!["--directo".into(), s.host.clone()];
    }
    let mut a = vec![
        "--estado".into(),
        estado.dir_datos.join("tailscale").to_string_lossy().into_owned(),
        "--servidor".into(),
        format!("{}:{}", s.host, s.puerto),
        "--nombre".into(),
        s.nombre_equipo.clone(),
    ];
    if let Some(k) = clave_ts {
        a.push("--clave-ts".into());
        a.push(k.into());
    }
    a
}

/// Comprueba que al otro lado está el servicio de la biblioteca.
async fn comprobar(estado: &Estado, c: &Conexion) -> Result<serde_json::Value, String> {
    let res = estado
        .http
        .get(format!("{}/extra/salud", c.base()))
        .header(CABECERA_CLAVE, &c.clave)
        .timeout(std::time::Duration::from_secs(20))
        .send()
        .await
        .map_err(|e| format!("No se llega al servidor: {e}"))?;
    if res.headers().contains_key("x-conector-error") {
        return Err("No hay ningún servidor de la biblioteca en esa dirección. Comprueba que el servidor está encendido y, si ha cambiado de dirección, pulsa «Cambiar dirección o invitación».".into());
    }
    if !res.status().is_success() {
        return Err(format!(
            "El servidor responde, pero no encuentra el servicio de la biblioteca ({}).",
            res.status().as_u16()
        ));
    }
    res.json().await.txt()
}

async fn conectar_con(app: &AppHandle, estado: &Estado, s: Servidor, clave_ts: Option<&str>) -> Result<DatosConexion, String> {
    let mut guard = estado.conexion.lock().await;
    if let Some(mut c) = guard.take() {
        c.parar();
    }
    let mut c = arrancar_conector(app, args_de(estado, &s, clave_ts)).await?;
    let salud = match comprobar(estado, &c).await {
        Ok(v) => v,
        Err(e) => {
            c.parar();
            return Err(e);
        }
    };
    let mut s = s;
    if let Some(n) = salud.get("nombre").and_then(|n| n.as_str()) {
        s.nombre = n.to_string();
    }
    estado.con_ajustes(|a| a.servidor = Some(s))?;
    let datos = DatosConexion { base: c.base(), clave: c.clave.clone() };
    *guard = Some(c);
    Ok(datos)
}

#[tauri::command]
pub async fn conectar_invitacion(app: AppHandle, estado: State<'_, Estado>, codigo: String) -> Result<DatosConexion, String> {
    let inv = decodificar_invitacion(&codigo)?;
    // Una invitación nueva es una identidad nueva en la red privada.
    let _ = std::fs::remove_dir_all(estado.dir_datos.join("tailscale"));
    let s = Servidor {
        modo: "tailscale".into(),
        host: inv.h.clone(),
        puerto: inv.p,
        nombre: if inv.n.is_empty() { "Biblioteca".into() } else { inv.n.clone() },
        nombre_equipo: nombre_equipo(&inv.para),
    };
    conectar_con(&app, &estado, s, Some(&inv.k)).await
}

#[tauri::command]
pub async fn conectar_directo(app: AppHandle, estado: State<'_, Estado>, url: String) -> Result<DatosConexion, String> {
    let mut url = url.trim().trim_end_matches('/').to_string();
    if !url.starts_with("http://") && !url.starts_with("https://") {
        url = format!("http://{url}");
    }
    let s = Servidor { modo: "directo".into(), host: url, puerto: 0, nombre: "Biblioteca".into(), nombre_equipo: String::new() };
    conectar_con(&app, &estado, s, None).await
}

/// Datos para hablar con el servidor; conecta con el servidor guardado si hace falta.
pub async fn asegurar(app: &AppHandle, estado: &Estado) -> Result<DatosConexion, String> {
    {
        let g = estado.conexion.lock().await;
        if let Some(c) = g.as_ref() {
            return Ok(DatosConexion { base: c.base(), clave: c.clave.clone() });
        }
    }
    let s = estado.ajustes().servidor.ok_or("SIN_SERVIDOR")?;
    conectar_con(app, estado, s, None).await
}

#[tauri::command]
pub async fn conexion(app: AppHandle, estado: State<'_, Estado>) -> Result<DatosConexion, String> {
    asegurar(&app, &estado).await
}

/// El conector se cayó: se olvida para que la próxima petición lo arranque.
#[tauri::command]
pub async fn reconectar(app: AppHandle, estado: State<'_, Estado>) -> Result<DatosConexion, String> {
    if let Some(mut c) = estado.conexion.lock().await.take() {
        c.parar();
    }
    asegurar(&app, &estado).await
}

#[tauri::command]
pub async fn olvidar_servidor(app: AppHandle, estado: State<'_, Estado>) -> Result<(), String> {
    if let Some(mut c) = estado.conexion.lock().await.take() {
        c.parar();
    }
    crate::sesion::borrar(&estado).await;
    let _ = std::fs::remove_dir_all(estado.dir_datos.join("tailscale"));
    estado.con_ajustes(|a| a.servidor = None)?;
    let _ = app.emit("sesion-cerrada", ());
    Ok(())
}

pub fn parar_al_salir(app: &AppHandle) {
    let estado = app.state::<Estado>();
    if let Ok(mut g) = estado.conexion.try_lock() {
        if let Some(mut c) = g.take() {
            c.parar();
        }
    };
}

#[cfg(test)]
mod pruebas {
    use super::*;

    fn codigo(json: &str) -> String {
        format!("BIBLIO1.{}", base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(json))
    }

    #[test]
    fn decodifica_la_invitacion_del_servicio() {
        let c = codigo(r#"{"v":1,"k":"tskey-auth-abc","h":"servidor","p":80,"n":"Sidape","para":"Luis"}"#);
        let inv = decodificar_invitacion(&format!("  {c}\n")).unwrap();
        assert_eq!(inv.k, "tskey-auth-abc");
        assert_eq!(inv.h, "servidor");
        assert_eq!(inv.p, 80);
        assert_eq!(inv.n, "Sidape");
    }

    #[test]
    fn rechaza_codigos_malos() {
        assert!(decodificar_invitacion("hola").is_err());
        assert!(decodificar_invitacion("BIBLIO1.@@@").is_err());
        assert!(decodificar_invitacion(&codigo(r#"{"v":2,"k":"x","h":"y"}"#)).is_err());
        assert!(decodificar_invitacion(&codigo(r#"{"v":1,"k":"","h":"y"}"#)).is_err());
    }

    #[test]
    fn nombre_de_equipo() {
        assert_eq!(nombre_equipo("Lucía Pérez"), "sidape-lucia-perez");
        assert_eq!(nombre_equipo(""), "sidape");
    }
}
