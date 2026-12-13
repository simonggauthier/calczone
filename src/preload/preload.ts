import { contextBridge, ipcRenderer } from 'electron';
import type { AppApi, SessionApi, VersionsApi } from '../shared/api';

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

const sessionApi: SessionApi = {
  load: () => ipcRenderer.invoke('session:load'),
  save: (json) => ipcRenderer.invoke('session:save', json),
  saveNow: (json) => {
    ipcRenderer.sendSync('session:save-sync', json);
  },
  setAside: () => ipcRenderer.invoke('session:set-aside'),
};

contextBridge.exposeInMainWorld('session', sessionApi);
