import type { VersionsApi } from '../shared/api';

declare global {
  interface Window {
    versions: VersionsApi;
  }
}
