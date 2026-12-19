import { contextBridge, ipcRenderer } from 'electron';
import type { AppApi, SessionApi, SyncApi, VersionsApi } from '../shared/api';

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

// Subscribes to a message from main; returns a function that unsubscribes.
function listen<T extends unknown[]>(channel: string, listener: (...args: T) => void): () => void {
  const handler = (_event: Electron.IpcRendererEvent, ...args: unknown[]): void => listener(...(args as T));
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

const syncApi: SyncApi = {
  status: () => ipcRenderer.invoke('sync:status'),
  connect: (server, code, deviceName) => ipcRenderer.invoke('sync:connect', server, code, deviceName),
  pair: (server, user, secret) => ipcRenderer.invoke('sync:pair', server, user, secret),
  createPairingCode: () => ipcRenderer.invoke('sync:pairing-code'),
  disconnect: () => ipcRenderer.invoke('sync:disconnect'),
  onStatus: (listener) => listen('sync:status', listener),
  onOpen: (listener) => listen('sync:open', listener),
};

contextBridge.exposeInMainWorld('sync', syncApi);
