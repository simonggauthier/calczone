import type { PairingCodeInfo, SyncApi, SyncStatus } from '../shared/api';
import defaults from '../shared/defaults.json';

// What the indicator says for each state; hidden while sync is off.
const LABELS: Record<SyncStatus['state'], string> = {
  off: '',
  synced: 'Synced',
  pending: 'Not synced yet',
  syncing: 'Syncing…',
  offline: 'Offline',
  attention: 'Sync stopped',
};

// The message of an error from window.sync, without the IPC prefix Electron adds
// ("Error invoking remote method 'sync:connect': Error: ...").
export function errorText(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/^Error invoking remote method '[^']*': /, '').replace(/^\w*Error: /, '');
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ''): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  el.className = className;
  el.textContent = text;
  return el;
}

function button(className: string, text: string, onClick: () => void): HTMLButtonElement {
  const el = element('button', className, text);
  el.type = 'button';
  el.addEventListener('click', onClick);
  return el;
}

function time(ms: number): string {
  return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

// A labelled input of the connect form.
function field(text: string, type: string, placeholder: string): { label: HTMLLabelElement; input: HTMLInputElement } {
  const label = element('label', 'sync-field', text);
  const input = element('input', '');
  input.type = type;
  input.placeholder = placeholder;
  input.spellcheck = false;
  label.append(input);
  return { label, input };
}

// Syncing with a calczone server, on the page: an indicator at the right of the tab bar, and a
// dialog (File > Sync…, or a click on the indicator) to connect this device, add another one or
// disconnect. The work is main's (window.sync); this only asks and shows.
export class SyncUi {
  readonly indicator = element('button', 'sync-indicator');
  readonly dialog = element('dialog', 'sync-dialog');
  private readonly api: SyncApi;
  // The connect form's fields, kept across renders so a failed attempt keeps what was typed.
  private readonly server = field('Server', 'url', 'https://…  (http://localhost:8080 for a local one)');
  private readonly code = field('Pairing code', 'text', 'XXXXX-XXXXX');
  private readonly name = field('Device name', 'text', "this computer's name");
  private status: SyncStatus = { state: 'off' };
  private error = ''; // the last request's, shown until the next
  private pairingCode: PairingCodeInfo | undefined;
  private busy = false;

  // `bar`: where the indicator goes (the header, after the tabs).
  constructor(api: SyncApi, bar: HTMLElement) {
    this.api = api;
    this.server.input.value = defaults.syncServer;
    this.indicator.type = 'button';
    this.indicator.hidden = true;
    this.indicator.addEventListener('click', () => this.open());
    bar.append(this.indicator);
    this.dialog.setAttribute('aria-label', 'Sync');
    document.body.append(this.dialog);
    api.onStatus((status) => this.show(status));
    api.onOpen(() => this.open());
    void api.status().then((status) => this.show(status));
  }

  open(): void {
    this.error = '';
    this.pairingCode = undefined;
    this.render();
    if (!this.dialog.open) this.dialog.showModal();
    // The first field left to fill: the pairing code, when the server is the default.
    const inputs = [...this.dialog.querySelectorAll('input')];
    (inputs.find((input) => input.value === '') ?? inputs[0])?.focus();
  }

  private show(status: SyncStatus): void {
    this.status = status;
    const label = LABELS[status.state];
    this.indicator.hidden = status.state === 'off';
    this.indicator.textContent = label;
    this.indicator.className = `sync-indicator sync-${status.state}`;
    this.indicator.title = status.message ?? (status.server ? `${label}: ${status.server}` : label);
    if (this.dialog.open) this.render();
  }

  private render(): void {
    const [content, actions] = this.status.state === 'off' ? this.connectForm() : this.connectedView();
    if (this.status.notice) content.push(element('p', 'sync-notice', this.status.notice));
    if (this.error) content.push(element('p', 'sync-error', this.error));
    for (const action of actions) action.disabled = this.busy;
    const row = element('div', 'sync-buttons');
    row.append(...actions, button('sync-close', 'Close', () => this.dialog.close()));
    this.dialog.replaceChildren(element('h2', 'sync-heading', 'Sync'), ...content, row);
  }

  private connectForm(): [HTMLElement[], HTMLButtonElement[]] {
    const form = element('form', 'sync-form');
    form.append(this.server.label, this.code.label, this.name.label);
    const connect = (): void => {
      void this.run(async () => {
        await this.api.connect(this.server.input.value, this.code.input.value, this.name.input.value);
        this.code.input.value = ''; // used up
      });
    };
    // Enter in a field connects: the Connect button is in the row below, outside the form.
    form.addEventListener('submit', (event) => event.preventDefault());
    form.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      connect();
    });
    const intro = element('p', 'sync-intro', 'Keep this session on a calczone server, and on your other devices.');
    return [[intro, form], [button('sync-connect', 'Connect', connect)]];
  }

  private connectedView(): [HTMLElement[], HTMLButtonElement[]] {
    const { status } = this;
    const facts = element('dl', 'sync-facts');
    const fact = (term: string, value: string): void => {
      facts.append(element('dt', '', term), element('dd', '', value));
    };
    fact('Server', status.server ?? '');
    fact('This device', status.deviceName ?? '');
    fact('Status', LABELS[status.state] + (status.state === 'synced' && status.lastSyncedAt ? ` at ${time(status.lastSyncedAt)}` : ''));
    const content: HTMLElement[] = [facts];
    if (status.message) content.push(element('p', 'sync-message', status.message));
    if (this.pairingCode) {
      const pairing = element('p', 'sync-pairing', 'On the other device, connect with the code ');
      pairing.append(element('strong', 'sync-code', this.pairingCode.code), ` (until ${time(this.pairingCode.expiresAt)}).`);
      content.push(pairing);
    }
    const add = button('sync-add-device', 'Add a device', () => {
      void this.run(async () => {
        this.pairingCode = await this.api.createPairingCode();
      });
    });
    const disconnect = button('sync-disconnect', 'Disconnect', () => void this.run(() => this.api.disconnect()));
    return [content, [add, disconnect]];
  }

  // Runs a request with the buttons disabled, then shows its error, if any.
  private async run(request: () => Promise<void>): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.error = '';
    this.render();
    try {
      await request();
    } catch (error) {
      this.error = errorText(error);
    } finally {
      this.busy = false;
      if (this.dialog.open) this.render();
    }
  }
}
