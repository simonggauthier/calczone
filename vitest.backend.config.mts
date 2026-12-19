import { defineConfig } from 'vitest/config';

// The backend's tests (npm run test:backend): backend/tests/*.test.ts, against PHP's built-in
// server. Not part of npm test, since they need php on the PATH.
export default defineConfig({
  test: {
    include: ['backend/tests/**/*.test.ts'],
    testTimeout: 20_000,
    hookTimeout: 20_000,
  },
});
