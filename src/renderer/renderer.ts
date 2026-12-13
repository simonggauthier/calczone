// Renderer entry: the tab strip and its window-wide shortcuts.

import { TabStrip } from './tabs';

const tabs = new TabStrip(
  document.getElementById('tab-bar') as HTMLElement,
  document.getElementById('tab-panels') as HTMLElement,
);

// Ctrl+T opens a sheet, Ctrl+W closes the active one, Ctrl+Tab / Ctrl+Shift+Tab cycle.
document.addEventListener('keydown', (e) => {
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
});

tabs.open();
