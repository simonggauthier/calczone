# Testing calczone

`npm test` runs the unit and DOM tests (Vitest, in Node); `npm run test:e2e` builds and runs the
end-to-end tests; `npm run test:backend` runs the PHP backend's API tests. Tests are `*.test.ts`
next to the code, typechecked with it, anywhere in `src/` (Vitest's `test.dir`, an absolute path,
since Vite's root is `src/renderer`; `backend/tests` stays out).

## Unit tests

They cover the language, saving and migrating interpreter states, the worker's messages, and the
renderer's DOM-free parts (`parseSession`, `parseJournal`, which also checks the real journal,
`InputHistory`, `highlight`).

- The language (`src/language/`): `interpreter.test.ts`, tables of entries and what the console
  shows, via `TestSheet` in `test-sheet.ts`; `session-state.test.ts` for snapshot, restore and
  migrations. Add cases with every language change.
- What built-ins ask of the app (`title`, `clear`, `exit`, `pair`) is in a `TestSheet`'s `requests`
  (`[['title', 'My budget']]`).
- The worker: `eval-worker.test.ts` stubs `postMessage` and `addEventListener` and checks the
  messages it posts, the host's included.
- Main (`src/main/`; no Electron there, `main.ts` alone imports it): `session-store.test.ts` on a
  temp folder; `sync/device-key.test.ts` (sign and verify, encrypted at rest);
  `sync/session-sync.test.ts`, `SessionSync` against a `FakeServer` (an in-memory `SyncServer`:
  `saveFromElsewhere`, going offline, refusing the device) with fake timers for the push delay and
  the retries.

## DOM tests

A file starting `// @vitest-environment happy-dom` builds the renderer classes on a simulated DOM:
`tabs.test.ts` (TabStrip, sessions restored), `sheet-console.test.ts`, `autocomplete.test.ts`,
`journal-tab.test.ts` (`JournalTab` given a journal of its own, and `parseJournal`),
`renderer.test.ts` (the entry, imported afresh per test: launch, autosave, shortcuts). Add cases
with every UI change. Put what's tested in the document: happy-dom's `click()` on a checkbox
outside it toggles `checked` without firing `change`.

- `test-ui.ts` drives them as the user does: `sheet()` is the active console's `ConsoleDriver`
  (`enter`, `type`, `press`, `lines`, `lineElements`, `waitForLines`, `suggestions`,
  `inputHighlight`), plus `tabTitles`, `activeTitle`, `clickTab`, and `highlights(element)` (its
  highlighted tokens as `kind:text`).
- `vi.stubGlobal('Worker', InProcessWorker)` (`test-worker.ts`) runs the real `eval-worker.ts`
  in-process, asynchronously like a real worker: wait for results with `waitForLines` /
  `vi.waitFor`, or `InProcessWorker.settle()` to check nothing more arrives.
- An entry that never ends would hang the test: `InProcessWorker.hold()` makes entries seem to run
  until `release()` (for Esc, Ctrl+L mid-run).
- Stub what the preload provides (`window.app`, `window.session`, `window.sync`). For
  `window.sync`, `FakeSync` (`test-ui.ts`): its methods are `vi.fn`s, `emit(status)` sends a
  status as main would, `open()` is File > Sync…. `sync-ui.test.ts` covers the indicator and the
  dialog.
- Avoid built-in names for variables (`n`, `s`): assigning them is an error.
- Don't press Esc to dismiss suggestions unconditionally: with an entry running, Esc stops it.

They don't cover layout, CSS, main, preload or the CSP: drive the app (see CLAUDE.md) to check how
a UI change looks and works there.

## Backend tests

`backend/tests/api.test.ts` drives the real API with the app's own `SyncClient` and `DeviceKey`:
pairing codes (single use, expiry), signatures (tampered body, old time, replayed nonce, revoked
device), session revisions, conflicts, newer languages, the size limit, and the admin API (a
server started with `CALCZONE_ADMIN_TOKEN_HASH`). `.htaccess` and the deploy workflow have no
tests: `php -S` ignores `.htaccess`; check them on the host (backend/README.md, "Deploy").

- `backend/tests/php-server.ts`'s `startPhpServer(env)` runs `php -S` on a free port and a temp
  database, and gives `url`, `admin(...args)` (the CLI), `pairingCode(user)` and `stop()`. The
  sync e2e test uses it too.
- Needs `php` 8.1+ with `pdo_sqlite` and `openssl`. Not in `npm test` or the pre-commit hook. Run
  it after changing `backend/`, `api-client.ts` or `device-key.ts`.

## End-to-end tests

`e2e/smoke.e2e.ts` covers what DOM tests can't: it launches the built app, enters entries, quits
with `exit()`, relaunches and checks the sheet is restored, with no page errors (CSP violations
included).

`e2e/sync.e2e.ts` runs two apps, each on its own user data, against `startPhpServer`: A connects
and pushes its session, B connects and takes it (reloading), B changes it and quits, A relaunches
with B's change. Needs `php`, like the backend tests. `CALCZONE_E2E_SCREENSHOTS=<folder>` saves
screenshots of the sync UI along the way.

- `e2e/app-driver.ts`'s `App` launches Electron with `CALCZONE_USER_DATA` set to a temp folder
  (never the dev session) and drives the page over CDP with Node's `WebSocket` (`enter`,
  `enterAndWait`, `lines`, `tabTitles`, `errors`, `waitForExit`, `screenshot`; `kill` ends only
  its own process tree). For sync: `syncConnect(server, code, name)` fills the dialog,
  `closeSyncDialog` (the modal dialog blocks typing), `syncState`, `waitForSync(indicatorText)`.
- Not in `npm test` or the pre-commit hook (needs a build, opens windows for a few seconds). Run it
  after changing main, preload, the session, sync, the CSP or the build.
- Occasionally Vitest fails to collect it (`failed to find the runner`, no tests run): not
  reproducible on demand, a rerun usually passes. Once it kept failing from Git Bash for the rest
  of a session (the committed code too) while the same command passed from PowerShell.
