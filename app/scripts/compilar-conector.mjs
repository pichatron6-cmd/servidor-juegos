// Compila el conector (Go) y lo deja donde Tauri lo busca:
// src-tauri/binaries/biblioteca-conector-<triple>[.exe]
// Uso: node scripts/compilar-conector.mjs [triple de Rust]   (por defecto, el de este equipo)
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const triple =
  process.argv[2] ??
  execFileSync('rustc', ['-vV'], { encoding: 'utf8' })
    .split('\n')
    .find((l) => l.startsWith('host:'))
    .slice(5)
    .trim();

const GOOS = triple.includes('windows') ? 'windows' : triple.includes('apple') ? 'darwin' : 'linux';
const GOARCH = triple.startsWith('aarch64') ? 'arm64' : 'amd64';
const ext = GOOS === 'windows' ? '.exe' : '';
const salida = join(raiz, 'src-tauri', 'binaries', `biblioteca-conector-${triple}${ext}`);
mkdirSync(dirname(salida), { recursive: true });

console.log(`Compilando el conector para ${GOOS}/${GOARCH} → ${salida}`);
execFileSync('go', ['build', '-trimpath', '-ldflags=-s -w', '-o', salida, '.'], {
  cwd: join(raiz, 'conector'),
  stdio: 'inherit',
  env: { ...process.env, GOOS, GOARCH, CGO_ENABLED: '0' },
});
