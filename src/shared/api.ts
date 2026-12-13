// Shape of the API the preload script exposes to the renderer as `window.versions`.
export interface VersionsApi {
  node: () => string;
  chrome: () => string;
  electron: () => string;
}
