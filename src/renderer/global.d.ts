import type { AppApi, SessionApi, VersionsApi } from '../shared/api';

declare global {
  interface Window {
    versions: VersionsApi;
    app: AppApi;
    session: SessionApi;
  }
}
