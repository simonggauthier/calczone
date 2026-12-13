import type { AppApi, VersionsApi } from '../shared/api';

declare global {
  interface Window {
    versions: VersionsApi;
    app: AppApi;
  }
}
