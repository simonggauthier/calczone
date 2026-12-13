import { defineConfig } from 'vite';

// Builds the renderer (page + evaluator worker) into dist/renderer. Main and preload are
// still compiled by tsc.
export default defineConfig({
  root: 'src/renderer',
  // The app loads index.html over file://, so asset paths must be relative.
  base: './',
  build: {
    outDir: '../../dist/renderer',
    emptyOutDir: true,
    // Autocomplete reads built-in parameter names from the built source, so don't mangle them.
    minify: false,
  },
  worker: {
    format: 'iife',
  },
});
