import type { SyncApi, SyncStatus } from '../shared/api';

// What the indicator says for each state; hidden while sync is off.
const LABELS: Record<SyncStatus['state'], string> = {
  off: '',
  synced: 'Synced',
  pending: 'Not synced yet',
  syncing: 'Syncing…',
  offline: 'Offline',
  attention: 'Sync stopped',
};

// Where syncing with the server stands, at the right of the top bar: a label, with the details
// (why it's offline or stopped, a notice such as where a session was kept aside) in its tooltip.
// Hidden while sync is off. Connecting is pair()'s, in a sheet; the work is main's (window.sync).
export class SyncIndicator {
  readonly element = document.createElement('span');

  // `bar`: where it goes (the header, after the tabs).
  constructor(api: SyncApi, bar: HTMLElement) {
    this.element.hidden = true;
    bar.append(this.element);
    api.onStatus((status) => this.show(status));
    void api.status().then((status) => this.show(status));
  }

  private show(status: SyncStatus): void {
    const label = LABELS[status.state];
    this.element.hidden = status.state === 'off';
    this.element.textContent = label;
    this.element.className = `sync-indicator sync-${status.state}`;
    const details = [status.message ?? (status.server ? `${label}: ${status.server}` : label), status.notice];
    this.element.title = details.filter((detail) => detail).join('\n');
  }
}
