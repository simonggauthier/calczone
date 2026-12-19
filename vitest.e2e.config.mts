import { defineConfig } from 'vitest/config';

// The end-to-end tests (npm run test:e2e): e2e/*.e2e.ts, against the built app in dist/. Not
// part of npm test (vite.config.mts), so the pre-commit hook stays fast and opens no window.
export default defineConfig({
  test: {
    include: ['e2e/**/*.e2e.ts'],
    testTimeout: 60_000,
    hookTimeout: 30_000,
    // Each test launches the app: one at a time.
    fileParallelism: false,
  },
});
