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

// Where syncing with the server stands (main's SessionSync).
export interface SyncStatus {
  // off: not connected. synced: the server has this session. pending: changes not pushed yet.
  // syncing: pushing. offline: the server can't be reached; retrying. attention: syncing has
  // stopped until something is done (`message` says what).
  state: 'off' | 'synced' | 'pending' | 'syncing' | 'offline' | 'attention';
  server?: string;
  deviceName?: string;
  message?: string; // why offline or attention
  notice?: string; // something to know, until the app quits: a conflict's copy, say
  lastSyncedAt?: number; // ms
}

export interface PairingCodeInfo {
  code: string;
  expiresAt: number; // ms
}

// Syncing the session with a calczone server (backend/), exposed to the renderer as
// `window.sync`. The network is main's: the renderer only asks.
export interface SyncApi {
  status: () => Promise<SyncStatus>;
  // Registers this device with a pairing code. When the server already has a session, main keeps
  // this one aside and reloads the window with the server's.
  connect: (server: string, code: string, deviceName: string) => Promise<void>;
  // connect(), named after the computer, with a pairing code or, when `secret` isn't one, the
  // server's admin token: a code for `user` (created if needed) from the admin API first.
  pair: (server: string, user: string, secret: string) => Promise<void>;
  // A code for another device to join with.
  createPairingCode: () => Promise<PairingCodeInfo>;
  // Revokes this device on the server (if reachable) and forgets it here.
  disconnect: () => Promise<void>;
  // Calls `listener` with every status change; returns a function that stops it.
  onStatus: (listener: (status: SyncStatus) => void) => () => void;
  // File > Sync… was chosen.
  onOpen: (listener: () => void) => () => void;
}
