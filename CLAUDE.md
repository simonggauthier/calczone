# CalcZone

Electron + TypeScript desktop app (electron-builder). Tabbed "sheets"; each sheet is a JavaScript console that prints results under the input.

## Commands

- `npm start`: clean, build, launch
- `npm run build`: tsc for main/preload/shared, then `vite build` for the renderer (into `dist/renderer`)
- `npm run typecheck`: all three tsconfigs, no emit
- `npm run pack` / `npm run dist`: unpacked app / installers in `release/`

No tests or linter. Verify UI changes by driving the app (below).

## Layout

```
src/main/main.ts                 main process (window, menu, lifecycle)
src/preload/preload.ts           contextBridge API; types in src/shared/api.ts, declared in renderer/global.d.ts
src/renderer/                    bundled by Vite (vite.config.mts), one class per file
  renderer.ts                    entry: TabStrip + window shortcuts (Ctrl+T/W/Tab)
  tabs.ts                        TabStrip, Tab (title, active state, owns a SheetConsole)
  sheet-console.ts               SheetConsole: builds the console, connects the parts below, input key actions
  sheet-evaluator.ts             SheetEvaluator: the sheet's worker, entry ids/labels, run/clear/stop
  console-output.ts              ConsoleOutput: the output log
  input-history.ts               InputHistory: Up/Down history (no DOM)
  autocomplete.ts                Autocomplete: suggestion list for built-ins
  messages.ts                    renderer <-> worker message types
  worker/                        evaluator worker (own tsconfig, WebWorker lib)
    eval-worker.ts               entry: console forwarding, evaluate, clear
    sheet-globals.ts             built-in sheet functions (sum, avg, range, title, clear, exit)
    format.ts, post.ts           value formatting; typed postMessage
```

## Behavior worth knowing

- Results are stored in `l<n>` per sheet; a failed entry stores what it threw. Each entry has a never-reused `id` (matches the result message) and a `label` (the `n`). Ctrl+L / `clear()` empty the output, delete the `l<n>` globals and restart labels at 1; entries still running then finish silently (dropped in `SheetEvaluator`, not stored thanks to the worker's `generation` check). Esc terminates and restarts the worker (sheet variables reset; numbering continues).
- Indirect `eval`: `x = 1`, `var`, `function` persist; top-level `let`/`const` don't; no top-level `await` (a returned promise is awaited).
- Built-ins: add a method to `sheetGlobals` in `worker/sheet-globals.ts`. They're installed non-enumerable but writable. The worker posts their names and parameter lists (parsed from the built source) for autocomplete. A built-in that needs the UI posts a message (`title`, `clear`, `exit`): add it to `messages.ts`, `SheetEvaluatorHandlers` and `SheetConsole`. Never name one `l<n>`.
- Autocomplete: Up/Down pick, Tab/Enter insert `name(` (`name()` if no params), Esc dismisses.

## Architecture rules

- Keep `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` and the strict CSP (`'self'` only, no inline, no `'unsafe-eval'`).
- Privileged features: type in `shared/api.ts`, implement in preload, declare in `global.d.ts`; Node/OS work goes in main via `ipcMain.handle`. The sandboxed preload can only `require('electron')` (`import type` is fine).
- User code runs only in the worker (file:// workers don't inherit the page CSP, so `eval` works there). The worker sends back only strings.
- Vite config: `base: './'` (the app loads over `file://`), `minify: false` (minifying would mangle the parameter names autocomplete shows), worker `format: 'iife'`. The worker must be created as `new Worker(new URL('./worker/eval-worker.ts', import.meta.url))` for Vite to bundle it.
- Worker imports run before its own code, so `sheet-globals.ts` exports `installSheetGlobals()`, which eval-worker calls after console forwarding is set up.
- tsconfigs extend `tsconfig.base.json`: root (main/preload/shared, Node, `nodenext`, emits), `src/renderer` (DOM, noEmit), `src/renderer/worker` (WebWorker, noEmit). TypeScript is v7: use `nodenext`/`bundler`, not `node10`.

## Gotchas

- Claude Code's VS Code env sets `ELECTRON_RUN_AS_NODE=1`; unset it to run the app or the packaged exe (`env -u ELECTRON_RUN_AS_NODE ...`).
- `ELECTRON_ENABLE_LOGGING=1` prints renderer/worker console output to stdout.
- Write regexes and other backslash-heavy code with Edit/Write, not shell heredocs or `node -e`: the shell quoting has silently dropped backslashes.
- npm blocks install scripts; `electron-winstaller`'s is intentionally unapproved (Vite 8/rolldown needs none). No app icon; builds unsigned; Mac/Linux targets untested.
- No Python on this machine; script with Node.

## Driving the app

```sh
npm run build
env -u ELECTRON_RUN_AS_NODE npx electron . --remote-debugging-port=9333 --remote-allow-origins='*' &
curl -s localhost:9333/json   # pick the target whose url ends in index.html (workers are listed too)
```

- Drive from a Node script with the built-in `WebSocket`. `Runtime.evaluate` (no top-level `await`; use `returnByValue`) can set `.console-input` and dispatch `keydown`, then read `.console-line`. For real typing use `Input.insertText` / `Input.dispatchKeyEvent`. `Page.captureScreenshot` returns a base64 PNG.
- In test helpers, don't press Esc to dismiss suggestions unconditionally: with an entry running, Esc stops it.
- `Runtime.evaluate` bypasses the page CSP.
- Stop with `taskkill //IM electron.exe //F`. This also kills any instance the user has open.

## Git

- When asked to commit, commit everything in the working tree, including the user's own changes.
