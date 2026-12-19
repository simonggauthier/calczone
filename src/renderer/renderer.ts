// Renderer entry: the tab strip, its window-wide shortcuts, and the session autosave.

import { parseSession, SessionAutosave } from './session';
import { SyncIndicator } from './sync-indicator';
import { TabStrip } from './tabs';

const tabs = new TabStrip(
  document.getElementById('tab-bar') as HTMLElement,
  document.getElementById('tab-panels') as HTMLElement,
  () => autosave.schedule(),
);
const autosave = new SessionAutosave(() => tabs.snapshot());
new SyncIndicator(window.sync, document.getElementById('top-bar') as HTMLElement);

// Ctrl+T opens a sheet, Ctrl+W closes the active one, Ctrl+Tab / Ctrl+Shift+Tab cycle.
function handleShortcut(e: KeyboardEvent): void {
  if (e.ctrlKey && !e.altKey && !e.metaKey && e.key === 'Tab') {
    e.preventDefault();
    tabs.cycle(e.shiftKey ? -1 : 1);
    return;
  }
  if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
  const key = e.key.toLowerCase();
  if (key === 't') {
    e.preventDefault();
    tabs.open();
  } else if (key === 'w') {
    e.preventDefault();
    tabs.close();
  }
}

// Restores the last session, or starts with one sheet. A saved session that can't be read is set
// aside first, so the new one doesn't overwrite it. Shortcuts and the save on unload wait for
// it, so neither can act on (or save) an empty strip.
async function start(): Promise<void> {
  let session;
  try {
    const json = await window.session.load();
    session = parseSession(json);
    if (json !== null && !session) {
      console.warn('The saved session is corrupt or from a newer calczone: setting it aside.');
      await window.session.setAside();
    }
  } catch (error) {
    console.error('Loading the session failed:', error);
  }
  if (session) tabs.restore(session);
  else tabs.open();
  document.addEventListener('keydown', handleShortcut);
  window.addEventListener('beforeunload', () => autosave.flush());
}

void start();
