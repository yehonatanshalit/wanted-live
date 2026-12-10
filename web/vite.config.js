import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    port: 5173,
    proxy: {
      '/ws': { target: 'ws://localhost:8787', ws: true },
      '/api': 'http://localhost:8787',
      '/avatar': 'http://localhost:8787',
    },
  },
  build: { outDir: 'dist', target: 'es2022' },
});
