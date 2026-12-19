/// <reference types="vitest/config" />
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import { parse } from 'yaml';

// Imports *.yml files as their parsed data (`export default <JSON>`), so a YAML error fails the
// build rather than the app. Used for the dev journal (docs/dev-journal.yml).
function yamlData(): Plugin {
  return {
    name: 'calczone-yaml',
    transform(code, id) {
      if (!id.endsWith('.yml')) return;
      return { code: `export default ${JSON.stringify(parse(code))};`, map: null, moduleType: 'js' };
    },
  };
}

// Builds the renderer (page + evaluator worker) into dist/renderer. Main and preload are
// still compiled by tsc.
export default defineConfig({
  root: 'src/renderer',
  // The app loads index.html over file://, so asset paths must be relative.
  base: './',
  plugins: [yamlData()],
  build: {
    outDir: '../../dist/renderer',
    emptyOutDir: true,
  },
  worker: {
    format: 'iife',
  },
  // Unit tests (npm test): *.test.ts next to the code they test, run in Node. Tests stub worker
  // globals (postMessage) with vi.stubGlobal; they're restored after each test.
  test: {
    // All of src/, not only the root: the language's tests are in src/language. Absolute: a
    // relative one isn't resolved from the root. Not backend/ (npm run test:backend needs PHP).
    dir: fileURLToPath(new URL('./src', import.meta.url)),
    unstubGlobals: true,
  },
});
