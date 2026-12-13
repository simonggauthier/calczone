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
