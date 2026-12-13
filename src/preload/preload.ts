import { contextBridge, ipcRenderer } from 'electron';
import type { AppApi, VersionsApi } from '../shared/api';

// Expose a minimal, explicit API to the renderer.
const versions: VersionsApi = {
  node: () => process.versions.node,
  chrome: () => process.versions.chrome,
  electron: () => process.versions.electron,
};

contextBridge.exposeInMainWorld('versions', versions);

const appApi: AppApi = {
  quit: () => ipcRenderer.invoke('app:quit'),
};

contextBridge.exposeInMainWorld('app', appApi);
