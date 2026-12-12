import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const API = process.env.API_URL ?? 'http://localhost:4000';

export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        // React, el enrutador y el tiempo real casi nunca cambian: van en archivos aparte para que,
        // al publicar una versión nueva, los teléfonos solo vuelvan a bajar lo que sí cambió
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (/[\\/](react|react-dom|scheduler|react-router|react-router-dom|cookie|set-cookie-parser)[\\/]/.test(id)) return 'react';
          if (/socket\.io|engine\.io|@socket\.io/.test(id)) return 'tiempo-real';
          return undefined;
        },
      },
    },
  },
  server: {
    host: true,
    port: 5173,
    // changeOrigin: false conserva el Host del navegador (localhost:5173): el servidor lo usa
    // para comprobar que los cambios vienen de esta misma página (protección anti-CSRF)
    proxy: {
      '/api': { target: API, changeOrigin: false },
      '/uploads': { target: API, changeOrigin: false },
      '/socket.io': { target: API, ws: true, changeOrigin: false },
    },
  },
});
