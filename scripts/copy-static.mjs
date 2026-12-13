// Copy non-TypeScript renderer assets (HTML, CSS, ...) into dist/.
import { cpSync } from 'node:fs';

cpSync('src/renderer', 'dist/renderer', {
  recursive: true,
  filter: (src) => !src.endsWith('.ts') && !src.endsWith('tsconfig.json'),
});
