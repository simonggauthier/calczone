// Worker-only globals missing from the DOM lib that the renderer config type-checks against.
// Only call these from worker code (eval-worker.ts, sheet-globals.ts).

declare function importScripts(...urls: string[]): void;
