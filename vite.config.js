import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const singlePort = process.env.LOCAL_SINGLE_PORT === '1';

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
    ...(singlePort ? { proxy: apiProxy } : {}),
  },
  preview: {
    host: true,
    port: 4173,
    allowedHosts: true,
    ...(singlePort ? { proxy: apiProxy } : {}),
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
