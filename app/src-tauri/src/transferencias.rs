//! Descargas y subidas de juegos, con progreso, pausa y reanudación.
//!
//! - Descarga: GET /api/roms/{id}/content/{archivo} de RomM. Se escribe en un
//!   archivo .parcial y, si se corta, se pide el resto con Range. Si el juego
//!   tiene varios archivos, RomM manda un ZIP que se descomprime al terminar.
//! - Subida: la subida por trozos de RomM 5.5 (/api/roms/upload/start, PUT de
//!   cada trozo y /complete). Los trozos enviados se apuntan en disco, así que
//!   una subida cortada o pausada sigue donde estaba aunque se cierre la app.

use crate::ajustes::JuegoLocal;
use crate::conexion::{asegurar, CABECERA_CLAVE};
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
        return Err("De momento se sube un archivo por juego. Si el juego es una carpeta, comprímela en un ZIP.".into());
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
                return Err("Tu cuenta no puede subir juegos. Pide que te pongan en el grupo Editor de RomM.".into());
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

fn lanzar_subida(app: AppHandle, id: String, flag: Arc<AtomicU8>, p: PeticionSubida) {
    tauri::async_runtime::spawn(async move {
        let estado = app.state::<Estado>();
        let r = ejecutar_subida(&app, &estado, &id, &flag, &p).await;
        estado.transferencias.terminar(&app, &id, &r);
    });
}

#[tauri::command]
pub async fn subir_juego(app: AppHandle, estado: State<'_, Estado>, peticion: PeticionSubida) -> Result<String, String> {
    let meta = std::fs::metadata(&peticion.ruta).map_err(|e| format!("No se puede leer el archivo: {e}"))?;
    let id = id_subida(&peticion.ruta, meta.len());
    let titulo = Path::new(&peticion.ruta).file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let flag = estado.transferencias.empezar(
        &app,
        Info {
            id: id.clone(),
            tipo: "subida".into(),
            titulo,
            hechos: 0,
            total: meta.len(),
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
    fn nombres_seguros() {
        assert_eq!(nombre_seguro("Okami (Europe).iso"), "Okami (Europe).iso");
        assert_eq!(nombre_seguro("../../etc/passwd"), "passwd");
        assert_eq!(nombre_seguro("C:\\juegos\\a:b?.iso"), "a_b_.iso");
        assert_eq!(nombre_seguro(".."), "juego");
    }

    #[test]
    fn zip_no_escapa_de_su_carpeta() {
        let dir = std::env::temp_dir().join(format!("estanteria-zip-{}", std::process::id()));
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
