import { defineConfig } from 'vite';

// Relative base so the build also works from a sub-folder or an itch.io zip.
export default defineConfig({
  base: './',
  build: { chunkSizeWarningLimit: 900 },
  worker: { format: 'es' },
});
