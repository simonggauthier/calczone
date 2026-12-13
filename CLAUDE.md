# CalcZone

Electron + TypeScript desktop app (electron-builder). Tabbed "sheets"; each sheet is a JavaScript console that prints results under the input.

## Commands

- `npm start`: clean, compile, launch
- `npm run build`: compile to `dist/` + copy static files
- `npm run typecheck`: both tsconfigs, no emit
- `npm run pack` / `npm run dist`: unpacked app / installers in `release/`

No tests or linter. Verify UI changes by driving the app (below).

## Layout

```
src/main/main.ts                 main process (window, menu, lifecycle)
src/preload/preload.ts           contextBridge API; types in src/shared/api.ts, declared in renderer/global.d.ts
src/renderer/renderer.ts         tabs + each sheet's console UI (history, autocomplete, numbering)
src/renderer/eval-worker.ts      per-sheet Web Worker: evaluates entries, formats results to strings
src/renderer/sheet-globals.ts    built-in sheet functions (sum, avg, range, title, clear, exit)
src/renderer/eval-messages.d.ts  ambient renderer <-> worker message types
src/renderer/styles.css          all styles
```

## Behavior worth knowing

- Results are stored in `l<n>` per sheet; a failed entry stores what it threw. Each entry has an internal never-reused `id` (matches the result message) and a `label` (the `n`). Ctrl+L / `clear()` empty the output, delete the `l<n>` globals and restart labels at 1; entries still running then finish silently (worker `generation` check). Esc terminates and restarts the worker (sheet variables reset; numbering continues).
- Indirect `eval`: `x = 1`, `var`, `function` persist; top-level `let`/`const` don't; no top-level `await` (a returned promise is awaited).
- Built-ins: add a method to `sheetGlobals` in `sheet-globals.ts`. Installed non-enumerable but writable. The worker posts their names and parameter lists (parsed from compiled source) to the renderer for autocomplete. A built-in that needs the UI posts a message (`title`, `clear`, `exit`) handled in `renderer.ts`. Never name one `l<n>`.
- Autocomplete: Up/Down pick, Tab/Enter insert `name(` (`name()` if no params), Esc dismisses.

## Architecture rules

- Keep `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` and the strict CSP (`'self'` only, no inline, no `'unsafe-eval'`).
- Privileged features: type in `shared/api.ts`, implement in preload, declare in `global.d.ts`; Node/OS work goes in main via `ipcMain.handle`. The sandboxed preload can only `require('electron')` (`import type` is fine).
- Renderer files are classic scripts with no bundler: no runtime `import`/`export`, and not even `import type` (it emits `export {}`). Shared types go in ambient `.d.ts`. A bundler (Vite) is the planned next step.
- User code runs only in the worker (file:// workers don't inherit the page CSP, so `eval` works there). The worker sends back only strings.
- `renderer.ts`, `eval-worker.ts` and `sheet-globals.ts` share one global scope at type-check time: keep worker code inside its top-level `{ }` block and use only worker-safe APIs.
- Two tsconfigs extend `tsconfig.base.json`: root (main/preload/shared, Node, `nodenext`) and `src/renderer` (DOM, no Node). TypeScript is v7: use `nodenext`/`bundler`, not `node10`.

## Gotchas

- Claude Code's VS Code env sets `ELECTRON_RUN_AS_NODE=1`; unset it to run the app (`env -u ELECTRON_RUN_AS_NODE ...`).
- `ELECTRON_ENABLE_LOGGING=1` prints renderer/worker console output to stdout.
- Write regexes and other backslash-heavy code with Edit/Write, not shell heredocs or `node -e`: the shell quoting has silently dropped backslashes.
- npm blocks install scripts; `electron-winstaller`'s is intentionally unapproved. No app icon; builds unsigned; Mac/Linux targets untested.
- No Python on this machine; script with Node.

## Driving the app

```sh
npm run build
env -u ELECTRON_RUN_AS_NODE npx electron . --remote-debugging-port=9333 --remote-allow-origins='*' &
curl -s localhost:9333/json   # pick the target whose url ends in index.html (workers are listed too)
```

- Drive from a Node script with the built-in `WebSocket`. `Runtime.evaluate` (no top-level `await`; use `returnByValue`) can set `.console-input` and dispatch `keydown`, then read `.console-line`. For real typing use `Input.insertText` / `Input.dispatchKeyEvent`. `Page.captureScreenshot` returns a base64 PNG.
- `Runtime.evaluate` bypasses the page CSP.
- Stop with `taskkill //IM electron.exe //F`. This also kills any instance the user has open.

## Git

- When asked to commit, commit everything in the working tree, including the user's own changes.
