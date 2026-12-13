import '@fontsource-variable/inter';
import '@fontsource-variable/space-grotesk';
import './estilos.css';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { aplicar } from './estado/ajustes.ts';
import { escucharErrores, registrar } from './estado/registro.ts';

aplicar();
escucharErrores();
registrar('info', 'App abierta');

const cliente = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, refetchOnWindowFocus: false },
  },
});

createRoot(document.getElementById('raiz')!).render(
  <StrictMode>
    <QueryClientProvider client={cliente}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
);
