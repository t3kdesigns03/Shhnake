import { defineConfig } from 'vite';

// base must stay '/' so the manifest's absolute start_url/scope resolve.
export default defineConfig({
  base: '/',
  build: { outDir: 'dist', chunkSizeWarningLimit: 900 },
  server: { host: true },
});
