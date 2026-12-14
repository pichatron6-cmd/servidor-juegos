mod actualizacion;
mod ajustes;
mod conexion;
mod emuladores;
mod estado;
mod migracion;
mod partidas;
mod sesion;
mod transferencias;

use estado::Estado;
use serde::Serialize;
use tauri::{Manager, State};

#[derive(Serialize)]
struct EstadoApp {
    servidor: Option<ajustes::Servidor>,
    carpeta_juegos: Option<std::path::PathBuf>,
    version: &'static str,
    sistema: &'static str,
    /// Si esta compilación sabe actualizarse sola (lleva la clave pública de la CI)
    actualizable: bool,
}

/// Lo que la interfaz necesita al arrancar para decidir qué pantalla enseñar.
#[tauri::command]
fn estado_app(app: tauri::AppHandle, estado: State<'_, Estado>) -> EstadoApp {
    let a = estado.ajustes();
    EstadoApp {
        servidor: a.servidor,
        carpeta_juegos: a.carpeta_juegos,
        version: env!("CARGO_PKG_VERSION"),
        actualizable: actualizacion::activa(&app),
        sistema: if cfg!(windows) {
            "windows"
        } else if cfg!(target_os = "macos") {
            "macos"
        } else {
            "linux"
        },
    }
}

#[derive(Serialize)]
struct InfoArchivo {
    ruta: String,
    nombre: String,
    tamano: u64,
    carpeta: bool,
    /// Consolas probables de una carpeta por lo que tiene dentro (ps3, win...).
    consolas: Vec<String>,
}

/// Nombre y tamaño de un archivo elegido para subir (la interfaz no puede leer el disco).
#[tauri::command]
async fn info_archivo(ruta: String) -> Result<InfoArchivo, String> {
    let p = std::path::Path::new(&ruta);
    let m = std::fs::metadata(p).map_err(|e| format!("No se puede leer {ruta}: {e}"))?;
    let (tamano, consolas) = if m.is_dir() {
        let archivos = transferencias::listar_carpeta(p)?;
        (archivos.iter().map(|a| a.tamano).sum(), transferencias::pistas_carpeta(&archivos))
    } else {
        (m.len(), Vec::new())
    };
    Ok(InfoArchivo {
        nombre: p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
        tamano,
        carpeta: m.is_dir(),
        consolas,
        ruta,
    })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Antes de nada (y de crear la ventana): lo que dejó El Baúl pasa a Sidape.
    let migracion = migracion::migrar();
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(move |app| {
            let config = app.path().app_config_dir()?;
            let datos = app.path().app_local_data_dir()?;
            std::fs::create_dir_all(&config)?;
            std::fs::create_dir_all(&datos)?;
            if !migracion.movidas.is_empty() || !migracion.errores.is_empty() {
                let _ = std::fs::write(datos.join("migracion-sidape.txt"), format!("{migracion:#?}\n"));
            }
            let estado = Estado::nuevo(config, datos.clone());
            // Si no hay carpeta de juegos, se propone una en Documentos.
            if estado.ajustes().carpeta_juegos.is_none() {
                let base = app
                    .path()
                    .document_dir()
                    .or_else(|_| app.path().home_dir())
                    .unwrap_or_else(|_| datos.clone());
                let _ = estado.con_ajustes(|a| a.carpeta_juegos = Some(base.join(migracion::NOMBRE)));
            }
            app.manage(estado);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            estado_app,
            actualizacion::buscar_actualizacion,
            actualizacion::instalar_actualizacion,
            info_archivo,
            conexion::conectar_invitacion,
            conexion::conectar_directo,
            conexion::conexion,
            conexion::reconectar,
            conexion::olvidar_servidor,
            sesion::iniciar_sesion,
            sesion::token,
            sesion::cerrar_sesion,
            transferencias::descargar_juego,
            transferencias::subir_juego,
            transferencias::transferencias,
            transferencias::pausar_transferencia,
            transferencias::reanudar_transferencia,
            transferencias::cancelar_transferencia,
            transferencias::quitar_transferencia,
            partidas::partidas_estado,
            partidas::partidas_antes_de_jugar,
            partidas::partidas_subir,
            partidas::partidas_bajar,
            partidas::partidas_fijar_carpeta,
            partidas::partidas_abrir_copias,
            partidas::partida_juego_bajar,
            emuladores::instalar_emulador,
            emuladores::fijar_ejecutable_emulador,
            emuladores::quitar_emulador,
            emuladores::locales,
            emuladores::fijar_carpeta_juegos,
            emuladores::borrar_juego_local,
            emuladores::jugar,
        ])
        .build(tauri::generate_context!())
        .expect("no se pudo arrancar la app")
        .run(|app, ev| {
            if let tauri::RunEvent::Exit = ev {
                conexion::parar_al_salir(app);
            }
        });
}
