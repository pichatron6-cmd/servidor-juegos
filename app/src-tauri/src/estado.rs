//! Estado compartido de la app y utilidades comunes.

use crate::ajustes::Ajustes;
use crate::conexion::Conexion;
use crate::sesion::Sesion;
use crate::transferencias::Registro;
use std::path::PathBuf;
use std::sync::Mutex;

pub struct Estado {
    pub dir_config: PathBuf,
    pub dir_datos: PathBuf,
    pub ajustes: Mutex<Ajustes>,
    pub conexion: tokio::sync::Mutex<Option<Conexion>>,
    pub sesion: tokio::sync::Mutex<Sesion>,
    pub transferencias: Registro,
    pub http: reqwest::Client,
}

impl Estado {
    pub fn nuevo(dir_config: PathBuf, dir_datos: PathBuf) -> Estado {
        let ajustes = Ajustes::cargar(&dir_config.join("ajustes.json"));
        Estado {
            dir_config,
            dir_datos,
            ajustes: Mutex::new(ajustes),
            conexion: tokio::sync::Mutex::new(None),
            sesion: tokio::sync::Mutex::new(Sesion::default()),
            transferencias: Registro::default(),
            http: reqwest::Client::builder()
                .user_agent(concat!("la-estanteria/", env!("CARGO_PKG_VERSION")))
                .connect_timeout(std::time::Duration::from_secs(20))
                .build()
                .expect("cliente HTTP"),
        }
    }

    /// Cambia los ajustes y los guarda en disco.
    pub fn con_ajustes<T>(&self, f: impl FnOnce(&mut Ajustes) -> T) -> Result<T, String> {
        let mut a = self.ajustes.lock().unwrap();
        let r = f(&mut a);
        a.guardar(&self.dir_config.join("ajustes.json")).txt()?;
        Ok(r)
    }

    pub fn ajustes(&self) -> Ajustes {
        self.ajustes.lock().unwrap().clone()
    }
}

/// Convierte cualquier error en el texto que ve la interfaz.
pub trait ATexto<T> {
    fn txt(self) -> Result<T, String>;
}

impl<T, E: std::fmt::Display> ATexto<T> for Result<T, E> {
    fn txt(self) -> Result<T, String> {
        self.map_err(|e| e.to_string())
    }
}

pub fn ahora() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

/// Mensaje de error legible a partir de una respuesta de RomM o del servicio
/// ({"detail": "..."} o {"error": "..."}).
pub async fn error_de_respuesta(res: reqwest::Response) -> String {
    let estado = res.status();
    let cuerpo = res.text().await.unwrap_or_default();
    let detalle = serde_json::from_str::<serde_json::Value>(&cuerpo)
        .ok()
        .and_then(|v| {
            v.get("detail")
                .or_else(|| v.get("error"))
                .map(|d| d.as_str().map(String::from).unwrap_or_else(|| d.to_string()))
        })
        .unwrap_or_else(|| cuerpo.chars().take(200).collect());
    format!("El servidor respondió {}: {}", estado.as_u16(), detalle)
}
