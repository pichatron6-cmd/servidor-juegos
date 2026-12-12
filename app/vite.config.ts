/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// En el navegador (sin Tauri), /srv se reenvía a un servidor de pruebas:
// VITE_SERVIDOR=http://servidor npm run dev   o   npm run romm-falso
const servidor = process.env.VITE_SERVIDOR ?? 'http://127.0.0.1:8787';

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    proxy: { '/srv': { target: servidor, changeOrigin: true, rewrite: (p) => p.replace(/^\/srv/, '') } },
  },
  build: { target: 'es2022', chunkSizeWarningLimit: 1000 },
  test: { environment: 'node' },
});
