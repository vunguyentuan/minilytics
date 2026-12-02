import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const API = 'http://localhost:8787';

export default defineConfig({
  root: 'src/dashboard',
  publicDir: '../../public',
  plugins: [react()],
  build: { outDir: '../../dist', emptyOutDir: true, chunkSizeWarningLimit: 800 },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: API,
        // The API refuses writes from another origin; through this proxy the browser's origin is the dev server's.
        changeOrigin: true,
        headers: { origin: API },
      },
    },
  },
});
