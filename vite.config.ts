import { defineConfig } from 'vite';

// Relative base so the built game also works from itch.io or any static host.
export default defineConfig({
  base: './',
  server: { port: 5173 },
  preview: { port: 4173 },
  // three.js alone is ~550 kB; that is fine for a local booth build.
  build: { chunkSizeWarningLimit: 800 },
});
