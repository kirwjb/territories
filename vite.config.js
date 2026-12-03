import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const apiProxy = {
  '/games': {
    target: 'http://127.0.0.1:8000',
    changeOrigin: true,
  },
  '/socket.io': {
    target: 'http://127.0.0.1:8000',
    ws: true,
    changeOrigin: true,
  },
};

export default defineConfig({
  base: '/territories/',
  plugins: [react()],
  server: {
    host: true,
    port: 5173,
    allowedHosts: true,
    proxy: apiProxy,
  },
  preview: {
    host: true,
    port: 4173,
    allowedHosts: true,
    proxy: apiProxy,
  },
  worker: {
    format: 'es',
  },
  build: {
    target: 'esnext',
  },
  optimizeDeps: {
    exclude: ['onnxruntime-web'],
  },
});
