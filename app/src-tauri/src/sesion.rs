//! Sesión de RomM. La app entra con usuario y contraseña, pide a RomM un token
//! OAuth2 con los ámbitos que tiene ese usuario y guarda el token de refresco en
//! el llavero del sistema (Administrador de credenciales en Windows). El token
//! de acceso vive solo en memoria y se renueva solo.

use crate::conexion::{asegurar, CABECERA_CLAVE};
use crate::estado::{error_de_respuesta, ATexto, Estado};
use serde::{Deserialize, Serialize};
use std::time::{Duration, Instant};
use tauri::{AppHandle, State};

const SERVICIO_LLAVERO: &str = "sidape";
// Nombre de antes (La Estantería / El Baúl): se lee una vez y se pasa al nuevo,
// así nadie tiene que volver a iniciar sesión.
const SERVICIO_LLAVERO_ANTIGUO: &str = "la-estanteria";
const CUENTA_LLAVERO: &str = "sesion-romm";

#[derive(Default)]
pub struct Sesion {
    pub usuario: Option<String>,
    acceso: Option<String>,
    caduca: Option<Instant>,
    refresco: Option<String>,
    cargada: bool,
}

#[derive(Serialize, Deserialize)]
struct Guardada {
    usuario: String,
    refresco: String,
}

#[derive(Deserialize)]
struct RespuestaToken {
    access_token: String,
    refresh_token: Option<String>,
    #[serde(default = "media_hora")]
    expires: u64,
}

fn media_hora() -> u64 {
    1800
}

fn entrada() -> Option<keyring::Entry> {
    keyring::Entry::new(SERVICIO_LLAVERO, CUENTA_LLAVERO).ok()
}

// Si el sistema no tiene llavero (algunos Linux), se guarda en un archivo de la
// carpeta de configuración, que solo lee el usuario.
fn guardar_llavero(estado: &Estado, g: &Guardada) {
    let json = serde_json::to_string(g).unwrap();
    if entrada().map(|e| e.set_password(&json).is_ok()).unwrap_or(false) {
        let _ = std::fs::remove_file(estado.dir_config.join("sesion.json"));
        return;
    }
    let _ = std::fs::create_dir_all(&estado.dir_config);
    let _ = std::fs::write(estado.dir_config.join("sesion.json"), json);
}

fn leer_llavero(estado: &Estado) -> Option<Guardada> {
    if let Some(j) = entrada().and_then(|e| e.get_password().ok()) {
        return serde_json::from_str(&j).ok();
    }
    if let Some(antigua) = keyring::Entry::new(SERVICIO_LLAVERO_ANTIGUO, CUENTA_LLAVERO).ok() {
        if let Some(g) = antigua.get_password().ok().and_then(|j| serde_json::from_str::<Guardada>(&j).ok()) {
            guardar_llavero(estado, &g);
            if entrada().and_then(|e| e.get_password().ok()).is_some() {
                let _ = antigua.delete_credential();
            }
            return Some(g);
        }
    }
    std::fs::read(estado.dir_config.join("sesion.json"))
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
}

pub async fn borrar(estado: &Estado) {
    if let Some(e) = entrada() {
        let _ = e.delete_credential();
    }
    if let Ok(e) = keyring::Entry::new(SERVICIO_LLAVERO_ANTIGUO, CUENTA_LLAVERO) {
        let _ = e.delete_credential();
    }
    let _ = std::fs::remove_file(estado.dir_config.join("sesion.json"));
    *estado.sesion.lock().await = Sesion { cargada: true, ..Default::default() };
}

async fn pedir_token(app: &AppHandle, estado: &Estado, formulario: &[(&str, &str)]) -> Result<RespuestaToken, String> {
    let c = asegurar(app, estado).await?;
    let res = estado
        .http
        .post(format!("{}/api/token", c.base))
        .header(CABECERA_CLAVE, &c.clave)
        .form(formulario)
        .send()
        .await
        .txt()?;
    if res.status() == 401 {
        return Err("Usuario o contraseña incorrectos.".into());
    }
    if res.status() == 403 {
        return Err("Tu cuenta está desactivada. Habla con quien administra la biblioteca.".into());
    }
    if !res.status().is_success() {
        return Err(error_de_respuesta(res).await);
    }
    res.json().await.txt()
}

fn aplicar(s: &mut Sesion, usuario: &str, t: RespuestaToken) {
    s.usuario = Some(usuario.to_string());
    s.acceso = Some(t.access_token);
    s.caduca = Some(Instant::now() + Duration::from_secs(t.expires.saturating_sub(60).max(30)));
    if let Some(r) = t.refresh_token {
        s.refresco = Some(r);
    }
    s.cargada = true;
}

#[tauri::command]
pub async fn iniciar_sesion(app: AppHandle, estado: State<'_, Estado>, usuario: String, clave: String) -> Result<serde_json::Value, String> {
    let c = asegurar(&app, &estado).await?;
    // Primero preguntamos a RomM qué ámbitos tiene esta cuenta, para pedir un
    // token con todos ellos (RomM rechaza pedir ámbitos que no se tienen).
    let res = estado
        .http
        .get(format!("{}/api/users/me", c.base))
        .header(CABECERA_CLAVE, &c.clave)
        .basic_auth(&usuario, Some(&clave))
        .send()
        .await
        .txt()?;
    if res.status() == 401 || res.status() == 403 {
        return Err("Usuario o contraseña incorrectos.".into());
    }
    if !res.status().is_success() {
        return Err(error_de_respuesta(res).await);
    }
    let yo: serde_json::Value = res.json().await.txt()?;
    let ambitos = yo
        .get("oauth_scopes")
        .and_then(|v| v.as_array())
        .map(|a| a.iter().filter_map(|s| s.as_str()).collect::<Vec<_>>().join(" "))
        .unwrap_or_else(|| "me.read roms.read platforms.read assets.read".into());
    let nombre = yo.get("username").and_then(|v| v.as_str()).unwrap_or(&usuario).to_string();

    let t = pedir_token(&app, &estado, &[("grant_type", "password"), ("username", &usuario), ("password", &clave), ("scope", &ambitos)]).await?;
    let mut s = estado.sesion.lock().await;
    aplicar(&mut s, &nombre, t);
    guardar_llavero(&estado, &Guardada { usuario: nombre, refresco: s.refresco.clone().unwrap_or_default() });
    Ok(yo)
}

/// Token de acceso válido, renovándolo si está a punto de caducar.
pub async fn token_valido(app: &AppHandle, estado: &Estado) -> Result<String, String> {
    let mut s = estado.sesion.lock().await;
    if !s.cargada {
        if let Some(g) = leer_llavero(estado) {
            s.usuario = Some(g.usuario);
            s.refresco = Some(g.refresco);
        }
        s.cargada = true;
    }
    if let (Some(a), Some(c)) = (&s.acceso, s.caduca) {
        if Instant::now() < c {
            return Ok(a.clone());
        }
    }
    let refresco = s.refresco.clone().ok_or("SIN_SESION")?;
    let usuario = s.usuario.clone().unwrap_or_default();
    match pedir_token(app, estado, &[("grant_type", "refresh_token"), ("refresh_token", &refresco)]).await {
        Ok(t) => {
            aplicar(&mut s, &usuario, t);
            guardar_llavero(estado, &Guardada { usuario, refresco: s.refresco.clone().unwrap_or_default() });
            Ok(s.acceso.clone().unwrap())
        }
        Err(e) if e.contains("incorrectos") || e.contains("401") => {
            // El refresco caducó (una semana sin usar la app): hay que volver a entrar.
            drop(s);
            borrar(estado).await;
            Err("SIN_SESION".into())
        }
        Err(e) => Err(e),
    }
}

#[tauri::command]
pub async fn token(app: AppHandle, estado: State<'_, Estado>) -> Result<String, String> {
    token_valido(&app, &estado).await
}

#[tauri::command]
pub async fn cerrar_sesion(estado: State<'_, Estado>) -> Result<(), String> {
    borrar(&estado).await;
    Ok(())
}
