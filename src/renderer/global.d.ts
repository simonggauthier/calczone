import type { AppApi, SessionApi, SyncApi, VersionsApi } from '../shared/api';

declare global {
  interface Window {
    versions: VersionsApi;
    app: AppApi;
    session: SessionApi;
    sync: SyncApi;
  }
}
