# CalcZone

Electron desktop app written in TypeScript, packaged with electron-builder. Early stage: the renderer is a placeholder page.

## Commands

- `npm start` — clean, compile, launch the app
- `npm run build` — compile TypeScript to `dist/` and copy HTML/CSS
- `npm run typecheck` — type-check both configs without emitting
- `npm run pack` — build + unpacked app in `release/win-unpacked/` (fast packaging check)
- `npm run dist` — build + installers in `release/` (NSIS setup + portable exe on Windows)

There are no tests or linter yet.

## Layout

```
src/main/main.ts        main process (window creation, app lifecycle)
src/preload/preload.ts  contextBridge API exposed to the renderer
src/shared/api.ts       types shared by preload and renderer
src/renderer/           index.html, styles.css, renderer.ts, global.d.ts
scripts/copy-static.mjs copies non-.ts renderer files into dist/renderer
electron-builder.yml    packaging config
```

`dist/` is TypeScript output (the app entry point is `dist/main/main.js`); `release/` is packaged output. Both are git-ignored.

## Architecture rules

- Security settings are deliberate: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, and a strict CSP in `index.html` (`'self'` only; no inline scripts/styles). Keep them.
- The renderer reaches privileged functionality only through the preload's `contextBridge`. To add an API: define its type in `src/shared/api.ts`, implement it in `preload.ts`, and declare it on `Window` in `src/renderer/global.d.ts`. Anything needing Node or the OS goes in the main process via IPC (`ipcMain.handle` / `ipcRenderer.invoke`), not in the preload.
- Because of `sandbox: true`, the preload can only `require('electron')` (plus a few built-ins). It can't import other runtime modules; `import type` is fine.
- Two tsconfigs: `tsconfig.json` (main, preload, shared; Node types, `nodenext`) and `tsconfig.renderer.json` (renderer, shared; DOM types, no Node types). Both extend `tsconfig.base.json` (strict).
- The renderer is loaded as a classic `<script>` with no bundler, so `renderer.ts` must not use runtime `import`/`export`. Adding a bundler (e.g. Vite) is the intended next step once the renderer needs multiple modules or npm packages.

## Gotchas

- When launched from Claude Code's VS Code environment, `ELECTRON_RUN_AS_NODE=1` is set. It makes Electron behave like plain Node, so `app` is undefined or the packaged exe exits immediately with code 0. Unset it when running the app (`env -u ELECTRON_RUN_AS_NODE npx electron .`). Normal terminals are unaffected.
- `ELECTRON_ENABLE_LOGGING=1` prints renderer console output and preload errors to stdout. Useful for confirming a launch is clean.
- TypeScript is v7 (native compiler); use `nodenext`/`bundler` module settings, not legacy `node10`.
- npm blocks dependency install scripts by default. `electron-winstaller`'s install script is intentionally not approved (only the unused Squirrel target needs it).
- No app icon is set yet (add `build/icon.ico` / `build/icon.png`). Builds are unsigned.
- Mac (DMG) and Linux (AppImage) targets are configured but have only been built on Windows so far.
