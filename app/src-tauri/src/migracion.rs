//! Paso de «El Baúl» a «Sidape».
//!
//! La app cambió de nombre y de identificador (`app.laestanteria.biblioteca` →
//! `app.sidape`). Tauri guarda todo en carpetas con el identificador, así que la
//! primera vez que arranca Sidape mueve lo de antes a las carpetas nuevas, antes
//! de abrir la ventana:
//!
//! - configuración (`ajustes.json`, y `sesion.json` si no hay llavero),
//! - datos locales: emuladores con sus partidas, identidad de Tailscale y el
//!   almacenamiento de la ventana (ajustes de la interfaz, registro...),
//! - la carpeta de juegos por defecto `Documentos/El Baúl` → `Documentos/Sidape`
//!   (solo si es la que propuso la app; una elegida a mano no se toca).
//!
//! Luego corrige las rutas guardadas en `ajustes.json`. Si algo no se puede
//! mover, se queda donde estaba y las rutas siguen apuntando ahí: nunca se
//! borra nada. En Windows, al terminar, desinstala en silencio la app vieja
//! (sin borrar datos) para que no queden dos accesos directos.

use crate::ajustes::Ajustes;
use std::path::{Path, PathBuf};

pub const ID_ANTIGUO: &str = "app.laestanteria.biblioteca";
pub const ID: &str = "app.sidape";
pub const NOMBRE_ANTIGUO: &str = "El Baúl";
pub const NOMBRE: &str = "Sidape";

/// Mueve `viejo` a `nuevo` si `viejo` existe y `nuevo` no existe o está vacío.
/// Devuelve si se movió. Reintenta unos segundos por si la versión anterior
/// aún está cerrándose (pasa al actualizar).
pub fn mover(viejo: &Path, nuevo: &Path) -> Result<bool, String> {
    if !viejo.is_dir() || viejo == nuevo {
        return Ok(false);
    }
    if nuevo.exists() {
        let vacia = std::fs::read_dir(nuevo).map(|mut d| d.next().is_none()).unwrap_or(false);
        if !vacia {
            return Ok(false);
        }
        std::fs::remove_dir(nuevo).map_err(|e| format!("{}: {e}", nuevo.display()))?;
    }
    if let Some(padre) = nuevo.parent() {
        std::fs::create_dir_all(padre).map_err(|e| format!("{}: {e}", padre.display()))?;
    }
    let mut ultimo = None;
    for intento in 0..20 {
        match std::fs::rename(viejo, nuevo) {
            Ok(()) => return Ok(true),
            Err(e) => ultimo = Some(e),
        }
        if intento < 19 {
            std::thread::sleep(std::time::Duration::from_millis(500));
        }
    }
    Err(format!("No se pudo mover {} a {}: {}", viejo.display(), nuevo.display(), ultimo.unwrap()))
}

/// Cambia el principio `de` por `a` en una ruta guardada.
fn cambiar_raiz(ruta: &mut PathBuf, de: &Path, a: &Path) {
    if let Ok(resto) = ruta.strip_prefix(de) {
        *ruta = if resto.as_os_str().is_empty() { a.to_path_buf() } else { a.join(resto) };
    }
}

impl Ajustes {
    /// Corrige todas las rutas guardadas que estaban dentro de `de`.
    pub fn cambiar_raiz(&mut self, de: &Path, a: &Path) {
        if let Some(c) = self.carpeta_juegos.as_mut() {
            cambiar_raiz(c, de, a);
        }
        for j in self.juegos.values_mut() {
            cambiar_raiz(&mut j.ruta, de, a);
        }
        for e in self.emuladores.values_mut() {
            cambiar_raiz(&mut e.carpeta, de, a);
            if let Some(x) = e.ejecutable.as_mut() {
                cambiar_raiz(x, de, a);
            }
        }
        for p in self.partidas.values_mut() {
            if let Some(c) = p.carpeta.as_mut() {
                cambiar_raiz(c, de, a);
            }
        }
    }
}

/// Carpetas del sistema donde Tauri crea las de la app (como `app_config_dir`,
/// `app_local_data_dir`...), sin repetir.
fn bases() -> Vec<PathBuf> {
    let mut v: Vec<PathBuf> = Vec::new();
    let mut candidatas = vec![dirs::config_dir(), dirs::data_local_dir(), dirs::data_dir(), dirs::cache_dir()];
    // En macOS la ventana guarda lo suyo en ~/Library/WebKit/<identificador>
    if cfg!(target_os = "macos") {
        candidatas.push(dirs::home_dir().map(|h| h.join("Library").join("WebKit")));
    }
    for b in candidatas.into_iter().flatten() {
        if !v.contains(&b) {
            v.push(b);
        }
    }
    v
}

/// Lo que hizo la migración, para dejarlo en el registro.
#[derive(Default, Debug)]
pub struct Resultado {
    pub movidas: Vec<(PathBuf, PathBuf)>,
    pub errores: Vec<String>,
}

/// Migra las carpetas de la app (`bases`) y la carpeta de juegos por defecto
/// (dentro de `documentos`). Separada de `migrar` para poder probarla.
pub fn migrar_en(bases: &[PathBuf], documentos: Option<&Path>, id_antiguo: &str, id: &str) -> Resultado {
    let mut r = Resultado::default();
    for b in bases {
        let (viejo, nuevo) = (b.join(id_antiguo), b.join(id));
        match mover(&viejo, &nuevo) {
            Ok(true) => r.movidas.push((viejo, nuevo)),
            Ok(false) => {}
            Err(e) => r.errores.push(e),
        }
    }
    // Los ajustes ya están (si los había) en la carpeta de configuración nueva.
    let ruta_ajustes = bases.iter().map(|b| b.join(id).join("ajustes.json")).find(|p| p.is_file());
    let Some(ruta_ajustes) = ruta_ajustes else { return r };
    let mut a = Ajustes::cargar(&ruta_ajustes);
    let antes = serde_json::to_string(&a).unwrap_or_default();

    for (viejo, nuevo) in &r.movidas {
        a.cambiar_raiz(viejo, nuevo);
    }

    // Carpeta de juegos que propuso la app: Documentos/El Baúl → Documentos/Sidape
    if let (Some(doc), Some(actual)) = (documentos, a.carpeta_juegos.clone()) {
        let (vieja, nueva) = (doc.join(NOMBRE_ANTIGUO), doc.join(NOMBRE));
        if actual == vieja {
            match mover(&vieja, &nueva) {
                Ok(true) => {
                    a.cambiar_raiz(&vieja, &nueva);
                    r.movidas.push((vieja, nueva));
                }
                // No existía aún (nada descargado): se propone ya la nueva
                Ok(false) if !vieja.exists() => a.carpeta_juegos = Some(nueva),
                Ok(false) => {}
                Err(e) => r.errores.push(e),
            }
        }
    }

    if let Some(s) = a.servidor.as_mut() {
        if s.nombre == NOMBRE_ANTIGUO {
            s.nombre = NOMBRE.into();
        }
    }

    if serde_json::to_string(&a).unwrap_or_default() != antes {
        if let Err(e) = a.guardar(&ruta_ajustes) {
            r.errores.push(format!("No se pudieron guardar los ajustes: {e}"));
        }
    }
    r
}

/// Se llama al arrancar, antes de crear la ventana.
pub fn migrar() -> Resultado {
    let r = migrar_en(&bases(), dirs::document_dir().or_else(dirs::home_dir).as_deref(), ID_ANTIGUO, ID);
    #[cfg(windows)]
    if r.errores.is_empty() {
        desinstalar_antigua();
    }
    r
}

/// Quita la instalación de El Baúl (sus accesos directos y su programa) sin
/// tocar datos: el desinstalador de Tauri solo borra datos con /DELETEAPPDATA.
#[cfg(windows)]
fn desinstalar_antigua() {
    let Some(local) = dirs::data_local_dir() else { return };
    let carpeta = local.join(NOMBRE_ANTIGUO);
    let desinstalador = carpeta.join("uninstall.exe");
    let propia = std::env::current_exe().map(|e| e.starts_with(&carpeta)).unwrap_or(true);
    if desinstalador.is_file() && !propia {
        let _ = std::process::Command::new(desinstalador).arg("/S").spawn();
    }
}

#[cfg(test)]
mod pruebas {
    use super::*;
    use crate::ajustes::{EmuladorLocal, JuegoLocal, Servidor};

    fn tmp(n: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("sidape-migracion-{n}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn el_identificador_es_el_de_la_configuracion() {
        let conf: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        assert_eq!(conf["identifier"], ID);
        assert_eq!(conf["productName"], NOMBRE);
    }

    #[test]
    fn mueve_carpetas_juegos_y_corrige_rutas() {
        let raiz = tmp("todo");
        let (config, local, doc) = (raiz.join("config"), raiz.join("local"), raiz.join("Documentos"));
        let emu = local.join("viejo.id/emuladores/pcsx2/v2");
        std::fs::create_dir_all(&emu).unwrap();
        std::fs::write(emu.join("pcsx2.exe"), b"x").unwrap();
        std::fs::create_dir_all(local.join("viejo.id/tailscale")).unwrap();
        std::fs::write(local.join("viejo.id/tailscale/estado"), b"nodo").unwrap();
        let juegos = doc.join(NOMBRE_ANTIGUO).join("ps2");
        std::fs::create_dir_all(&juegos).unwrap();
        std::fs::write(juegos.join("Okami.iso"), b"iso").unwrap();
        // Tauri pudo crear ya la carpeta nueva vacía
        std::fs::create_dir_all(local.join("nuevo.id")).unwrap();

        let mut a = Ajustes::default();
        a.carpeta_juegos = Some(doc.join(NOMBRE_ANTIGUO));
        a.servidor = Some(Servidor { modo: "tailscale".into(), host: "servidor".into(), puerto: 80, nombre: NOMBRE_ANTIGUO.into(), nombre_equipo: "baul-luis".into() });
        a.juegos.insert("7".into(), JuegoLocal { rom_id: 7, nombre: "Okami".into(), consola: "ps2".into(), ruta: juegos.join("Okami.iso"), tamano: 3, descargado_en: 1 });
        a.emuladores.insert("pcsx2".into(), EmuladorLocal { id: "pcsx2".into(), version: Some("v2".into()), carpeta: emu.clone(), ejecutable: Some(emu.join("pcsx2.exe")) });
        a.guardar(&config.join("viejo.id/ajustes.json")).unwrap();

        let r = migrar_en(&[config.clone(), local.clone()], Some(&doc), "viejo.id", "nuevo.id");
        assert!(r.errores.is_empty(), "{:?}", r.errores);
        assert!(!config.join("viejo.id").exists() && !local.join("viejo.id").exists());
        assert_eq!(std::fs::read(local.join("nuevo.id/tailscale/estado")).unwrap(), b"nodo");

        let b = Ajustes::cargar(&config.join("nuevo.id/ajustes.json"));
        let nueva_emu = local.join("nuevo.id/emuladores/pcsx2/v2");
        assert_eq!(b.emuladores["pcsx2"].carpeta, nueva_emu);
        assert_eq!(b.emuladores["pcsx2"].ejecutable.as_ref().unwrap(), &nueva_emu.join("pcsx2.exe"));
        assert!(b.emuladores["pcsx2"].ejecutable.as_ref().unwrap().is_file());
        assert_eq!(b.carpeta_juegos.as_ref().unwrap(), &doc.join(NOMBRE));
        assert_eq!(b.juegos["7"].ruta, doc.join(NOMBRE).join("ps2/Okami.iso"));
        assert!(b.juegos["7"].ruta.is_file());
        let s = b.servidor.unwrap();
        assert_eq!(s.nombre, NOMBRE);
        assert_eq!(s.nombre_equipo, "baul-luis", "la identidad en Tailscale no cambia");

        // Una segunda vez no hace nada
        let r = migrar_en(&[config, local], Some(&doc), "viejo.id", "nuevo.id");
        assert!(r.movidas.is_empty() && r.errores.is_empty());
        std::fs::remove_dir_all(raiz).ok();
    }

    #[test]
    fn no_pisa_una_instalacion_nueva_ni_una_carpeta_elegida_a_mano() {
        let raiz = tmp("pisar");
        let (config, doc) = (raiz.join("config"), raiz.join("Documentos"));
        std::fs::create_dir_all(config.join("viejo.id")).unwrap();
        std::fs::write(config.join("viejo.id/x"), b"viejo").unwrap();
        let mut a = Ajustes::default();
        a.carpeta_juegos = Some(raiz.join("D/Juegos"));
        a.guardar(&config.join("nuevo.id/ajustes.json")).unwrap();
        std::fs::create_dir_all(doc.join(NOMBRE_ANTIGUO)).unwrap();

        let r = migrar_en(&[config.clone()], Some(&doc), "viejo.id", "nuevo.id");
        assert!(r.movidas.is_empty() && r.errores.is_empty());
        assert!(config.join("viejo.id/x").exists(), "lo viejo se queda donde estaba");
        assert!(doc.join(NOMBRE_ANTIGUO).exists());
        assert_eq!(Ajustes::cargar(&config.join("nuevo.id/ajustes.json")).carpeta_juegos, Some(raiz.join("D/Juegos")));
        std::fs::remove_dir_all(raiz).ok();
    }

    #[test]
    fn carpeta_de_juegos_que_aun_no_existe() {
        let raiz = tmp("sinjuegos");
        let (config, doc) = (raiz.join("config"), raiz.join("Documentos"));
        let mut a = Ajustes::default();
        a.carpeta_juegos = Some(doc.join(NOMBRE_ANTIGUO));
        a.guardar(&config.join("viejo.id/ajustes.json")).unwrap();
        migrar_en(&[config.clone()], Some(&doc), "viejo.id", "nuevo.id");
        assert_eq!(Ajustes::cargar(&config.join("nuevo.id/ajustes.json")).carpeta_juegos, Some(doc.join(NOMBRE)));
        std::fs::remove_dir_all(raiz).ok();
    }
}
