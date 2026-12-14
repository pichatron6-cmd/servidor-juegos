//! Partidas guardadas en el servidor, para seguir jugando en otro equipo.
//!
//! Cada emulador guarda sus partidas en una carpeta conocida (tarjetas de
//! memoria de PCSX2 y DuckStation, savedata de RPCS3, etc.). Antes de jugar se
//! mira si en el servidor hay una versión más nueva y se trae; al cerrar el
//! emulador, si algo cambió, se empaqueta en un ZIP y se sube como versión
//! nueva (/extra/partidas del servicio propio).
//!
//! Para no perder nada: antes de reemplazar las partidas de este equipo se
//! copian a la carpeta de datos de la app, y si los dos lados cambiaron (se
//! jugó en dos equipos sin sincronizar) no se pisa ninguno: la app pregunta.

use crate::ajustes::PartidasLocal;
use crate::conexion::{asegurar, CABECERA_CLAVE};
use crate::estado::{ahora, error_de_respuesta, ATexto, Estado};
use crate::sesion::token_valido;
use serde::Serialize;
use std::hash::{Hash, Hasher};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};

const COPIAS_GUARDADAS: usize = 5;

/// Carpetas base de cada sistema (las de `tauri::path`).
#[derive(Clone, Debug, Default)]
pub struct Bases {
    pub config: Option<PathBuf>,
    pub datos: Option<PathBuf>,
    pub datos_locales: Option<PathBuf>,
    pub documentos: Option<PathBuf>,
}

impl Bases {
    pub fn de(app: &AppHandle) -> Bases {
        let p = app.path();
        Bases { config: p.config_dir().ok(), datos: p.data_dir().ok(), datos_locales: p.local_data_dir().ok(), documentos: p.document_dir().ok() }
    }
}

/// Qué se sincroniza de un emulador: su carpeta de usuario y, dentro, las subcarpetas de partidas.
#[derive(Debug, PartialEq)]
pub struct Definicion {
    /// Carpetas de usuario posibles, en orden de preferencia.
    pub bases: Vec<PathBuf>,
    /// Subcarpetas con partidas dentro de la carpeta de usuario.
    pub partes: &'static [&'static str],
}

fn unir(b: &Option<PathBuf>, s: &str) -> Option<PathBuf> {
    b.as_ref().map(|b| b.join(s))
}

/// Dónde guarda las partidas cada emulador, según el sistema y si está en modo portátil.
pub fn definicion(emulador: &str, dir_programa: &Path, b: &Bases) -> Option<Definicion> {
    let d = dir_programa;
    let win = cfg!(windows);
    let mac = cfg!(target_os = "macos");
    let porta = |marcas: &[&str]| marcas.iter().any(|m| d.join(m).exists());
    let (bases, partes): (Vec<Option<PathBuf>>, &'static [&'static str]) = match emulador {
        "pcsx2" => (
            if porta(&["portable.ini", "portable.txt"]) {
                vec![Some(d.to_path_buf())]
            } else if win {
                vec![unir(&b.documentos, "PCSX2")]
            } else {
                vec![unir(&b.config, "PCSX2")]
            },
            &["memcards"],
        ),
        "duckstation" => (
            if porta(&["portable.txt"]) {
                vec![Some(d.to_path_buf())]
            } else if win {
                vec![unir(&b.datos_locales, "DuckStation"), unir(&b.documentos, "DuckStation")]
            } else if mac {
                vec![unir(&b.config, "DuckStation")]
            } else {
                vec![unir(&b.datos, "duckstation")]
            },
            &["memcards"],
        ),
        "rpcs3" => (if win { vec![Some(d.to_path_buf())] } else { vec![unir(&b.config, "rpcs3")] }, &["dev_hdd0/home/00000001/savedata"]),
        "ppsspp" => (
            if win {
                vec![Some(d.join("memstick")), unir(&b.documentos, "PPSSPP")]
            } else {
                vec![unir(&b.config, "ppsspp")]
            },
            &["PSP/SAVEDATA"],
        ),
        "dolphin" => (
            if porta(&["portable.txt"]) {
                vec![Some(d.join("User"))]
            } else if win {
                vec![unir(&b.documentos, "Dolphin Emulator"), unir(&b.config, "Dolphin Emulator")]
            } else if mac {
                vec![unir(&b.config, "Dolphin")]
            } else {
                vec![unir(&b.datos, "dolphin-emu")]
            },
            &["GC", "Wii/title"],
        ),
        "cemu" => (
            if porta(&["portable"]) {
                vec![Some(d.join("portable"))]
            } else if win || mac {
                vec![unir(&b.config, "Cemu")]
            } else {
                vec![unir(&b.datos, "Cemu")]
            },
            &["mlc01/usr/save"],
        ),
        "azahar" => (
            if porta(&["user"]) {
                vec![Some(d.join("user"))]
            } else if win || mac {
                vec![unir(&b.config, "Azahar")]
            } else {
                vec![unir(&b.datos, "azahar-emu")]
            },
            &["sdmc/Nintendo 3DS"],
        ),
        "shadps4" => (
            if porta(&["user"]) {
                vec![Some(d.join("user"))]
            } else if win || mac {
                vec![unir(&b.config, "shadPS4")]
            } else {
                vec![unir(&b.datos, "shadPS4")]
            },
            &["savedata"],
        ),
        "xenia" => (
            if porta(&["portable.txt"]) || !win {
                vec![Some(d.to_path_buf())]
            } else {
                vec![unir(&b.documentos, "Xenia")]
            },
            &["content"],
        ),
        "retroarch" => (
            if win {
                vec![Some(d.to_path_buf())]
            } else if mac {
                vec![unir(&b.config, "RetroArch")]
            } else {
                vec![unir(&b.config, "retroarch")]
            },
            &["saves"],
        ),
        // xemu guarda todo dentro de una imagen de disco duro de varios GB: no se sincroniza.
        _ => return None,
    };
    Some(Definicion { bases: bases.into_iter().flatten().collect(), partes })
}

/// Carpeta de usuario que se usa: la que eligió la persona, la primera que existe o la primera posible.
pub fn elegir_base(def: &Definicion, propia: Option<&Path>) -> Option<PathBuf> {
    if let Some(p) = propia {
        return Some(p.to_path_buf());
    }
    def.bases.iter().find(|b| def.partes.iter().any(|p| b.join(p).exists())).or_else(|| def.bases.iter().find(|b| b.exists())).or(def.bases.first()).cloned()
}

/// Archivos de las partidas: (ruta en el ZIP con "/", ruta en disco, tamaño, modificado).
fn archivos(base: &Path, partes: &[&str]) -> Vec<(String, PathBuf, u64, u64)> {
    let mut v = Vec::new();
    for parte in partes {
        let raiz = base.join(parte);
        for e in walkdir::WalkDir::new(&raiz).follow_links(false).sort_by_file_name().into_iter().flatten() {
            if !e.file_type().is_file() {
                continue;
            }
            let Ok(rel) = e.path().strip_prefix(&raiz) else { continue };
            let rel = rel.components().map(|c| c.as_os_str().to_string_lossy().into_owned()).collect::<Vec<_>>().join("/");
            let m = e.metadata().ok();
            let tam = m.as_ref().map(|m| m.len()).unwrap_or(0);
            let modif = m.and_then(|m| m.modified().ok()).and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_secs()).unwrap_or(0);
            v.push((format!("{parte}/{rel}"), e.path().to_path_buf(), tam, modif));
        }
    }
    v
}

/// Huella de las partidas: cambia si se añade, borra o modifica algún archivo. 0 si no hay ninguno.
pub fn huella(base: &Path, partes: &[&str]) -> u64 {
    let a = archivos(base, partes);
    if a.is_empty() {
        return 0;
    }
    let mut h = std::collections::hash_map::DefaultHasher::new();
    for (r, _, t, m) in a {
        r.hash(&mut h);
        t.hash(&mut h);
        m.hash(&mut h);
    }
    h.finish()
}

pub fn empaquetar(base: &Path, partes: &[&str], destino: &Path) -> Result<u64, String> {
    let f = std::fs::File::create(destino).txt()?;
    let mut z = zip::ZipWriter::new(std::io::BufWriter::new(f));
    let op = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated).large_file(true);
    let lista = archivos(base, partes);
    for (nombre, ruta, _, _) in &lista {
        z.start_file(nombre.as_str(), op).txt()?;
        let mut origen = std::fs::File::open(ruta).map_err(|e| format!("No se puede leer {}: {e}", ruta.display()))?;
        std::io::copy(&mut origen, &mut z).txt()?;
    }
    z.finish().txt()?.flush().txt()?;
    Ok(lista.len() as u64)
}

/// Copia una carpeta entera (para las copias de seguridad, que pueden ir a otro disco).
fn copiar(origen: &Path, destino: &Path) -> Result<(), String> {
    for e in walkdir::WalkDir::new(origen).follow_links(false) {
        let e = e.txt()?;
        let rel = e.path().strip_prefix(origen).txt()?;
        let d = destino.join(rel);
        if e.file_type().is_dir() {
            std::fs::create_dir_all(&d).txt()?;
        } else if e.file_type().is_file() {
            std::fs::copy(e.path(), &d).txt()?;
        }
    }
    Ok(())
}

/// Pone las partidas del ZIP en su sitio. Antes copia las que había a `copias`.
pub fn aplicar(zip: &Path, base: &Path, partes: &[&str], copias: &Path) -> Result<(), String> {
    let mut a = zip::ZipArchive::new(std::fs::File::open(zip).txt()?).txt()?;
    // Comprobar todo antes de tocar nada.
    for i in 0..a.len() {
        let e = a.by_index(i).txt()?;
        let ruta = e.enclosed_name().ok_or("El archivo de partidas tiene rutas no válidas")?;
        let s = ruta.to_string_lossy().replace('\\', "/");
        if !partes.iter().any(|p| s.starts_with(&format!("{p}/"))) {
            return Err("El archivo de partidas no es de este emulador".into());
        }
    }
    let hay_algo = partes.iter().any(|p| base.join(p).exists());
    if hay_algo {
        let destino = copias.join(ahora().to_string());
        for p in partes {
            if base.join(p).exists() {
                copiar(&base.join(p), &destino.join(p))?;
            }
        }
        podar_copias(copias);
    }
    for p in partes {
        let _ = std::fs::remove_dir_all(base.join(p));
        std::fs::create_dir_all(base.join(p)).txt()?;
    }
    for i in 0..a.len() {
        let mut e = a.by_index(i).txt()?;
        let Some(rel) = e.enclosed_name() else { continue };
        let destino = base.join(rel);
        if e.is_dir() {
            std::fs::create_dir_all(&destino).txt()?;
            continue;
        }
        if let Some(padre) = destino.parent() {
            std::fs::create_dir_all(padre).txt()?;
        }
        let mut f = std::fs::File::create(&destino).txt()?;
        let mut buf = Vec::new();
        e.read_to_end(&mut buf).txt()?;
        f.write_all(&buf).txt()?;
    }
    Ok(())
}

fn podar_copias(copias: &Path) {
    let Ok(lista) = std::fs::read_dir(copias) else { return };
    let mut v: Vec<PathBuf> = lista.flatten().map(|e| e.path()).collect();
    v.sort();
    while v.len() > COPIAS_GUARDADAS {
        let _ = std::fs::remove_dir_all(v.remove(0));
    }
}

// ------------------------------------------------------------------ Servidor

#[derive(Serialize, Clone, Debug, serde::Deserialize)]
pub struct VersionServidor {
    pub version: i64,
    pub tamano: u64,
    pub equipo: Option<String>,
    pub creada_en: String,
}

async fn peticion(app: &AppHandle, estado: &Estado, metodo: reqwest::Method, ruta: &str) -> Result<reqwest::RequestBuilder, String> {
    let c = asegurar(app, estado).await?;
    let token = token_valido(app, estado).await?;
    Ok(estado.http.request(metodo, format!("{}/extra/partidas{ruta}", c.base)).header(CABECERA_CLAVE, &c.clave).bearer_auth(token))
}

async fn en_servidor(app: &AppHandle, estado: &Estado) -> Result<std::collections::HashMap<String, VersionServidor>, String> {
    let res = peticion(app, estado, reqwest::Method::GET, "").await?.send().await.txt()?;
    if res.status() == 404 {
        return Err("El servidor aún no guarda partidas: hay que actualizarlo.".into());
    }
    if !res.status().is_success() {
        return Err(error_de_respuesta(res).await);
    }
    let v: serde_json::Value = res.json().await.txt()?;
    let mut m = std::collections::HashMap::new();
    for p in v["partidas"].as_array().cloned().unwrap_or_default() {
        if let (Some(e), Ok(vs)) = (p["emulador"].as_str(), serde_json::from_value::<VersionServidor>(p.clone())) {
            m.insert(e.to_string(), vs);
        }
    }
    Ok(m)
}

struct Contexto {
    base: PathBuf,
    partes: &'static [&'static str],
    local: PartidasLocal,
}

fn contexto(app: &AppHandle, estado: &Estado, emulador: &str) -> Result<Option<Contexto>, String> {
    let a = estado.ajustes();
    let e = a.emuladores.get(emulador).ok_or("Ese emulador no está instalado.")?;
    let dir = e.ejecutable.as_ref().and_then(|x| x.parent().map(Path::to_path_buf)).unwrap_or_else(|| e.carpeta.clone());
    // En macOS el programa está dentro de X.app/Contents/MacOS: el modo portátil va junto al .app.
    let dir = dir.ancestors().find(|p| p.extension().map(|x| x == "app").unwrap_or(false)).and_then(|p| p.parent()).map(Path::to_path_buf).unwrap_or(dir);
    let Some(def) = definicion(emulador, &dir, &Bases::de(app)) else { return Ok(None) };
    let local = a.partidas.get(emulador).cloned().unwrap_or_default();
    let Some(base) = elegir_base(&def, local.carpeta.as_deref()) else { return Ok(None) };
    Ok(Some(Contexto { base, partes: def.partes, local }))
}

fn guardar_local(estado: &Estado, emulador: &str, f: impl FnOnce(&mut PartidasLocal)) -> Result<(), String> {
    estado.con_ajustes(|a| f(a.partidas.entry(emulador.to_string()).or_default()))
}

async fn bajar(app: &AppHandle, estado: &Estado, emulador: &str, cx: &Contexto) -> Result<VersionServidor, String> {
    let res = peticion(app, estado, reqwest::Method::GET, &format!("/{emulador}/ultima")).await?.timeout(Duration::from_secs(1800)).send().await.txt()?;
    if !res.status().is_success() {
        return Err(error_de_respuesta(res).await);
    }
    let version: i64 = res.headers().get("x-partida-version").and_then(|v| v.to_str().ok()).and_then(|v| v.parse().ok()).ok_or("Falta la versión")?;
    let tmp = estado.dir_datos.join("partidas").join(format!("{emulador}-bajada.zip"));
    tokio::fs::create_dir_all(tmp.parent().unwrap()).await.txt()?;
    let bytes = res.bytes().await.txt()?;
    tokio::fs::write(&tmp, &bytes).await.txt()?;
    let (z, base, partes, copias) = (tmp.clone(), cx.base.clone(), cx.partes, estado.dir_datos.join("copias-partidas").join(emulador));
    tokio::task::spawn_blocking(move || aplicar(&z, &base, partes, &copias)).await.txt()??;
    let _ = tokio::fs::remove_file(&tmp).await;
    let (base, partes) = (cx.base.clone(), cx.partes);
    let h = tokio::task::spawn_blocking(move || huella(&base, partes)).await.txt()?;
    guardar_local(estado, emulador, |l| {
        l.version = version;
        l.huella = h;
        l.conflicto = false;
        l.sincronizadas_en = ahora();
    })?;
    Ok(VersionServidor { version, tamano: bytes.len() as u64, equipo: None, creada_en: String::new() })
}

/// Sube las partidas. Con `forzar`, se sube aunque en el servidor haya otras más nuevas.
async fn subir(app: &AppHandle, estado: &Estado, emulador: &str, cx: &Contexto, forzar: bool) -> Result<serde_json::Value, String> {
    let (base, partes) = (cx.base.clone(), cx.partes);
    let h = tokio::task::spawn_blocking(move || huella(&base, partes)).await.txt()?;
    if h == 0 {
        return Ok(serde_json::json!({ "estado": "sin_partidas" }));
    }
    if h == cx.local.huella && !forzar {
        return Ok(serde_json::json!({ "estado": "sin_cambios" }));
    }
    let mut base_version = cx.local.version;
    if forzar {
        base_version = en_servidor(app, estado).await?.get(emulador).map(|v| v.version).unwrap_or(0);
    }
    let tmp = estado.dir_datos.join("partidas").join(format!("{emulador}-subida.zip"));
    tokio::fs::create_dir_all(tmp.parent().unwrap()).await.txt()?;
    let (b, z) = (cx.base.clone(), tmp.clone());
    tokio::task::spawn_blocking(move || empaquetar(&b, partes, &z)).await.txt()??;
    let equipo = estado.ajustes().servidor.map(|s| s.nombre_equipo).unwrap_or_default();
    let f = tokio::fs::File::open(&tmp).await.txt()?;
    let largo = f.metadata().await.txt()?.len();
    let res = peticion(app, estado, reqwest::Method::PUT, &format!("/{emulador}?base={base_version}"))
        .await?
        .header("x-equipo", urlencoding::encode(&equipo).into_owned())
        .header("content-type", "application/zip")
        .header("content-length", largo)
        .timeout(Duration::from_secs(1800))
        .body(reqwest::Body::from(f))
        .send()
        .await
        .txt();
    let _ = tokio::fs::remove_file(&tmp).await;
    let res = res?;
    if res.status() == 409 {
        guardar_local(estado, emulador, |l| l.conflicto = true)?;
        return Ok(serde_json::json!({ "estado": "conflicto" }));
    }
    if !res.status().is_success() {
        return Err(error_de_respuesta(res).await);
    }
    let v: serde_json::Value = res.json().await.txt()?;
    let version = v["version"].as_i64().unwrap_or(base_version + 1);
    guardar_local(estado, emulador, |l| {
        l.version = version;
        l.huella = h;
        l.conflicto = false;
        l.sincronizadas_en = ahora();
    })?;
    Ok(serde_json::json!({ "estado": "subidas", "version": version }))
}

// ------------------------------------------------------------------ Órdenes

#[derive(Serialize)]
pub struct EstadoPartidas {
    pub emulador: String,
    /// false si este emulador no se puede sincronizar (xemu)
    pub soportado: bool,
    pub carpeta: Option<PathBuf>,
    pub carpeta_propia: bool,
    pub hay_partidas: bool,
    pub cambiadas: bool,
    pub version_local: i64,
    pub sincronizadas_en: u64,
    pub conflicto: bool,
    pub servidor: Option<VersionServidor>,
}

#[tauri::command]
pub async fn partidas_estado(app: AppHandle, estado: State<'_, Estado>) -> Result<Vec<EstadoPartidas>, String> {
    let servidor = en_servidor(&app, &estado).await?;
    let mut v = Vec::new();
    for emulador in estado.ajustes().emuladores.keys() {
        let cx = contexto(&app, &estado, emulador)?;
        let mut e = EstadoPartidas {
            emulador: emulador.clone(),
            soportado: cx.is_some(),
            carpeta: None,
            carpeta_propia: false,
            hay_partidas: false,
            cambiadas: false,
            version_local: 0,
            sincronizadas_en: 0,
            conflicto: false,
            servidor: servidor.get(emulador).cloned(),
        };
        if let Some(cx) = cx {
            let (base, partes) = (cx.base.clone(), cx.partes);
            let h = tokio::task::spawn_blocking(move || huella(&base, partes)).await.txt()?;
            e.carpeta = Some(cx.base);
            e.carpeta_propia = cx.local.carpeta.is_some();
            e.hay_partidas = h != 0;
            e.cambiadas = h != 0 && h != cx.local.huella;
            e.version_local = cx.local.version;
            e.sincronizadas_en = cx.local.sincronizadas_en;
            e.conflicto = cx.local.conflicto || (e.cambiadas && e.servidor.as_ref().map(|s| s.version > cx.local.version).unwrap_or(false));
        }
        v.push(e);
    }
    Ok(v)
}

/// Antes de jugar: trae las partidas del servidor si son más nuevas y aquí no se ha tocado nada.
/// Devuelve {estado: "al_dia" | "bajadas" | "conflicto" | "sin_soporte" | "sin_conexion", mensaje?}.
#[tauri::command]
pub async fn partidas_antes_de_jugar(app: AppHandle, estado: State<'_, Estado>, emulador: String) -> Result<serde_json::Value, String> {
    let Some(cx) = contexto(&app, &estado, &emulador)? else { return Ok(serde_json::json!({ "estado": "sin_soporte" })) };
    let servidor = match en_servidor(&app, &estado).await {
        Ok(s) => s,
        Err(e) => return Ok(serde_json::json!({ "estado": "sin_conexion", "mensaje": e })),
    };
    let Some(s) = servidor.get(&emulador) else { return Ok(serde_json::json!({ "estado": "al_dia" })) };
    if s.version <= cx.local.version && !cx.local.conflicto {
        return Ok(serde_json::json!({ "estado": "al_dia" }));
    }
    let (base, partes) = (cx.base.clone(), cx.partes);
    let h = tokio::task::spawn_blocking(move || huella(&base, partes)).await.txt()?;
    if cx.local.conflicto || (h != 0 && h != cx.local.huella) {
        guardar_local(&estado, &emulador, |l| l.conflicto = true)?;
        return Ok(serde_json::json!({ "estado": "conflicto", "servidor": s }));
    }
    bajar(&app, &estado, &emulador, &cx).await?;
    Ok(serde_json::json!({ "estado": "bajadas", "servidor": s }))
}

#[tauri::command]
pub async fn partidas_subir(app: AppHandle, estado: State<'_, Estado>, emulador: String, forzar: bool) -> Result<serde_json::Value, String> {
    let cx = contexto(&app, &estado, &emulador)?.ok_or("Las partidas de este emulador no se pueden sincronizar.")?;
    subir(&app, &estado, &emulador, &cx, forzar).await
}

/// Trae las partidas del servidor aunque aquí haya cambios (se guarda copia de las de aquí).
#[tauri::command]
pub async fn partidas_bajar(app: AppHandle, estado: State<'_, Estado>, emulador: String) -> Result<(), String> {
    let cx = contexto(&app, &estado, &emulador)?.ok_or("Las partidas de este emulador no se pueden sincronizar.")?;
    bajar(&app, &estado, &emulador, &cx).await.map(|_| ())
}

#[tauri::command]
pub fn partidas_fijar_carpeta(estado: State<'_, Estado>, emulador: String, carpeta: Option<String>) -> Result<(), String> {
    guardar_local(&estado, &emulador, |l| {
        l.carpeta = carpeta.filter(|c| !c.is_empty()).map(PathBuf::from);
        // Otra carpeta: lo que hay en ella aún no se ha comparado con el servidor.
        l.huella = 0;
    })
}

#[tauri::command]
pub fn partidas_abrir_copias(app: AppHandle, estado: State<'_, Estado>, emulador: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let dir = estado.dir_datos.join("copias-partidas").join(&emulador);
    std::fs::create_dir_all(&dir).txt()?;
    app.opener().open_path(dir.to_string_lossy(), None::<&str>).txt()
}

/// Espera a que se cierre el emulador y sube las partidas si cambiaron.
/// Avisa a la interfaz con el evento "partidas".
pub fn al_cerrar(app: AppHandle, emulador: String, mut hijo: std::process::Child) {
    std::thread::spawn(move || {
        let _ = hijo.wait();
        tauri::async_runtime::spawn(async move {
            let estado = app.state::<Estado>();
            let r = match contexto(&app, &estado, &emulador) {
                Ok(Some(cx)) => subir(&app, &estado, &emulador, &cx, false).await,
                Ok(None) => return,
                Err(e) => Err(e),
            };
            let aviso = match r {
                Ok(v) => serde_json::json!({ "emulador": emulador, "estado": v["estado"] }),
                Err(e) => serde_json::json!({ "emulador": emulador, "estado": "error", "mensaje": e }),
            };
            let _ = app.emit("partidas", aviso);
        });
    });
}

#[cfg(test)]
mod pruebas {
    use super::*;

    fn tmp(n: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("sidape-partidas-{n}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn modo_portatil_y_carpeta_de_sistema() {
        let d = tmp("def");
        let b = Bases { config: Some(PathBuf::from("/cfg")), datos: Some(PathBuf::from("/datos")), datos_locales: None, documentos: Some(PathBuf::from("/docs")) };
        assert!(definicion("xemu", &d, &b).is_none());
        let normal = definicion("pcsx2", &d, &b).unwrap();
        assert_ne!(normal.bases[0], d);
        std::fs::write(d.join("portable.ini"), b"").unwrap();
        assert_eq!(definicion("pcsx2", &d, &b).unwrap().bases, vec![d.clone()]);
        let dolphin = definicion("dolphin", &d, &b).unwrap();
        assert_eq!(dolphin.partes, &["GC", "Wii/title"]);
        // Elegida a mano, manda.
        assert_eq!(elegir_base(&normal, Some(Path::new("/mia"))).unwrap(), PathBuf::from("/mia"));
        std::fs::remove_dir_all(d).ok();
    }

    #[test]
    fn empaquetar_y_aplicar_con_copia() {
        let origen = tmp("origen");
        std::fs::create_dir_all(origen.join("memcards")).unwrap();
        std::fs::write(origen.join("memcards/Mcd001.ps2"), b"partida nueva").unwrap();
        std::fs::write(origen.join("otra-cosa.ini"), b"no se sube").unwrap();
        let h1 = huella(&origen, &["memcards"]);
        assert_ne!(h1, 0);
        let zip = std::env::temp_dir().join(format!("sidape-partidas-{}.zip", std::process::id()));
        assert_eq!(empaquetar(&origen, &["memcards"], &zip).unwrap(), 1);

        let destino = tmp("destino");
        std::fs::create_dir_all(destino.join("memcards")).unwrap();
        std::fs::write(destino.join("memcards/Mcd001.ps2"), b"partida vieja").unwrap();
        std::fs::write(destino.join("memcards/Mcd002.ps2"), b"sobra").unwrap();
        let copias = tmp("copias");
        aplicar(&zip, &destino, &["memcards"], &copias).unwrap();
        assert_eq!(std::fs::read(destino.join("memcards/Mcd001.ps2")).unwrap(), b"partida nueva");
        assert!(!destino.join("memcards/Mcd002.ps2").exists());
        // La de antes queda en copias.
        let copia = std::fs::read_dir(&copias).unwrap().next().unwrap().unwrap().path();
        assert_eq!(std::fs::read(copia.join("memcards/Mcd001.ps2")).unwrap(), b"partida vieja");
        // Un ZIP de otro emulador no se aplica.
        assert!(aplicar(&zip, &destino, &["savedata"], &copias).is_err());
        assert_eq!(huella(&tmp("vacia"), &["memcards"]), 0);
        for d in [origen, destino, copias] {
            std::fs::remove_dir_all(d).ok();
        }
        std::fs::remove_file(zip).ok();
    }
}

/// Baja una partida subida a mano para un juego (de la ficha) al archivo que
/// elige la persona. Se escribe por trozos para no cargarla entera en memoria.
#[tauri::command]
pub async fn partida_juego_bajar(app: AppHandle, estado: State<'_, Estado>, id: i64, destino: String) -> Result<(), String> {
    let c = asegurar(&app, &estado).await?;
    let token = token_valido(&app, &estado).await?;
    let mut res = estado
        .http
        .get(format!("{}/extra/partidas-juego/archivo/{id}", c.base))
        .header(CABECERA_CLAVE, &c.clave)
        .bearer_auth(token)
        .timeout(Duration::from_secs(3600))
        .send()
        .await
        .txt()?;
    if !res.status().is_success() {
        return Err(error_de_respuesta(res).await);
    }
    let destino = PathBuf::from(destino);
    let tmp = destino.with_extension("sidape-descargando");
    let mut f = std::fs::File::create(&tmp).txt()?;
    let r: Result<(), String> = async {
        while let Some(trozo) = res.chunk().await.txt()? {
            f.write_all(&trozo).txt()?;
        }
        f.flush().txt()
    }
    .await;
    drop(f);
    if let Err(e) = r {
        let _ = std::fs::remove_file(&tmp);
        return Err(e);
    }
    std::fs::rename(&tmp, &destino).txt()
}
