// Prepara los paquetes de actualización de un objetivo para publicarlos.
// Uso: node scripts/paquetes-actualizacion.mjs <triple de Rust>
//
// Después de `tauri build` con createUpdaterArtifacts, cada paquete actualizable
// (NSIS, MSI, .app.tar.gz, AppImage, .deb) tiene al lado su firma .sig. Se copian
// a app/actualizacion/ con un nombre sin espacios ni tildes y se escribe
// actualizacion-<plataforma>.json con la firma, que es lo que lee el servicio.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const triple = process.argv[2];
if (!triple) throw new Error('Falta el triple de Rust');
const os = triple.includes('windows') ? 'windows' : triple.includes('apple') ? 'darwin' : 'linux';
const arch = triple.startsWith('aarch64') ? 'aarch64' : triple.startsWith('i686') ? 'i686' : 'x86_64';
const bundle = join('src-tauri', 'target', triple, 'release', 'bundle');
const salida = 'actualizacion';
mkdirSync(salida, { recursive: true });

// carpeta de tauri -> tipo de paquete del actualizador y extensión
const TIPOS = [
  ['nsis', 'nsis', /\.exe$/],
  ['msi', 'msi', /\.msi$/],
  ['macos', 'app', /\.app\.tar\.gz$/],
  ['appimage', 'appimage', /\.AppImage$/],
  ['deb', 'deb', /\.deb$/],
];

let n = 0;
for (const [carpeta, tipo, re] of TIPOS) {
  const dir = join(bundle, carpeta);
  if (!existsSync(dir)) continue;
  for (const f of readdirSync(dir)) {
    if (!re.test(f) || !existsSync(join(dir, `${f}.sig`))) continue;
    const plataforma = `${os}-${arch}-${tipo}`;
    const archivo = `app-${plataforma}${f.match(re)[0]}`;
    copyFileSync(join(dir, f), join(salida, archivo));
    const firma = readFileSync(join(dir, `${f}.sig`), 'utf8').trim();
    writeFileSync(join(salida, `actualizacion-${plataforma}.json`), JSON.stringify({ plataforma, archivo, firma }));
    console.log(`${plataforma}: ${f} -> ${archivo}`);
    n++;
  }
}
if (!n) throw new Error(`No hay paquetes firmados en ${bundle}`);
