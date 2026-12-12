//! La app se actualiza sola desde el servidor de casa.
//!
//! El servicio propio guarda la última versión que publicó la CI y la sirve en
//! el formato del actualizador de Tauri (`/extra/app/actualizacion/...`). La
//! petición va, como todo, por el conector local (Tailscale), así que el
//! actualizador habla con `http://127.0.0.1:<puerto>`. El paquete viene firmado
//! con la clave de la CI y se comprueba contra la clave pública que la CI pone
//! en la configuración (plugins.updater.pubkey); sin ella (compilaciones
//! locales) la app no se actualiza.

use crate::conexion::{asegurar, CABECERA_CLAVE};
use crate::estado::{ATexto, Estado};
use crate::sesion::token_valido;
use serde::Serialize;
use tauri::{AppHandle, Emitter, State};
use tauri_plugin_updater::UpdaterExt;

/// Si esta compilación lleva la clave pública del actualizador.
pub fn activa(app: &AppHandle) -> bool {
    app.config()
        .plugins
        .0
        .get("updater")
        .and_then(|u| u.get("pubkey"))
        .and_then(|k| k.as_str())
        .map(|k| !k.trim().is_empty())
        .unwrap_or(false)
}

#[derive(Serialize)]
pub struct Novedad {
    pub version: String,
    pub actual: String,
    pub notas: Option<String>,
}

async fn buscar(app: &AppHandle, estado: &Estado) -> Result<Option<tauri_plugin_updater::Update>, String> {
    if !activa(app) {
        return Ok(None);
    }
    let c = asegurar(app, estado).await?;
    let token = token_valido(app, estado).await?;
    let url = format!(
        "{}/extra/app/actualizacion/{{{{target}}}}-{{{{arch}}}}-{{{{bundle_type}}}}/{{{{current_version}}}}?base={}",
        c.base,
        urlencoding::encode(&c.base)
    );
    let actualizador = app
        .updater_builder()
        .endpoints(vec![url.parse().txt()?])
        .txt()?
        .header(CABECERA_CLAVE, c.clave.as_str())
        .txt()?
        .header("Authorization", format!("Bearer {token}"))
        .txt()?
        .timeout(std::time::Duration::from_secs(600))
        .build()
        .txt()?;
    actualizador.check().await.txt()
}

/// ¿Hay una versión nueva de la app en el servidor?
#[tauri::command]
pub async fn buscar_actualizacion(app: AppHandle, estado: State<'_, Estado>) -> Result<Option<Novedad>, String> {
    Ok(buscar(&app, &estado).await?.map(|u| Novedad { version: u.version.clone(), actual: u.current_version.clone(), notas: u.body.clone() }))
}

/// Baja la versión nueva, la instala y reinicia la app. Avisa del progreso con el evento "actualizacion".
#[tauri::command]
pub async fn instalar_actualizacion(app: AppHandle, estado: State<'_, Estado>) -> Result<(), String> {
    let u = buscar(&app, &estado).await?.ok_or("Ya tienes la última versión.")?;
    let mut hechos: u64 = 0;
    let a = app.clone();
    u.download_and_install(
        move |trozo, total| {
            hechos += trozo as u64;
            let _ = a.emit("actualizacion", serde_json::json!({ "hechos": hechos, "total": total }));
        },
        || {},
    )
    .await
    .map_err(|e| format!("No se pudo instalar la actualización: {e}"))?;
    app.restart();
}
