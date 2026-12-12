//! Ajustes que la app guarda en el equipo: servidor, carpeta de juegos, juegos
//! descargados y emuladores instalados. Van en un JSON en la carpeta de
//! configuración de la app. La sesión de RomM no va aquí (ver `sesion.rs`).

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Servidor {
    /// "tailscale" (invitación) o "directo" (URL en la red de casa)
    pub modo: String,
    /// Nombre del servidor dentro de Tailscale (MagicDNS) o URL directa
    pub host: String,
    pub puerto: u16,
    /// Nombre de la biblioteca, para la interfaz
    pub nombre: String,
    /// Nombre de este equipo en Tailscale
    pub nombre_equipo: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct JuegoLocal {
    pub rom_id: i64,
    pub nombre: String,
    /// Slug de la consola en RomM (ps2, ngc...)
    pub consola: String,
    /// Archivo o carpeta del juego
    pub ruta: PathBuf,
    pub tamano: u64,
    pub descargado_en: u64,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct EmuladorLocal {
    pub id: String,
    pub version: Option<String>,
    pub carpeta: PathBuf,
    /// Programa que se abre al pulsar Jugar
    pub ejecutable: Option<PathBuf>,
}

/// Estado de las partidas de un emulador en este equipo (ver `partidas.rs`).
#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct PartidasLocal {
    /// Versión del servidor de la que parten las partidas de aquí (0: ninguna)
    #[serde(default)]
    pub version: i64,
    /// Huella de los archivos la última vez que se sincronizaron
    #[serde(default)]
    pub huella: u64,
    /// Carpeta del emulador elegida a mano, si la detectada no es la buena
    #[serde(default)]
    pub carpeta: Option<PathBuf>,
    #[serde(default)]
    pub sincronizadas_en: u64,
    /// Se jugó aquí y en otro equipo sin sincronizar: hay que elegir cuáles quedan
    #[serde(default)]
    pub conflicto: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct Ajustes {
    pub servidor: Option<Servidor>,
    pub carpeta_juegos: Option<PathBuf>,
    #[serde(default)]
    pub juegos: BTreeMap<String, JuegoLocal>,
    #[serde(default)]
    pub emuladores: BTreeMap<String, EmuladorLocal>,
    #[serde(default)]
    pub partidas: BTreeMap<String, PartidasLocal>,
}

impl Ajustes {
    pub fn cargar(ruta: &Path) -> Ajustes {
        std::fs::read(ruta)
            .ok()
            .and_then(|b| serde_json::from_slice(&b).ok())
            .unwrap_or_default()
    }

    /// Guarda en un archivo temporal y lo renombra, para no dejarlo a medias.
    pub fn guardar(&self, ruta: &Path) -> std::io::Result<()> {
        if let Some(dir) = ruta.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let tmp = ruta.with_extension("json.tmp");
        std::fs::write(&tmp, serde_json::to_vec_pretty(self).expect("ajustes serializables"))?;
        std::fs::rename(tmp, ruta)
    }
}

#[cfg(test)]
mod pruebas {
    use super::*;

    #[test]
    fn guarda_y_carga() {
        let dir = std::env::temp_dir().join(format!("estanteria-ajustes-{}", std::process::id()));
        let ruta = dir.join("ajustes.json");
        let mut a = Ajustes::default();
        a.carpeta_juegos = Some(PathBuf::from("/juegos"));
        a.juegos.insert(
            "7".into(),
            JuegoLocal { rom_id: 7, nombre: "Okami".into(), consola: "ps2".into(), ruta: "/juegos/ps2/Okami.iso".into(), tamano: 3, descargado_en: 1 },
        );
        a.guardar(&ruta).unwrap();
        let b = Ajustes::cargar(&ruta);
        assert_eq!(b.juegos["7"].nombre, "Okami");
        assert_eq!(b.carpeta_juegos, Some(PathBuf::from("/juegos")));
        std::fs::remove_dir_all(dir).ok();
    }

    #[test]
    fn archivo_roto_da_ajustes_vacios() {
        let ruta = std::env::temp_dir().join(format!("estanteria-roto-{}.json", std::process::id()));
        std::fs::write(&ruta, b"{no es json").unwrap();
        assert!(Ajustes::cargar(&ruta).servidor.is_none());
        std::fs::remove_file(ruta).ok();
    }
}
