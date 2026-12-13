// Shape of the API the preload script exposes to the renderer as `window.versions`.
export interface VersionsApi {
  node: () => string;
  chrome: () => string;
  electron: () => string;
}

// App-level actions, exposed to the renderer as `window.app`; handled in the main process.
export interface AppApi {
  quit: () => Promise<void>;
}

// Session autosave, exposed to the renderer as `window.session`. The session is the renderer's
// JSON; the main process only stores it (in the user data folder).
export interface SessionApi {
  // The saved session, or null if there is none.
  load: () => Promise<string | null>;
  save: (json: string) => Promise<void>;
  // Blocks until written; for saving while the page unloads.
  saveNow: (json: string) => void;
  // Moves the saved session to a backup file, so a session the renderer can't read (corrupt, or
  // from a newer calczone) isn't overwritten.
  setAside: () => Promise<void>;
}
