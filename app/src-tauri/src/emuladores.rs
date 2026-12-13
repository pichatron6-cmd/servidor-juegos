//! Emuladores: instalarlos desde sus publicaciones oficiales (el servicio de
//! la biblioteca da el enlace de GitHub de la última versión), encontrar su
//! programa y abrir un juego descargado con el botón Jugar.

use crate::ajustes::EmuladorLocal;
use crate::estado::{ATexto, Estado};
use crate::transferencias::{descargar_a, extraer_zip, nombre_seguro, Avance, Info};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicU8;
use tauri::{AppHandle, Manager, State};

/// Nombres del programa de cada emulador, por orden de preferencia.
/// En Linux se usa el AppImage descargado, que no necesita esta lista.
pub fn ejecutables(id: &str) -> &'static [&'static str] {
    match id {
        "duckstation" => &["duckstation-qt-x64-ReleaseLTCG.exe", "duckstation-qt.exe"],
        "pcsx2" => &["pcsx2-qt.exe", "pcsx2-qtx64-avx2.exe", "pcsx2.exe"],
        "rpcs3" => &["rpcs3.exe"],
        "shadps4" => &["shadPS4.exe", "shadps4.exe"],
        "ppsspp" => &["PPSSPPWindows64.exe", "PPSSPPWindows.exe"],
        "dolphin" => &["Dolphin.exe"],
        "cemu" => &["Cemu.exe"],
        "azahar" => &["azahar.exe", "azahar-qt.exe"],
        "melonds" => &["melonDS.exe"],
        "xemu" => &["xemu.exe"],
        "xenia" => &["xenia_canary.exe", "xenia.exe"],
        "retroarch" => &["retroarch.exe"],
        _ => &[],
    }
}

/// Extensiones de juego que se buscan dentro de un juego que es una carpeta.
const EXT_JUEGO: &[&str] = &["m3u", "cue", "chd", "iso", "rvz", "gcz", "wbfs", "cso", "pbp", "xiso", "wua", "wud", "wux", "rpx", "3ds", "cci", "cia", "nds", "dsi", "srl", "pkg", "bin"];

/// Programa del emulador dentro de su carpeta.
pub fn buscar_ejecutable(id: &str, carpeta: &Path) -> Option<PathBuf> {
    let archivos: Vec<PathBuf> = walkdir::WalkDir::new(carpeta)
        .max_depth(4)
        .into_iter()
        .filter_map(|e| e.ok())
        .filter(|e| e.file_type().is_file())
        .map(|e| e.into_path())
        .collect();
    for nombre in ejecutables(id) {
        if let Some(p) = archivos.iter().find(|p| p.file_name().map(|n| n.to_string_lossy().eq_ignore_ascii_case(nombre)).unwrap_or(false)) {
            return Some(p.clone());
        }
    }
    if let Some(p) = archivos.iter().find(|p| p.extension().map(|e| e.eq_ignore_ascii_case("appimage")).unwrap_or(false)) {
        return Some(p.clone());
    }
    // macOS: el programa está dentro del paquete .app (Contents/MacOS/...).
    let apps: Vec<PathBuf> = walkdir::WalkDir::new(carpeta)
        .max_depth(3)
        .into_iter()
        .filter_map(|e| e.ok())
        .filter(|e| e.file_type().is_dir() && e.path().extension().map(|x| x.eq_ignore_ascii_case("app")).unwrap_or(false))
        .map(|e| e.into_path())
        .collect();
    for app in apps {
        if let Ok(rd) = std::fs::read_dir(app.join("Contents/MacOS")) {
            let mut v: Vec<PathBuf> = rd.filter_map(|e| e.ok()).map(|e| e.path()).filter(|p| p.is_file()).collect();
            v.sort();
            if let Some(p) = v.into_iter().next() {
                return Some(p);
            }
        }
    }
    // Linux: un binario suelto con el nombre del emulador.
    archivos.into_iter().find(|p| {
        let n = p.file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
        p.extension().is_none() && n.starts_with(&id.to_lowercase())
    })
}

/// Descomprime con el `tar` del sistema (.tar.xz, .tar.gz), que traen Linux, macOS y Windows 10+.
fn extraer_tar(archivo: &Path, destino: &Path) -> Result<(), String> {
    let st = std::process::Command::new("tar")
        .arg("-xf")
        .arg(archivo)
        .arg("-C")
        .arg(destino)
        .status()
        .map_err(|e| format!("No se pudo ejecutar tar: {e}"))?;
    if st.success() { Ok(()) } else { Err("No se pudo descomprimir el archivo del emulador.".into()) }
}

/// macOS: monta la imagen .dmg y copia el .app que contiene.
#[cfg(target_os = "macos")]
fn extraer_dmg(archivo: &Path, destino: &Path) -> Result<(), String> {
    let montaje = destino.join("_montaje");
    std::fs::create_dir_all(&montaje).txt()?;
    let ok = std::process::Command::new("hdiutil")
        .args(["attach", "-nobrowse", "-readonly", "-mountpoint"])
        .arg(&montaje)
        .arg(archivo)
        .status()
        .map(|s| s.success())
        .unwrap_or(false);
    if !ok {
        return Err("No se pudo abrir la imagen .dmg del emulador.".into());
    }
    let mut r = Err("La imagen .dmg no contiene ninguna aplicación.".to_string());
    if let Ok(rd) = std::fs::read_dir(&montaje) {
        for e in rd.filter_map(|e| e.ok()) {
            if e.path().extension().map(|x| x == "app").unwrap_or(false) {
                let st = std::process::Command::new("cp").arg("-R").arg(e.path()).arg(destino).status();
                r = match st {
                    Ok(s) if s.success() => Ok(()),
                    _ => Err("No se pudo copiar la aplicación del .dmg.".into()),
                };
                break;
            }
        }
    }
    let _ = std::process::Command::new("hdiutil").arg("detach").arg(&montaje).arg("-quiet").status();
    let _ = std::fs::remove_dir(&montaje);
    r
}

#[cfg(not(target_os = "macos"))]
fn extraer_dmg(_: &Path, _: &Path) -> Result<(), String> {
    Err("Las imágenes .dmg solo se abren en macOS.".into())
}

/// El archivo que hay que pasar al emulador. Si el juego es una carpeta, se
/// busca dentro (EBOOT.BIN para PS3, o el primer disco).
pub fn archivo_a_abrir(emulador: &str, ruta: &Path) -> PathBuf {
    if !ruta.is_dir() {
        return ruta.to_path_buf();
    }
    let archivos: Vec<PathBuf> = walkdir::WalkDir::new(ruta)
        .into_iter()
        .filter_map(|e| e.ok())
        .filter(|e| e.file_type().is_file())
        .map(|e| e.into_path())
        .collect();
    if emulador == "rpcs3" {
        if let Some(p) = archivos.iter().find(|p| p.file_name().map(|n| n.eq_ignore_ascii_case("EBOOT.BIN")).unwrap_or(false)) {
            return p.clone();
        }
    }
    for ext in EXT_JUEGO {
        let mut v: Vec<&PathBuf> = archivos
            .iter()
            .filter(|p| p.extension().map(|e| e.to_string_lossy().eq_ignore_ascii_case(ext)).unwrap_or(false))
            .collect();
        v.sort();
        if let Some(p) = v.first() {
            return (*p).clone();
        }
    }
    ruta.to_path_buf()
}

/// Argumentos para abrir un juego con cada emulador.
pub fn argumentos(emulador: &str, juego: &Path) -> Vec<String> {
    let j = juego.to_string_lossy().into_owned();
    match emulador {
        "dolphin" => vec!["-e".into(), j],
        "cemu" => vec!["-g".into(), j],
        "xemu" => vec!["-dvd_path".into(), j],
        "pcsx2" => vec!["--".into(), j],
        _ => vec![j],
    }
}

/// Argumentos a partir de una plantilla como `--fullscreen "{juego}"`: se
/// separa por espacios (respetando comillas) y `{juego}` se cambia por la ruta.
pub fn argumentos_plantilla(plantilla: &str, juego: &Path) -> Vec<String> {
    let j = juego.to_string_lossy();
    let mut salida = Vec::new();
    let mut actual = String::new();
    let mut comillas: Option<char> = None;
    let mut hay = false;
    for c in plantilla.chars() {
        match (comillas, c) {
            (None, '"' | '\'') => {
                comillas = Some(c);
                hay = true;
            }
            (Some(q), c) if c == q => comillas = None,
            (None, c) if c.is_whitespace() => {
                if hay {
                    salida.push(std::mem::take(&mut actual).replace("{juego}", &j));
                    hay = false;
                }
            }
            (_, c) => {
                actual.push(c);
                hay = true;
            }
        }
    }
    if hay {
        salida.push(actual.replace("{juego}", &j));
    }
    salida
}

/// Núcleos de RetroArch que sirven para cada consola (slug de RomM), por orden
/// de preferencia. El nombre es el del archivo sin `_libretro.dll/.so/.dylib`.
pub fn nucleos_retroarch(consola: &str) -> &'static [&'static str] {
    match consola {
        "nes" | "famicom" => &["mesen", "fceumm", "nestopia"],
        "snes" | "sfam" => &["snes9x", "bsnes"],
        "n64" => &["mupen64plus_next", "parallel_n64"],
        "gba" => &["mgba", "vba_next"],
        "nds" | "nintendo-dsi" => &["melondsds", "melonds", "desmume"],
        "gb" | "gbc" => &["gambatte", "sameboy", "mgba"],
        "genesis-slash-megadrive" | "sms" | "gamegear" => &["genesis_plus_gx", "picodrive"],
        _ => &[],
    }
}

/// Extensión de los núcleos en este sistema.
fn ext_nucleo() -> &'static str {
    if cfg!(windows) {
        "dll"
    } else if cfg!(target_os = "macos") {
        "dylib"
    } else {
        "so"
    }
}

/// Carpetas donde RetroArch guarda los núcleos que se instalan desde su
/// "Actualizador en línea": junto al programa (instalación de Windows) y en
/// la carpeta de configuración de cada sistema.
fn carpetas_nucleos(exe: &Path) -> Vec<PathBuf> {
    let mut v = vec![];
    if let Some(d) = exe.parent() {
        v.push(d.join("cores"));
    }
    let var = |n: &str| std::env::var_os(n).map(PathBuf::from);
    if cfg!(windows) {
        if let Some(a) = var("APPDATA") {
            v.push(a.join("RetroArch").join("cores"));
        }
    } else if cfg!(target_os = "macos") {
        if let Some(h) = var("HOME") {
            v.push(h.join("Library/Application Support/RetroArch/cores"));
        }
    } else {
        let config = var("XDG_CONFIG_HOME").or_else(|| var("HOME").map(|h| h.join(".config")));
        if let Some(c) = config {
            v.push(c.join("retroarch/cores"));
        }
        v.push(PathBuf::from("/usr/lib/libretro"));
        v.push(PathBuf::from("/usr/lib/x86_64-linux-gnu/libretro"));
    }
    v
}

/// Núcleo de RetroArch para un juego de `consola`. `Ok(None)` si la app no
/// conoce la consola (RetroArch se abre sin núcleo, como antes); error con
/// instrucciones si la conoce pero no hay ningún núcleo instalado.
pub fn buscar_nucleo(consola: &str, carpetas: &[PathBuf]) -> Result<Option<PathBuf>, String> {
    let nucleos = nucleos_retroarch(consola);
    if nucleos.is_empty() {
        return Ok(None);
    }
    for n in nucleos {
        for c in carpetas {
            let p = c.join(format!("{n}_libretro.{}", ext_nucleo()));
            if p.is_file() {
                return Ok(Some(p));
            }
        }
    }
    Err(format!(
        "Falta el núcleo de RetroArch para esta consola. Abre RetroArch y ve a Menú principal → Actualizador en línea → Descargador de núcleos, e instala \"{}\". Luego vuelve a pulsar Jugar.",
        nucleos[0]
    ))
}

#[derive(Deserialize)]
pub struct PeticionEmulador {
    pub id: String,
    pub nombre: String,
    pub version: Option<String>,
    pub url: String,
    pub archivo: String,
    #[serde(default)]
    pub tamano: u64,
}

fn url_oficial(u: &str) -> bool {
    // Solo publicaciones oficiales en GitHub, que es lo que da el catálogo.
    u.starts_with("https://github.com/") || u.starts_with("https://objects.githubusercontent.com/")
}

async fn instalar(app: &AppHandle, estado: &Estado, id_t: &str, flag: &AtomicU8, p: &PeticionEmulador) -> Result<Option<serde_json::Value>, String> {
    if !url_oficial(&p.url) {
        return Err("Solo se instalan emuladores desde su publicación oficial en GitHub.".into());
    }
    let id = nombre_seguro(&p.id);
    let base = estado.dir_datos.join("emuladores").join(&id);
    let descargas = base.join("_descarga");
    tokio::fs::create_dir_all(&descargas).await.txt()?;
    let archivo = nombre_seguro(&p.archivo);
    let parcial = descargas.join(format!("{archivo}.parcial"));
    let mut avance = Avance::new(app, &estado.transferencias, id_t);
    descargar_a(estado, &mut avance, flag, &p.url, &[], &parcial, p.tamano).await?;
    let descargado = descargas.join(&archivo);
    tokio::fs::rename(&parcial, &descargado).await.txt()?;

    let version = p.version.clone().unwrap_or_else(|| "actual".into());
    let carpeta = base.join(nombre_seguro(&version));
    let _ = tokio::fs::remove_dir_all(&carpeta).await;
    tokio::fs::create_dir_all(&carpeta).await.txt()?;
    estado.transferencias.cambiar(app, id_t, |i| i.mensaje = Some("Descomprimiendo…".into()));

    let minus = archivo.to_lowercase();
    let (d, c) = (descargado.clone(), carpeta.clone());
    let mut instalador = false;
    if minus.ends_with(".zip") {
        tokio::task::spawn_blocking(move || extraer_zip(&d, &c)).await.txt()??;
    } else if minus.ends_with(".7z") {
        tokio::task::spawn_blocking(move || sevenz_rust2::decompress_file(&d, &c).map_err(|e| format!("No se pudo descomprimir: {e}")))
            .await
            .txt()??;
    } else if minus.ends_with(".tar.xz") || minus.ends_with(".tar.gz") || minus.ends_with(".tgz") {
        tokio::task::spawn_blocking(move || extraer_tar(&d, &c)).await.txt()??;
    } else if minus.ends_with(".dmg") {
        tokio::task::spawn_blocking(move || extraer_dmg(&d, &c)).await.txt()??;
    } else if minus.ends_with(".appimage") {
        let destino = carpeta.join(&archivo);
        tokio::fs::copy(&descargado, &destino).await.txt()?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&destino, std::fs::Permissions::from_mode(0o755)).txt()?;
        }
    } else if minus.ends_with(".exe") || minus.ends_with(".msi") {
        // Algunos emuladores solo publican instalador: se abre y la persona
        // indica después dónde quedó el programa.
        let destino = carpeta.join(&archivo);
        tokio::fs::copy(&descargado, &destino).await.txt()?;
        instalador = true;
    } else {
        return Err(format!("No sé abrir {archivo}. Instálalo desde la web oficial y elige su programa a mano."));
    }
    let _ = tokio::fs::remove_dir_all(&descargas).await;

    // Se borran las versiones anteriores.
    if let Ok(mut rd) = tokio::fs::read_dir(&base).await {
        while let Ok(Some(e)) = rd.next_entry().await {
            if e.path() != carpeta {
                let _ = tokio::fs::remove_dir_all(e.path()).await;
            }
        }
    }

    let ejecutable = if instalador { None } else { buscar_ejecutable(&id, &carpeta) };
    if instalador {
        let _ = std::process::Command::new(carpeta.join(&archivo)).current_dir(&carpeta).spawn();
    }
    let local = EmuladorLocal { id: p.id.clone(), version: p.version.clone(), carpeta: carpeta.clone(), ejecutable: ejecutable.clone() };
    estado.con_ajustes(|a| a.emuladores.insert(p.id.clone(), local))?;
    Ok(Some(serde_json::json!({ "ejecutable": ejecutable, "instalador": instalador })))
}

#[tauri::command]
pub async fn instalar_emulador(app: AppHandle, estado: State<'_, Estado>, peticion: PeticionEmulador) -> Result<String, String> {
    let id_t = format!("emulador-{}", peticion.id);
    let flag = estado.transferencias.empezar(
        &app,
        Info {
            id: id_t.clone(),
            tipo: "emulador".into(),
            titulo: format!("{} {}", peticion.nombre, peticion.version.clone().unwrap_or_default()).trim().to_string(),
            hechos: 0,
            total: peticion.tamano,
            estado: "en_curso".into(),
            mensaje: None,
            rom_id: None,
            resultado: None,
        },
    )?;
    let app2 = app.clone();
    let id2 = id_t.clone();
    tauri::async_runtime::spawn(async move {
        let estado = app2.state::<Estado>();
        let r = instalar(&app2, &estado, &id2, &flag, &peticion).await;
        estado.transferencias.terminar(&app2, &id2, &r);
    });
    Ok(id_t)
}

#[tauri::command]
pub fn fijar_ejecutable_emulador(estado: State<'_, Estado>, id: String, ruta: String) -> Result<(), String> {
    let p = PathBuf::from(&ruta);
    if !p.is_file() {
        return Err("Eso no es un archivo.".into());
    }
    estado.con_ajustes(|a| {
        let carpeta = p.parent().map(Path::to_path_buf).unwrap_or_default();
        let e = a.emuladores.entry(id.clone()).or_insert(EmuladorLocal { id: id.clone(), version: None, carpeta, ejecutable: None });
        e.ejecutable = Some(p.clone());
    })
}

#[tauri::command]
pub fn quitar_emulador(estado: State<'_, Estado>, id: String) -> Result<(), String> {
    let base = estado.dir_datos.join("emuladores").join(nombre_seguro(&id));
    let _ = std::fs::remove_dir_all(base);
    estado.con_ajustes(|a| {
        a.emuladores.remove(&id);
    })
}

#[derive(Serialize)]
pub struct Local {
    juegos: Vec<crate::ajustes::JuegoLocal>,
    emuladores: Vec<EmuladorLocal>,
    carpeta_juegos: Option<PathBuf>,
}

/// Juegos descargados (los que ya no están en disco se olvidan) y emuladores.
#[tauri::command]
pub fn locales(estado: State<'_, Estado>) -> Result<Local, String> {
    let a = estado.con_ajustes(|a| {
        a.juegos.retain(|_, j| j.ruta.exists());
        a.clone()
    })?;
    Ok(Local { juegos: a.juegos.into_values().collect(), emuladores: a.emuladores.into_values().collect(), carpeta_juegos: a.carpeta_juegos })
}

#[tauri::command]
pub fn fijar_carpeta_juegos(estado: State<'_, Estado>, ruta: String) -> Result<(), String> {
    let p = PathBuf::from(ruta);
    std::fs::create_dir_all(&p).map_err(|e| format!("No se pudo usar esa carpeta: {e}"))?;
    estado.con_ajustes(|a| a.carpeta_juegos = Some(p))
}

#[tauri::command]
pub fn borrar_juego_local(estado: State<'_, Estado>, rom_id: i64) -> Result<(), String> {
    let j = estado.ajustes().juegos.get(&rom_id.to_string()).cloned();
    if let Some(j) = j {
        // Solo se borra si está dentro de la carpeta de juegos.
        let dentro = estado.ajustes().carpeta_juegos.map(|c| j.ruta.starts_with(c)).unwrap_or(false);
        if dentro {
            if j.ruta.is_dir() {
                std::fs::remove_dir_all(&j.ruta).txt()?;
            } else {
                let _ = std::fs::remove_file(&j.ruta);
            }
        }
    }
    estado.con_ajustes(|a| {
        a.juegos.remove(&rom_id.to_string());
    })
}

/// melonDS y otros emuladores en Windows no abren rutas con tildes o ñ que les
/// llegan por la línea de órdenes («This ROM file does not exist»). Se les pasa la
/// ruta corta 8.3, que es ASCII; si el disco no guarda nombres cortos, un enlace
/// duro sin tildes en la carpeta temporal (mismo disco). Si nada vale, la ruta tal cual.
#[cfg(windows)]
fn ruta_para_emulador(ruta: &Path) -> PathBuf {
    let ascii = |p: &Path| p.to_string_lossy().is_ascii();
    if ascii(ruta) {
        return ruta.to_path_buf();
    }
    if let Some(corta) = ruta_corta(ruta).filter(|c| ascii(c)) {
        return corta;
    }
    if ruta.is_file() {
        let carpeta = std::env::temp_dir().join("el-baul-juegos");
        let _ = std::fs::create_dir_all(&carpeta);
        if let Some(carpeta) = ruta_corta(&carpeta).filter(|c| ascii(c)) {
            let nombre: String = ruta
                .file_name()
                .map(|n| n.to_string_lossy().chars().map(|c| if c.is_ascii_alphanumeric() || ".-_ ()".contains(c) { c } else { '_' }).collect())
                .unwrap_or_else(|| "juego".into());
            let enlace = carpeta.join(nombre);
            let _ = std::fs::remove_file(&enlace);
            if std::fs::hard_link(ruta, &enlace).is_ok() {
                return enlace;
            }
        }
    }
    ruta.to_path_buf()
}

#[cfg(not(windows))]
fn ruta_para_emulador(ruta: &Path) -> PathBuf {
    ruta.to_path_buf()
}

#[cfg(windows)]
fn ruta_corta(ruta: &Path) -> Option<PathBuf> {
    use std::ffi::OsString;
    use std::os::windows::ffi::{OsStrExt, OsStringExt};
    use windows_sys::Win32::Storage::FileSystem::GetShortPathNameW;
    let larga: Vec<u16> = ruta.as_os_str().encode_wide().chain(Some(0)).collect();
    // SAFETY: larga acaba en 0 y el búfer tiene el tamaño que pide la propia función.
    let n = unsafe { GetShortPathNameW(larga.as_ptr(), std::ptr::null_mut(), 0) };
    if n == 0 {
        return None;
    }
    let mut buf = vec![0u16; n as usize];
    let m = unsafe { GetShortPathNameW(larga.as_ptr(), buf.as_mut_ptr(), n) };
    if m == 0 || m >= n {
        return None;
    }
    buf.truncate(m as usize);
    Some(PathBuf::from(OsString::from_wide(&buf)))
}

/// Abre un juego descargado con su emulador. Para PC (sin emulador) abre la carpeta.
#[tauri::command]
pub fn jugar(app: AppHandle, estado: State<'_, Estado>, rom_id: i64, emulador: Option<String>, argumentos: Option<String>) -> Result<(), String> {
    let a = estado.ajustes();
    let j = a.juegos.get(&rom_id.to_string()).ok_or("Descarga el juego primero.")?;
    let Some(emu) = emulador else {
        use tauri_plugin_opener::OpenerExt;
        return app.opener().reveal_item_in_dir(&j.ruta).txt();
    };
    let e = a.emuladores.get(&emu).ok_or("Instala primero su emulador en la pantalla Emuladores.")?;
    let exe = e.ejecutable.clone().ok_or("Falta indicar dónde está el programa del emulador (pantalla Emuladores).")?;
    let juego = ruta_para_emulador(&archivo_a_abrir(&emu, &j.ruta));
    // Los emuladores que añade el grupo traen su plantilla de argumentos.
    let mut args = match argumentos.as_deref().map(str::trim).filter(|a| !a.is_empty()) {
        Some(plantilla) => argumentos_plantilla(plantilla, &juego),
        None => self::argumentos(&emu, &juego),
    };
    if emu == "retroarch" {
        if let Some(nucleo) = buscar_nucleo(&j.consola, &carpetas_nucleos(&exe))? {
            args.splice(0..0, ["-L".to_string(), nucleo.to_string_lossy().into_owned()]);
        }
    }
    let hijo = std::process::Command::new(&exe)
        .args(args)
        .current_dir(exe.parent().unwrap_or(Path::new(".")))
        .spawn()
        .map_err(|e| format!("No se pudo abrir el emulador: {e}"))?;
    // Al cerrarlo, las partidas suben solas al servidor.
    crate::partidas::al_cerrar(app, emu, hijo);
    Ok(())
}

#[cfg(test)]
mod pruebas {
    use super::*;

    #[test]
    fn encuentra_el_programa() {
        let dir = std::env::temp_dir().join(format!("baul-emu-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("pcsx2/bin")).unwrap();
        std::fs::write(dir.join("pcsx2/bin/PCSX2-Qt.exe"), b"").unwrap();
        std::fs::write(dir.join("pcsx2/updater.exe"), b"").unwrap();
        assert_eq!(buscar_ejecutable("pcsx2", &dir).unwrap(), dir.join("pcsx2/bin/PCSX2-Qt.exe"));
        assert!(buscar_ejecutable("dolphin", &dir).is_none());
        std::fs::remove_dir_all(dir).ok();
    }

    #[test]
    fn elige_que_abrir_en_una_carpeta() {
        let dir = std::env::temp_dir().join(format!("baul-juego-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("PS3_GAME/USRDIR")).unwrap();
        std::fs::write(dir.join("PS3_GAME/USRDIR/EBOOT.BIN"), b"").unwrap();
        std::fs::write(dir.join("Juego (Disc 1).cue"), b"").unwrap();
        std::fs::write(dir.join("Juego (Disc 1).bin"), b"").unwrap();
        assert!(archivo_a_abrir("rpcs3", &dir).ends_with("EBOOT.BIN"));
        assert!(archivo_a_abrir("duckstation", &dir).ends_with("Juego (Disc 1).cue"));
        std::fs::remove_dir_all(dir).ok();
    }

    #[test]
    fn elige_el_nucleo_de_retroarch() {
        let dir = std::env::temp_dir().join(format!("estanteria-nucleos-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let carpetas = vec![dir.join("no-existe"), dir.clone()];
        let ext = ext_nucleo();
        // Consola desconocida: sin núcleo, RetroArch se abre como antes.
        assert_eq!(buscar_nucleo("ps2", &carpetas).unwrap(), None);
        // Conocida pero sin núcleos: explica cuál instalar.
        assert!(buscar_nucleo("snes", &carpetas).unwrap_err().contains("snes9x"));
        // Se queda con el preferido de los que hay.
        std::fs::write(dir.join(format!("fceumm_libretro.{ext}")), b"").unwrap();
        assert_eq!(buscar_nucleo("nes", &carpetas).unwrap(), Some(dir.join(format!("fceumm_libretro.{ext}"))));
        std::fs::write(dir.join(format!("mesen_libretro.{ext}")), b"").unwrap();
        assert_eq!(buscar_nucleo("nes", &carpetas).unwrap(), Some(dir.join(format!("mesen_libretro.{ext}"))));
        std::fs::remove_dir_all(dir).ok();
    }

    #[test]
    fn solo_urls_oficiales() {
        assert!(url_oficial("https://github.com/PCSX2/pcsx2/releases/download/v2.4.0/pcsx2.7z"));
        assert!(!url_oficial("http://github.com/x"));
        assert!(!url_oficial("https://ejemplo.com/pcsx2.7z"));
    }

    #[test]
    fn plantilla_de_argumentos() {
        let j = Path::new("/juegos/Mi juego.iso");
        assert_eq!(argumentos_plantilla("{juego}", j), vec!["/juegos/Mi juego.iso"]);
        assert_eq!(argumentos_plantilla("--fullscreen  -e {juego}", j), vec!["--fullscreen", "-e", "/juegos/Mi juego.iso"]);
        assert_eq!(argumentos_plantilla("--rom=\"{juego}\" -x 'dos palabras'", j), vec!["--rom=/juegos/Mi juego.iso", "-x", "dos palabras"]);
        assert_eq!(argumentos_plantilla("-a \"\" {juego}", j), vec!["-a", "", "/juegos/Mi juego.iso"]);
    }
}
