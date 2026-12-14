//! Descargas y subidas de juegos, con progreso, pausa y reanudación.
//!
//! - Descarga: GET /api/roms/{id}/content/{archivo} de RomM. Se escribe en un
//!   archivo .parcial y, si se corta, se pide el resto con Range. Si el juego
//!   tiene varios archivos, RomM manda un ZIP que se descomprime al terminar.
//! - Subida: la subida por trozos de RomM 5.5 (/api/roms/upload/start, PUT de
//!   cada trozo y /complete). Los trozos enviados se apuntan en disco, así que
//!   una subida cortada o pausada sigue donde estaba aunque se cierre la app.
//! - Subida de carpetas (PS3, PC...): RomM no sabe crear un juego-carpeta por
//!   su API, así que se manda al servicio propio (/extra/carpetas) archivo a
//!   archivo y por trozos; al terminar, el servidor deja la carpeta en
//!   roms/<consola>/ y RomM la registra. También se reanuda.

use crate::ajustes::JuegoLocal;
use crate::conexion::{asegurar, DatosConexion, CABECERA_CLAVE};
use crate::estado::{ahora, error_de_respuesta, ATexto, Estado};
use crate::sesion::token_valido;
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU8, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::io::{AsyncReadExt, AsyncSeekExt, AsyncWriteExt};

pub const TAM_TROZO: u64 = 10 * 1024 * 1024;
const SEGUIR: u8 = 0;
const PAUSAR: u8 = 1;
const CANCELAR: u8 = 2;
pub const PAUSADA: &str = "PAUSADA";
pub const CANCELADA: &str = "CANCELADA";

#[derive(Serialize, Clone, Debug)]
pub struct Info {
    pub id: String,
    /// "descarga", "subida" o "emulador"
    pub tipo: String,
    pub titulo: String,
    pub hechos: u64,
    pub total: u64,
    /// "en_curso", "pausada", "hecha", "error" o "cancelada"
    pub estado: String,
    pub mensaje: Option<String>,
    pub rom_id: Option<i64>,
    pub resultado: Option<serde_json::Value>,
}

#[derive(Clone)]
enum Pendiente {
    Descarga(PeticionDescarga),
    Subida(PeticionSubida),
}

#[derive(Default)]
pub struct Registro {
    lista: Mutex<BTreeMap<String, Info>>,
    control: Mutex<HashMap<String, Arc<AtomicU8>>>,
    pendientes: Mutex<HashMap<String, Pendiente>>,
}

impl Registro {
    pub fn empezar(&self, app: &AppHandle, info: Info) -> Result<Arc<AtomicU8>, String> {
        let mut control = self.control.lock().unwrap();
        if let Some(c) = control.get(&info.id) {
            if c.load(Ordering::SeqCst) == SEGUIR && self.lista.lock().unwrap().get(&info.id).map(|i| i.estado == "en_curso").unwrap_or(false) {
                return Err("Ya está en marcha.".into());
            }
        }
        let flag = Arc::new(AtomicU8::new(SEGUIR));
        control.insert(info.id.clone(), flag.clone());
        self.actualizar(app, info);
        Ok(flag)
    }

    pub fn actualizar(&self, app: &AppHandle, info: Info) {
        let _ = app.emit("transferencia", &info);
        self.lista.lock().unwrap().insert(info.id.clone(), info);
    }

    pub fn cambiar(&self, app: &AppHandle, id: &str, f: impl FnOnce(&mut Info)) {
        let info = {
            let mut l = self.lista.lock().unwrap();
            let Some(i) = l.get_mut(id) else { return };
            f(i);
            i.clone()
        };
        let _ = app.emit("transferencia", &info);
    }

    /// Termina una transferencia según el resultado de su tarea.
    pub fn terminar(&self, app: &AppHandle, id: &str, r: &Result<Option<serde_json::Value>, String>) {
        self.cambiar(app, id, |i| match r {
            Ok(v) => {
                i.estado = "hecha".into();
                i.hechos = i.total.max(i.hechos);
                i.resultado = v.clone();
                i.mensaje = None;
            }
            Err(e) if e == PAUSADA => i.estado = "pausada".into(),
            Err(e) if e == CANCELADA => i.estado = "cancelada".into(),
            Err(e) => {
                i.estado = "error".into();
                i.mensaje = Some(e.clone());
            }
        });
    }
}

/// Avisa del progreso a la interfaz como mucho cuatro veces por segundo.
pub struct Avance<'a> {
    app: &'a AppHandle,
    registro: &'a Registro,
    id: String,
    ultimo: Instant,
}

impl<'a> Avance<'a> {
    pub fn new(app: &'a AppHandle, registro: &'a Registro, id: &str) -> Self {
        Avance { app, registro, id: id.to_string(), ultimo: Instant::now() - Duration::from_secs(1) }
    }
    pub fn poner(&mut self, hechos: u64, total: u64, forzar: bool) {
        if forzar || self.ultimo.elapsed() >= Duration::from_millis(250) {
            self.ultimo = Instant::now();
            self.registro.cambiar(self.app, &self.id, |i| {
                i.hechos = hechos;
                if total > 0 {
                    i.total = total;
                }
            });
        }
    }
}

fn comprobar_control(flag: &AtomicU8) -> Result<(), String> {
    match flag.load(Ordering::SeqCst) {
        PAUSAR => Err(PAUSADA.into()),
        CANCELAR => Err(CANCELADA.into()),
        _ => Ok(()),
    }
}

/// Descarga `url` en `parcial`, siguiendo donde se quedó si el servidor acepta Range.
pub async fn descargar_a(
    estado: &Estado,
    avance: &mut Avance<'_>,
    flag: &AtomicU8,
    url: &str,
    cabeceras: &[(&str, String)],
    parcial: &Path,
    estimado: u64,
) -> Result<u64, String> {
    let ya = tokio::fs::metadata(parcial).await.map(|m| m.len()).unwrap_or(0);
    let mut req = estado.http.get(url);
    for (k, v) in cabeceras {
        req = req.header(*k, v);
    }
    if ya > 0 {
        req = req.header("Range", format!("bytes={ya}-"));
    }
    let res = req.send().await.map_err(|e| format!("Se cortó la conexión: {e}"))?;
    if res.status() == 416 && ya > 0 {
        return Ok(ya); // ya estaba entero
    }
    if !res.status().is_success() {
        return Err(error_de_respuesta(res).await);
    }
    let (mut hechos, mut archivo) = if res.status() == 206 {
        (ya, tokio::fs::OpenOptions::new().append(true).open(parcial).await.txt()?)
    } else {
        (0, tokio::fs::File::create(parcial).await.txt()?)
    };
    let total = res.content_length().map(|l| l + hechos).unwrap_or(estimado);
    avance.poner(hechos, total, true);
    let mut flujo = res.bytes_stream();
    while let Some(trozo) = flujo.next().await {
        if let Err(e) = comprobar_control(flag) {
            archivo.flush().await.ok();
            drop(archivo);
            if e == CANCELADA {
                let _ = tokio::fs::remove_file(parcial).await;
            }
            return Err(e);
        }
        let trozo = trozo.map_err(|e| format!("Se cortó la descarga: {e}"))?;
        archivo.write_all(&trozo).await.map_err(|e| format!("No se pudo escribir en disco: {e}"))?;
        hechos += trozo.len() as u64;
        avance.poner(hechos, total, false);
    }
    archivo.flush().await.txt()?;
    avance.poner(hechos, total.max(hechos), true);
    Ok(hechos)
}

/// Nombre de archivo sin carpetas, para no escribir fuera de la carpeta de juegos.
pub fn nombre_seguro(n: &str) -> String {
    let base = n.rsplit(['/', '\\']).next().unwrap_or(n);
    let limpio: String = base
        .chars()
        .map(|c| if matches!(c, '<' | '>' | ':' | '"' | '|' | '?' | '*') || c.is_control() { '_' } else { c })
        .collect();
    let limpio = limpio.trim().trim_matches('.').to_string();
    if limpio.is_empty() {
        "juego".into()
    } else {
        limpio
    }
}

/// Descomprime un ZIP en `destino`, sin dejar que ninguna entrada salga de él.
pub fn extraer_zip(zip: &Path, destino: &Path) -> Result<(), String> {
    let f = std::fs::File::open(zip).txt()?;
    let mut a = zip::ZipArchive::new(f).map_err(|e| format!("El ZIP está dañado: {e}"))?;
    std::fs::create_dir_all(destino).txt()?;
    for i in 0..a.len() {
        let mut e = a.by_index(i).txt()?;
        let Some(rel) = e.enclosed_name() else { continue };
        let ruta = destino.join(rel);
        if e.is_dir() {
            std::fs::create_dir_all(&ruta).txt()?;
            continue;
        }
        if let Some(p) = ruta.parent() {
            std::fs::create_dir_all(p).txt()?;
        }
        let mut out = std::fs::File::create(&ruta).txt()?;
        std::io::copy(&mut e, &mut out).txt()?;
        #[cfg(unix)]
        if let Some(modo) = e.unix_mode() {
            use std::os::unix::fs::PermissionsExt;
            let _ = std::fs::set_permissions(&ruta, std::fs::Permissions::from_mode(modo));
        }
    }
    Ok(())
}

// ---------------------------------------------------------------- Descargas

#[derive(Deserialize, Serialize, Clone, Debug)]
pub struct PeticionDescarga {
    pub rom_id: i64,
    /// fs_name de RomM (si tiene varios archivos, la app pide "<fs_name>.zip")
    pub archivo: String,
    pub nombre: String,
    /// Slug de la consola (carpeta donde se guarda)
    pub consola: String,
    pub varios: bool,
    pub tamano: u64,
}

async fn ejecutar_descarga(app: &AppHandle, estado: &Estado, id: &str, flag: &AtomicU8, p: &PeticionDescarga) -> Result<Option<serde_json::Value>, String> {
    let carpeta = estado.ajustes().carpeta_juegos.ok_or("Elige primero en Perfil la carpeta donde guardar los juegos.")?;
    let dir = carpeta.join(nombre_seguro(&p.consola));
    tokio::fs::create_dir_all(&dir).await.map_err(|e| format!("No se pudo crear {}: {e}", dir.display()))?;
    let archivo = nombre_seguro(&p.archivo);
    let pedir = if p.varios { format!("{archivo}.zip") } else { archivo.clone() };
    let parcial = dir.join(format!("{pedir}.parcial"));
    let c = asegurar(app, estado).await?;
    let token = token_valido(app, estado).await?;
    let url = format!("{}/api/roms/{}/content/{}", c.base, p.rom_id, urlencoding::encode(&pedir));
    let mut avance = Avance::new(app, &estado.transferencias, id);
    let cab = [(CABECERA_CLAVE, c.clave.clone()), ("Authorization", format!("Bearer {token}"))];
    let recibidos = descargar_a(estado, &mut avance, flag, &url, &cab, &parcial, p.tamano).await?;

    let destino = dir.join(&archivo);
    if p.varios {
        estado.transferencias.cambiar(app, id, |i| i.mensaje = Some("Descomprimiendo…".into()));
        let (z, d) = (parcial.clone(), destino.clone());
        tokio::task::spawn_blocking(move || extraer_zip(&z, &d)).await.txt()??;
        let _ = tokio::fs::remove_file(&parcial).await;
    } else {
        let _ = tokio::fs::remove_file(&destino).await;
        tokio::fs::rename(&parcial, &destino).await.txt()?;
    }
    let local = JuegoLocal {
        rom_id: p.rom_id,
        nombre: p.nombre.clone(),
        consola: p.consola.clone(),
        ruta: destino.clone(),
        tamano: if p.varios { p.tamano } else { recibidos },
        descargado_en: ahora(),
    };
    estado.con_ajustes(|a| a.juegos.insert(p.rom_id.to_string(), local))?;
    Ok(Some(serde_json::json!({ "ruta": destino })))
}

fn lanzar_descarga(app: AppHandle, id: String, flag: Arc<AtomicU8>, p: PeticionDescarga) {
    tauri::async_runtime::spawn(async move {
        let estado = app.state::<Estado>();
        let r = ejecutar_descarga(&app, &estado, &id, &flag, &p).await;
        estado.transferencias.terminar(&app, &id, &r);
    });
}

#[tauri::command]
pub async fn descargar_juego(app: AppHandle, estado: State<'_, Estado>, peticion: PeticionDescarga) -> Result<String, String> {
    if estado.ajustes().carpeta_juegos.is_none() {
        return Err("Elige primero en Perfil la carpeta donde guardar los juegos.".into());
    }
    let id = format!("descarga-{}", peticion.rom_id);
    let flag = estado.transferencias.empezar(
        &app,
        Info {
            id: id.clone(),
            tipo: "descarga".into(),
            titulo: peticion.nombre.clone(),
            hechos: 0,
            total: peticion.tamano,
            estado: "en_curso".into(),
            mensaje: None,
            rom_id: Some(peticion.rom_id),
            resultado: None,
        },
    )?;
    estado.transferencias.pendientes.lock().unwrap().insert(id.clone(), Pendiente::Descarga(peticion.clone()));
    lanzar_descarga(app.clone(), id.clone(), flag, peticion);
    Ok(id)
}

// ------------------------------------------------------------------ Subidas

#[derive(Deserialize, Serialize, Clone, Debug)]
pub struct PeticionSubida {
    pub ruta: String,
    pub platform_id: i64,
    pub consola: String,
    /// Carpeta de la consola en la biblioteca (fs_slug de RomM). Hace falta para subir carpetas.
    #[serde(default)]
    pub carpeta_consola: Option<String>,
}

#[derive(Serialize, Deserialize, Debug)]
struct EstadoSubida {
    upload_id: String,
    ruta: String,
    tamano: u64,
    modificado: u64,
    trozos: u64,
    tam_trozo: u64,
    hechos: BTreeSet<u64>,
    platform_id: i64,
}

/// Trozos según la API de RomM: cada trozo menos el último mide ceil(total / trozos).
pub fn plan_trozos(total: u64) -> (u64, u64) {
    if total == 0 {
        return (0, 0);
    }
    let trozos = total.div_ceil(TAM_TROZO);
    (trozos, total.div_ceil(trozos))
}

fn id_subida(ruta: &str, tamano: u64) -> String {
    use std::hash::{Hash, Hasher};
    let mut h = std::collections::hash_map::DefaultHasher::new();
    ruta.hash(&mut h);
    tamano.hash(&mut h);
    format!("subida-{:x}", h.finish())
}

async fn ejecutar_subida(app: &AppHandle, estado: &Estado, id: &str, flag: &AtomicU8, p: &PeticionSubida) -> Result<Option<serde_json::Value>, String> {
    let ruta = PathBuf::from(&p.ruta);
    let meta = tokio::fs::metadata(&ruta).await.map_err(|e| format!("No se puede leer {}: {e}", ruta.display()))?;
    if meta.is_dir() {
        return subir_carpeta(app, estado, id, flag, p, &ruta).await;
    }
    let tamano = meta.len();
    let modificado = meta.modified().ok().and_then(|m| m.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_secs()).unwrap_or(0);
    let nombre = nombre_seguro(&ruta.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default());
    let dir_estado = estado.dir_datos.join("subidas");
    tokio::fs::create_dir_all(&dir_estado).await.txt()?;
    let archivo_estado = dir_estado.join(format!("{id}.json"));
    let c = asegurar(app, estado).await?;
    let mut avance = Avance::new(app, &estado.transferencias, id);

    // ¿Hay una subida a medias del mismo archivo?
    let previo: Option<EstadoSubida> = tokio::fs::read(&archivo_estado)
        .await
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .filter(|s: &EstadoSubida| s.tamano == tamano && s.modificado == modificado && s.platform_id == p.platform_id);

    let (trozos, tam_trozo) = plan_trozos(tamano);
    let mut st = match previo {
        Some(s) => s,
        None => {
            let token = token_valido(app, estado).await?;
            let res = estado
                .http
                .post(format!("{}/api/roms/upload/start", c.base))
                .header(CABECERA_CLAVE, &c.clave)
                .bearer_auth(&token)
                .header("x-upload-platform", p.platform_id.to_string())
                .header("x-upload-filename", urlencoding::encode(&nombre).into_owned())
                .header("x-upload-total-size", tamano.to_string())
                .header("x-upload-total-chunks", trozos.to_string())
                .json(&serde_json::json!({ "filename": nombre }))
                .send()
                .await
                .txt()?;
            if res.status() == 403 {
                return Err("Tu sesión no tiene permiso para subir juegos. Si te lo acaban de dar, cierra sesión (Perfil → Cerrar sesión) y vuelve a entrar; si no, pide a un administrador «Puede subir juegos».".into());
            }
            if !res.status().is_success() {
                let e = error_de_respuesta(res).await;
                if e.contains("already exists") {
                    return Err(format!("Ya hay un archivo llamado {nombre} en esa consola."));
                }
                return Err(e);
            }
            let v: serde_json::Value = res.json().await.txt()?;
            let s = EstadoSubida {
                upload_id: v["upload_id"].as_str().ok_or("RomM no devolvió el id de la subida")?.to_string(),
                ruta: p.ruta.clone(),
                tamano,
                modificado,
                trozos,
                tam_trozo,
                hechos: BTreeSet::new(),
                platform_id: p.platform_id,
            };
            tokio::fs::write(&archivo_estado, serde_json::to_vec(&s).unwrap()).await.txt()?;
            s
        }
    };

    let mut f = tokio::fs::File::open(&ruta).await.txt()?;
    let mut buf = vec![0u8; st.tam_trozo as usize];
    for i in 0..st.trozos {
        if st.hechos.contains(&i) {
            continue;
        }
        comprobar_control(flag)?;
        let inicio = i * st.tam_trozo;
        let largo = st.tam_trozo.min(st.tamano - inicio) as usize;
        f.seek(std::io::SeekFrom::Start(inicio)).await.txt()?;
        f.read_exact(&mut buf[..largo]).await.txt()?;
        let mut intento = 0;
        loop {
            let token = token_valido(app, estado).await?;
            let r = estado
                .http
                .put(format!("{}/api/roms/upload/{}", c.base, st.upload_id))
                .header(CABECERA_CLAVE, &c.clave)
                .bearer_auth(&token)
                .header("x-chunk-index", i.to_string())
                .header("content-type", "application/octet-stream")
                .timeout(Duration::from_secs(300))
                .body(buf[..largo].to_vec())
                .send()
                .await;
            match r {
                Ok(res) if res.status().is_success() => break,
                Ok(res) if res.status() == 404 => {
                    // La sesión de subida caducó en RomM (horas sin tocarla): se empieza de nuevo.
                    let _ = tokio::fs::remove_file(&archivo_estado).await;
                    return Err("La subida a medias caducó en el servidor. Vuelve a empezarla.".into());
                }
                Ok(res) if intento >= 5 => return Err(error_de_respuesta(res).await),
                Err(e) if intento >= 5 => return Err(format!("Se cortó la subida: {e}")),
                _ => {
                    intento += 1;
                    comprobar_control(flag)?;
                    tokio::time::sleep(Duration::from_secs(2u64.pow(intento.min(5)))).await;
                }
            }
        }
        st.hechos.insert(i);
        tokio::fs::write(&archivo_estado, serde_json::to_vec(&st).unwrap()).await.txt()?;
        let hechos = (st.hechos.len() as u64 * st.tam_trozo).min(st.tamano);
        avance.poner(hechos, st.tamano, false);
    }
    avance.poner(st.tamano, st.tamano, true);
    estado.transferencias.cambiar(app, id, |i| i.mensaje = Some("Montando el archivo en el servidor…".into()));

    let token = token_valido(app, estado).await?;
    let res = estado
        .http
        .post(format!("{}/api/roms/upload/{}/complete", c.base, st.upload_id))
        .header(CABECERA_CLAVE, &c.clave)
        .bearer_auth(&token)
        .timeout(Duration::from_secs(1800))
        .send()
        .await
        .txt()?;
    if !res.status().is_success() && res.status() != 409 {
        let e = error_de_respuesta(res).await;
        if e.contains("Missing chunks") {
            let _ = tokio::fs::remove_file(&archivo_estado).await;
        }
        return Err(e);
    }
    let _ = tokio::fs::remove_file(&archivo_estado).await;

    // Pedimos a RomM que mire la carpeta de la consola. Solo funciona si la
    // cuenta puede lanzar tareas (admin); si no, el servidor lo encuentra solo
    // al vigilar la carpeta (ENABLE_RESCAN_ON_FILESYSTEM_CHANGE).
    let escaneo = estado
        .http
        .post(format!("{}/api/tasks/scan", c.base))
        .header(CABECERA_CLAVE, &c.clave)
        .bearer_auth(&token)
        .json(&serde_json::json!({ "type": "quick", "platforms": [p.platform_id] }))
        .send()
        .await
        .map(|r| r.status().is_success())
        .unwrap_or(false);
    Ok(Some(serde_json::json!({ "archivo": nombre, "escaneo": escaneo })))
}

// ------------------------------------------------------ Subida de carpetas

/// Archivos de sistema que no forman parte del juego.
const BASURA: &[&str] = &[".DS_Store", "Thumbs.db", "desktop.ini"];

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct ArchivoCarpeta {
    /// Ruta dentro de la carpeta, separada siempre con "/".
    pub ruta: String,
    pub tamano: u64,
}

/// Todos los archivos de una carpeta, en orden, sin enlaces ni basura del sistema.
pub fn listar_carpeta(dir: &Path) -> Result<Vec<ArchivoCarpeta>, String> {
    let mut v = Vec::new();
    for e in walkdir::WalkDir::new(dir).follow_links(false).sort_by_file_name() {
        let e = e.map_err(|e| format!("No se puede leer la carpeta: {e}"))?;
        if !e.file_type().is_file() {
            continue;
        }
        let nombre = e.file_name().to_string_lossy();
        if BASURA.contains(&nombre.as_ref()) || nombre.starts_with("._") {
            continue;
        }
        let rel = e.path().strip_prefix(dir).map_err(|e| e.to_string())?;
        let ruta = rel.components().map(|c| c.as_os_str().to_string_lossy().into_owned()).collect::<Vec<_>>().join("/");
        let tamano = e.metadata().map_err(|e| format!("No se puede leer {ruta}: {e}"))?.len();
        v.push(ArchivoCarpeta { ruta, tamano });
    }
    if v.is_empty() {
        return Err("La carpeta está vacía.".into());
    }
    Ok(v)
}

/// Consolas probables de un juego-carpeta por lo que tiene dentro.
pub fn pistas_carpeta(archivos: &[ArchivoCarpeta]) -> Vec<String> {
    let tiene = |f: &dyn Fn(&str) -> bool| archivos.iter().any(|a| f(&a.ruta.to_lowercase()));
    let mut v = Vec::new();
    if tiene(&|r| r.starts_with("ps3_game/") || r == "ps3_disc.sfb" || r.ends_with("eboot.bin")) {
        v.push("ps3".to_string());
    }
    if tiene(&|r| r.ends_with(".rpx")) {
        v.push("wiiu".to_string());
    }
    if tiene(&|r| r.ends_with(".exe")) {
        v.push("win".to_string());
    }
    v
}

#[derive(Serialize, Deserialize)]
struct EstadoCarpeta {
    servidor_id: String,
    firma: u64,
    consola: String,
}

fn firma(archivos: &[ArchivoCarpeta]) -> u64 {
    use std::hash::{Hash, Hasher};
    let mut h = std::collections::hash_map::DefaultHasher::new();
    for a in archivos {
        a.ruta.hash(&mut h);
        a.tamano.hash(&mut h);
    }
    h.finish()
}

fn servicio(estado: &Estado, c: &DatosConexion, metodo: reqwest::Method, ruta: &str, token: &str) -> reqwest::RequestBuilder {
    estado.http.request(metodo, format!("{}/extra/carpetas{}", c.base, ruta)).header(CABECERA_CLAVE, &c.clave).bearer_auth(token)
}

async fn subir_carpeta(app: &AppHandle, estado: &Estado, id: &str, flag: &AtomicU8, p: &PeticionSubida, dir: &Path) -> Result<Option<serde_json::Value>, String> {
    let mut sid = None;
    let r = subir_carpeta_dentro(app, estado, id, flag, p, dir, &mut sid).await;
    if matches!(&r, Err(e) if e == CANCELADA) {
        // Se borra lo que ya estaba en el servidor; si falla, el servidor lo limpia en una semana.
        let _ = tokio::fs::remove_file(estado.dir_datos.join("subidas").join(format!("{id}.json"))).await;
        if let (Some(sid), Ok(c), Ok(token)) = (sid, asegurar(app, estado).await, token_valido(app, estado).await) {
            let _ = servicio(estado, &c, reqwest::Method::DELETE, &format!("/{sid}"), &token).send().await;
        }
    }
    r
}

async fn subir_carpeta_dentro(
    app: &AppHandle,
    estado: &Estado,
    id: &str,
    flag: &AtomicU8,
    p: &PeticionSubida,
    dir: &Path,
    sid_fuera: &mut Option<String>,
) -> Result<Option<serde_json::Value>, String> {
    let consola = p.carpeta_consola.clone().filter(|c| !c.is_empty()).ok_or("Falta la carpeta de la consola; actualiza la app.")?;
    let d = dir.to_path_buf();
    let archivos = tokio::task::spawn_blocking(move || listar_carpeta(&d)).await.txt()??;
    let total: u64 = archivos.iter().map(|a| a.tamano).sum();
    let nombre = nombre_seguro(&dir.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default());
    let firma = firma(&archivos);
    let dir_estado = estado.dir_datos.join("subidas");
    tokio::fs::create_dir_all(&dir_estado).await.txt()?;
    let archivo_estado = dir_estado.join(format!("{id}.json"));
    let c = asegurar(app, estado).await?;
    let mut avance = Avance::new(app, &estado.transferencias, id);

    // ¿Subida a medias de esta misma carpeta? Se pregunta al servidor cuánto tiene.
    let previo: Option<EstadoCarpeta> = tokio::fs::read(&archivo_estado)
        .await
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .filter(|s: &EstadoCarpeta| s.firma == firma && s.consola == consola);
    let mut recibidos = vec![0u64; archivos.len()];
    let mut sid = None;
    if let Some(s) = previo {
        let token = token_valido(app, estado).await?;
        let res = servicio(estado, &c, reqwest::Method::GET, &format!("/{}", s.servidor_id), &token).send().await.txt()?;
        if res.status().is_success() {
            let v: serde_json::Value = res.json().await.txt()?;
            if let Some(lista) = v["archivos"].as_array() {
                for (i, a) in lista.iter().enumerate().take(recibidos.len()) {
                    recibidos[i] = a["recibido"].as_u64().unwrap_or(0);
                }
            }
            sid = Some(s.servidor_id);
        } else if res.status() != 404 {
            return Err(error_de_respuesta(res).await);
        }
    }
    let sid = match sid {
        Some(s) => s,
        None => {
            let token = token_valido(app, estado).await?;
            let res = servicio(estado, &c, reqwest::Method::POST, "", &token)
                .json(&serde_json::json!({ "consola": consola, "nombre": nombre, "archivos": archivos }))
                .send()
                .await
                .txt()?;
            if res.status() == 403 {
                return Err("Tu sesión no tiene permiso para subir juegos. Si te lo acaban de dar, cierra sesión (Perfil → Cerrar sesión) y vuelve a entrar; si no, pide a un administrador «Puede subir juegos».".into());
            }
            if res.status() == 404 {
                return Err("El servidor aún no sabe recibir carpetas: hay que actualizarlo.".into());
            }
            if !res.status().is_success() {
                return Err(error_de_respuesta(res).await);
            }
            let v: serde_json::Value = res.json().await.txt()?;
            let s = v["id"].as_str().ok_or("El servidor no devolvió el id de la subida")?.to_string();
            let e = EstadoCarpeta { servidor_id: s.clone(), firma, consola: consola.clone() };
            tokio::fs::write(&archivo_estado, serde_json::to_vec(&e).unwrap()).await.txt()?;
            s
        }
    };
    *sid_fuera = Some(sid.clone());

    let mut hechos: u64 = archivos.iter().zip(&recibidos).map(|(a, r)| (*r).min(a.tamano)).sum();
    avance.poner(hechos, total, true);
    let mut buf = vec![0u8; TAM_TROZO as usize];
    for (i, a) in archivos.iter().enumerate() {
        let mut desde = recibidos[i].min(a.tamano);
        if desde >= a.tamano {
            continue;
        }
        let local: PathBuf = a.ruta.split('/').fold(dir.to_path_buf(), |p, s| p.join(s));
        let mut f = tokio::fs::File::open(&local).await.map_err(|e| format!("No se puede leer {}: {e}", a.ruta))?;
        let mut intento = 0u32;
        while desde < a.tamano {
            comprobar_control(flag)?;
            let largo = TAM_TROZO.min(a.tamano - desde) as usize;
            f.seek(std::io::SeekFrom::Start(desde)).await.txt()?;
            f.read_exact(&mut buf[..largo]).await.map_err(|e| format!("No se puede leer {}: {e}", a.ruta))?;
            let token = token_valido(app, estado).await?;
            let r = servicio(estado, &c, reqwest::Method::PUT, &format!("/{sid}/archivos/{i}?desde={desde}"), &token)
                .header("content-type", "application/octet-stream")
                .timeout(Duration::from_secs(300))
                .body(buf[..largo].to_vec())
                .send()
                .await;
            let antes = desde;
            match r {
                Ok(res) if res.status().is_success() => {
                    let v: serde_json::Value = res.json().await.unwrap_or_default();
                    desde = v["recibido"].as_u64().unwrap_or(desde + largo as u64);
                    intento = 0;
                }
                Ok(res) if res.status() == 404 => {
                    let _ = tokio::fs::remove_file(&archivo_estado).await;
                    return Err("La subida a medias caducó en el servidor. Vuelve a empezarla.".into());
                }
                Ok(res) if res.status() == 403 || res.status() == 400 => return Err(error_de_respuesta(res).await),
                Ok(res) if res.status() == 409 && intento < 5 => {
                    // El servidor tiene otra cantidad (un trozo que llegó pero no se confirmó).
                    let v: serde_json::Value = res.json().await.unwrap_or_default();
                    match v["recibido"].as_u64() {
                        Some(n) => desde = n.min(a.tamano),
                        None => tokio::time::sleep(Duration::from_secs(2)).await,
                    }
                    intento += 1;
                }
                Ok(res) if intento >= 5 => return Err(error_de_respuesta(res).await),
                Err(e) if intento >= 5 => return Err(format!("Se cortó la subida: {e}")),
                _ => {
                    intento += 1;
                    comprobar_control(flag)?;
                    tokio::time::sleep(Duration::from_secs(2u64.pow(intento.min(5)))).await;
                }
            }
            hechos = (hechos + desde).saturating_sub(antes);
            avance.poner(hechos, total, false);
        }
    }
    avance.poner(total, total, true);
    estado.transferencias.cambiar(app, id, |i| i.mensaje = Some("Colocando la carpeta en la biblioteca…".into()));

    let token = token_valido(app, estado).await?;
    let res = servicio(estado, &c, reqwest::Method::POST, &format!("/{sid}/terminar"), &token)
        .timeout(Duration::from_secs(600))
        .send()
        .await
        .txt()?;
    if !res.status().is_success() {
        return Err(error_de_respuesta(res).await);
    }
    let _ = tokio::fs::remove_file(&archivo_estado).await;

    let escaneo = estado
        .http
        .post(format!("{}/api/tasks/scan", c.base))
        .header(CABECERA_CLAVE, &c.clave)
        .bearer_auth(&token)
        .json(&serde_json::json!({ "type": "quick", "platforms": [p.platform_id] }))
        .send()
        .await
        .map(|r| r.status().is_success())
        .unwrap_or(false);
    Ok(Some(serde_json::json!({ "archivo": nombre, "carpeta": true, "escaneo": escaneo })))
}

/// Tamaño de un archivo, o de todo lo que hay dentro si es una carpeta.
pub fn tamano_total(ruta: &Path) -> Result<u64, String> {
    let m = std::fs::metadata(ruta).map_err(|e| format!("No se puede leer {}: {e}", ruta.display()))?;
    if m.is_dir() {
        Ok(listar_carpeta(ruta)?.iter().map(|a| a.tamano).sum())
    } else {
        Ok(m.len())
    }
}

fn lanzar_subida(app: AppHandle, id: String, flag: Arc<AtomicU8>, p: PeticionSubida) {
    tauri::async_runtime::spawn(async move {
        let estado = app.state::<Estado>();
        let r = ejecutar_subida(&app, &estado, &id, &flag, &p).await;
        estado.transferencias.terminar(&app, &id, &r);
    });
}

#[tauri::command]
pub async fn subir_juego(app: AppHandle, estado: State<'_, Estado>, peticion: PeticionSubida) -> Result<String, String> {
    let total = tamano_total(Path::new(&peticion.ruta))?;
    let id = id_subida(&peticion.ruta, total);
    let titulo = Path::new(&peticion.ruta).file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let flag = estado.transferencias.empezar(
        &app,
        Info {
            id: id.clone(),
            tipo: "subida".into(),
            titulo,
            hechos: 0,
            total,
            estado: "en_curso".into(),
            mensaje: None,
            rom_id: None,
            resultado: None,
        },
    )?;
    estado.transferencias.pendientes.lock().unwrap().insert(id.clone(), Pendiente::Subida(peticion.clone()));
    lanzar_subida(app.clone(), id.clone(), flag, peticion);
    Ok(id)
}

// -------------------------------------------------------- Control de la cola

#[tauri::command]
pub fn transferencias(estado: State<'_, Estado>) -> Vec<Info> {
    estado.transferencias.lista.lock().unwrap().values().cloned().collect()
}

#[tauri::command]
pub fn pausar_transferencia(estado: State<'_, Estado>, id: String) {
    if let Some(f) = estado.transferencias.control.lock().unwrap().get(&id) {
        f.store(PAUSAR, Ordering::SeqCst);
    }
}

#[tauri::command]
pub fn cancelar_transferencia(app: AppHandle, estado: State<'_, Estado>, id: String) {
    let en_marcha = estado.transferencias.lista.lock().unwrap().get(&id).map(|i| i.estado == "en_curso").unwrap_or(false);
    if let Some(f) = estado.transferencias.control.lock().unwrap().get(&id) {
        f.store(CANCELAR, Ordering::SeqCst);
    }
    if !en_marcha {
        // Pausada o con error: se limpia aquí lo que dejó a medias.
        if let Some(Pendiente::Subida(p)) = estado.transferencias.pendientes.lock().unwrap().get(&id) {
            let _ = p;
            let _ = std::fs::remove_file(estado.dir_datos.join("subidas").join(format!("{id}.json")));
        }
        estado.transferencias.cambiar(&app, &id, |i| i.estado = "cancelada".into());
    }
}

#[tauri::command]
pub fn reanudar_transferencia(app: AppHandle, estado: State<'_, Estado>, id: String) -> Result<(), String> {
    let p = estado.transferencias.pendientes.lock().unwrap().get(&id).cloned().ok_or("No hay nada que reanudar.")?;
    let parada = estado.transferencias.lista.lock().unwrap().get(&id).map(|i| i.estado == "pausada" || i.estado == "error").unwrap_or(false);
    if !parada {
        return Err("Solo se reanuda una transferencia en pausa o con error.".into());
    }
    let flag = Arc::new(AtomicU8::new(SEGUIR));
    estado.transferencias.control.lock().unwrap().insert(id.clone(), flag.clone());
    estado.transferencias.cambiar(&app, &id, |i| {
        i.estado = "en_curso".into();
        i.mensaje = None;
    });
    match p {
        Pendiente::Descarga(d) => lanzar_descarga(app.clone(), id, flag, d),
        Pendiente::Subida(s) => lanzar_subida(app.clone(), id, flag, s),
    }
    Ok(())
}

#[tauri::command]
pub fn quitar_transferencia(estado: State<'_, Estado>, id: String) {
    let mut l = estado.transferencias.lista.lock().unwrap();
    if l.get(&id).map(|i| i.estado != "en_curso").unwrap_or(false) {
        l.remove(&id);
        estado.transferencias.pendientes.lock().unwrap().remove(&id);
    }
}

#[cfg(test)]
mod pruebas {
    use super::*;

    #[test]
    fn trozos_como_pide_romm() {
        assert_eq!(plan_trozos(0), (0, 0));
        assert_eq!(plan_trozos(5), (1, 5));
        assert_eq!(plan_trozos(TAM_TROZO), (1, TAM_TROZO));
        // 25 MiB: 3 trozos de ceil(25/3) MiB, el último más corto
        let (n, t) = plan_trozos(25 * 1024 * 1024);
        assert_eq!(n, 3);
        assert_eq!(t, (25 * 1024 * 1024u64).div_ceil(3));
        assert!(t * (n - 1) < 25 * 1024 * 1024 && t * n >= 25 * 1024 * 1024);
    }

    #[test]
    fn carpetas_se_listan_con_barras_y_sin_basura() {
        let dir = std::env::temp_dir().join(format!("carpeta-prueba-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("PS3_GAME").join("USRDIR")).unwrap();
        std::fs::write(dir.join("PS3_GAME").join("USRDIR").join("EBOOT.BIN"), b"12345").unwrap();
        std::fs::write(dir.join("PS3_GAME").join("PARAM.SFO"), b"sfo").unwrap();
        std::fs::write(dir.join(".DS_Store"), b"x").unwrap();
        std::fs::write(dir.join("Thumbs.db"), b"x").unwrap();
        let l = listar_carpeta(&dir).unwrap();
        assert_eq!(
            l,
            vec![
                ArchivoCarpeta { ruta: "PS3_GAME/PARAM.SFO".into(), tamano: 3 },
                ArchivoCarpeta { ruta: "PS3_GAME/USRDIR/EBOOT.BIN".into(), tamano: 5 },
            ]
        );
        assert_eq!(pistas_carpeta(&l), vec!["ps3".to_string()]);
        assert_eq!(tamano_total(&dir).unwrap(), 8);
        std::fs::create_dir_all(dir.join("vacia")).unwrap();
        assert!(listar_carpeta(&dir.join("vacia")).is_err());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn nombres_seguros() {
        assert_eq!(nombre_seguro("Okami (Europe).iso"), "Okami (Europe).iso");
        assert_eq!(nombre_seguro("../../etc/passwd"), "passwd");
        assert_eq!(nombre_seguro("C:\\juegos\\a:b?.iso"), "a_b_.iso");
        assert_eq!(nombre_seguro(".."), "juego");
    }

    #[test]
    fn zip_no_escapa_de_su_carpeta() {
        let dir = std::env::temp_dir().join(format!("sidape-zip-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let ruta_zip = dir.join("j.zip");
        {
            let mut w = zip::ZipWriter::new(std::fs::File::create(&ruta_zip).unwrap());
            let op = zip::write::SimpleFileOptions::default();
            w.start_file("PS3_GAME/USRDIR/EBOOT.BIN", op).unwrap();
            std::io::Write::write_all(&mut w, b"hola").unwrap();
            w.start_file("../fuera.txt", op).unwrap();
            std::io::Write::write_all(&mut w, b"no").unwrap();
            w.finish().unwrap();
        }
        let destino = dir.join("juego");
        extraer_zip(&ruta_zip, &destino).unwrap();
        assert_eq!(std::fs::read(destino.join("PS3_GAME/USRDIR/EBOOT.BIN")).unwrap(), b"hola");
        assert!(!dir.join("fuera.txt").exists());
        std::fs::remove_dir_all(dir).ok();
    }
}
