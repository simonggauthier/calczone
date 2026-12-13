# CalcZone

Electron desktop app written in TypeScript, packaged with electron-builder. The window holds tabbed "sheets", and each sheet is a JavaScript console: the user types expressions and the results are printed below them.

## Commands

- `npm start` — clean, compile, launch the app
- `npm run build` — compile TypeScript to `dist/` and copy HTML/CSS
- `npm run typecheck` — type-check both configs without emitting
- `npm run pack` — build + unpacked app in `release/win-unpacked/` (fast packaging check)
- `npm run dist` — build + installers in `release/` (NSIS setup + portable exe on Windows)

There are no tests or linter yet. Verify UI changes by launching the app (see "Driving the app" below).

## Layout

```
src/main/main.ts                  main process (window, app menu, lifecycle)
src/preload/preload.ts            contextBridge API exposed to the renderer
src/shared/api.ts                 types shared by preload and renderer
src/renderer/index.html           page shell (tab bar + panels container), strict CSP
src/renderer/styles.css           all styles; uses system colors (Canvas/CanvasText) for light/dark
src/renderer/renderer.ts          tabs (open/close/cycle) and each sheet's console UI
src/renderer/eval-worker.ts       per-sheet Web Worker that evaluates console input and formats results
src/renderer/sheet-globals.ts     built-in functions installed as globals in every sheet (sum, avg, range, title, clear, exit)
src/renderer/eval-messages.d.ts   ambient types for renderer <-> worker messages
src/renderer/worker-env.d.ts      worker-only globals missing from the DOM lib (importScripts)
src/renderer/global.d.ts          declares the preload API on `Window`
scripts/copy-static.mjs           copies non-.ts renderer files into dist/renderer
electron-builder.yml              packaging config
```

`dist/` is TypeScript output (the app entry point is `dist/main/main.js`); `release/` is packaged output. Both are git-ignored.

## Behavior

- Tabs: Ctrl+T opens a sheet, Ctrl+W closes one (the last sheet can't be closed), Ctrl+Tab / Ctrl+Shift+Tab cycle. Activating a tab focuses its console input.
- Console input: Enter evaluates, Shift+Enter inserts a newline, Up/Down walk history (from the first/last line of the input), Ctrl+L clears the sheet (same as `clear()`), Esc stops a running evaluation.
- Autocomplete: typing an identifier shows the built-in sheet functions that start with it (with their parameters) above the input. Up/Down pick, Tab or Enter inserts `name(` (or `name()` if it takes no parameters), Esc dismisses. The worker reports the list (`globals` message from `sheet-globals.ts`); parameter lists are read from the compiled function source.
- Each sheet has its own worker, so its own globals. `x = 1`, `var`, and `function` declarations persist between entries; top-level `let`/`const` don't (indirect `eval` scopes them to the entry). Top-level `await` isn't supported; a returned promise is awaited instead.
- Entries are numbered per sheet. A successful result is stored in the global `l<n>` (e.g. `l3`, awaited if it's a promise) and shown as `l3 ← …`. A failed entry stores what it threw in its `l<n>` (e.g. the `ReferenceError`) and its error line shows the label too. Numbering keeps going after Esc. Ctrl+L / `clear()` empty the output, delete the `l<n>` globals and restart numbering at `l1`; entries still running then finish without storing or showing a result. Internally each entry also has a never-reused `id` (matches it to its result) separate from its `label` (the `n` in `l<n>`).
- Built-in sheet functions live in `sheet-globals.ts`: add an entry to its `sheetGlobals` object. The worker loads it with `importScripts` before any entry runs (so a restarted worker gets them again). They're non-enumerable but writable, so a sheet can shadow one for itself. Don't use names like `l<n>`.
- Stopping (Esc) terminates the worker and starts a fresh one, which resets that sheet's variables. Closing a tab terminates its worker.
- `console.*` calls and uncaught errors from later callbacks (timers, rejected promises) inside the worker are forwarded to the sheet's output.
- Menu: File > Exit always; View (reload, DevTools) only when `!app.isPackaged`.

## Architecture rules

- Security settings are deliberate: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, and a strict CSP in `index.html` (`'self'` only; no inline scripts/styles, no `'unsafe-eval'`). Keep them.
- The renderer reaches privileged functionality only through the preload's `contextBridge`. To add an API: define its type in `src/shared/api.ts`, implement it in `preload.ts`, and declare it on `Window` in `src/renderer/global.d.ts`. Anything needing Node or the OS goes in the main process via IPC (`ipcMain.handle` / `ipcRenderer.invoke`), not in the preload.
- Because of `sandbox: true`, the preload can only `require('electron')` (plus a few built-ins). It can't import other runtime modules; `import type` is fine.
- Two tsconfigs: `tsconfig.json` (main, preload, shared; Node types, `nodenext`) and `src/renderer/tsconfig.json` (renderer, shared; DOM types, no Node types). Both extend `tsconfig.base.json` (strict).
- The renderer is loaded as a classic `<script>` with no bundler, so renderer `.ts` files must not use runtime `import`/`export`. Even `import type` turns a file into a module (TS emits `export {}`), so types shared between `renderer.ts` and `eval-worker.ts` live in ambient `.d.ts` files. Adding a bundler (e.g. Vite) is the intended next step once the renderer needs multiple modules or npm packages.
- User code is evaluated only in the per-sheet Web Worker, never in the page. Workers loaded from `file://` don't inherit the page's CSP, so `eval` works there while the page keeps blocking it. The worker also has no DOM or preload access, and a runaway loop can't freeze the UI.
- The worker only sends back strings (formatting happens in the worker), so arbitrary values never need to be structured-cloneable.
- `renderer.ts` and `eval-worker.ts` are type-checked in one program with DOM types, so they share a global scope: keep worker code inside its top-level `{ }` block, and use only APIs workers also have (no `window`, `document`).

## Gotchas

- When launched from Claude Code's VS Code environment, `ELECTRON_RUN_AS_NODE=1` is set. It makes Electron behave like plain Node, so `app` is undefined or the packaged exe exits immediately with code 0. Unset it when running the app (`env -u ELECTRON_RUN_AS_NODE npx electron .`). Normal terminals are unaffected.
- `ELECTRON_ENABLE_LOGGING=1` prints renderer console output and preload errors to stdout. Useful for confirming a launch is clean. Worker `console.*` output shows up there too.
- A sandboxed iframe (`sandbox="allow-scripts"`, opaque origin) can't load scripts from `file://` ("Not allowed to load local resource"), which is why evaluation uses a worker rather than an iframe.
- TypeScript is v7 (native compiler); use `nodenext`/`bundler` module settings, not legacy `node10`.
- npm blocks dependency install scripts by default. `electron-winstaller`'s install script is intentionally not approved (only the unused Squirrel target needs it).
- No app icon is set yet (add `build/icon.ico` / `build/icon.png`). Builds are unsigned.
- Mac (DMG) and Linux (AppImage) targets are configured but have only been built on Windows so far.
- Python isn't installed on the dev machine; use Node for scripting.

## Driving the app

To check behavior without manual clicking, launch with the Chrome DevTools Protocol enabled and drive it from a Node script (Node's built-in `WebSocket` works, no packages needed):

```sh
npm run build
env -u ELECTRON_RUN_AS_NODE npx electron . --remote-debugging-port=9333 --remote-allow-origins='*'
curl -s localhost:9333/json   # page's webSocketDebuggerUrl
```

- `--remote-allow-origins='*'` is required, or the WebSocket connection is rejected.
- Use `Runtime.evaluate` to set `.console-input` values and dispatch `keydown` events (`Enter`, `Escape`, `ctrlKey` + `t`), then read `.console-line` elements. `Page.captureScreenshot` returns a base64 PNG.
- `Runtime.evaluate` bypasses the page CSP, so it can't be used to confirm that `eval` is blocked in the page.
- Stop the app afterwards with `taskkill //IM electron.exe //F` (from Git Bash).

## Git

- When asked to commit, commit everything in the working tree, including the user's own uncommitted changes, not just the changes Claude made.
