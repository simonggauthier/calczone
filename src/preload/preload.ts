import { contextBridge } from 'electron';
import type { VersionsApi } from '../shared/api';

// Expose a minimal, explicit API to the renderer.
const versions: VersionsApi = {
  node: () => process.versions.node,
  chrome: () => process.versions.chrome,
  electron: () => process.versions.electron,
};

contextBridge.exposeInMainWorld('versions', versions);
