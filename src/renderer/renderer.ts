import { SheetConsole } from './sheet-console';

const tabBar = document.getElementById('tab-bar') as HTMLElement;
const tabPanels = document.getElementById('tab-panels') as HTMLElement;

interface Tab {
  element: HTMLElement;
  button: HTMLButtonElement;
  panel: HTMLElement;
  console: SheetConsole;
}

const tabs: Tab[] = [];
let activeTab: Tab | undefined;
let sheetCount = 0;

function activateTab(tab: Tab): void {
  activeTab = tab;
  for (const t of tabs) {
    const active = t === tab;
    t.element.classList.toggle('active', active);
    t.button.setAttribute('aria-selected', String(active));
    t.panel.hidden = !active;
  }
  tab.console.focus();
}

// The last remaining tab can't be closed.
function updateClosable(): void {
  tabBar.classList.toggle('single', tabs.length === 1);
}

function closeTab(tab: Tab): void {
  if (tabs.length === 1) return;
  const index = tabs.indexOf(tab);
  tabs.splice(index, 1);
  tab.element.remove();
  tab.panel.remove();
  tab.console.dispose();
  if (tab === activeTab) activateTab(tabs[Math.min(index, tabs.length - 1)]);
  updateClosable();
}

function openTab(): void {
  sheetCount += 1;
  const defaultTitle = `Sheet ${sheetCount}`;
  const id = `sheet-${sheetCount}`;

  const element = document.createElement('div');
  element.className = 'tab';

  const button = document.createElement('button');
  button.className = 'tab-title';
  button.setAttribute('role', 'tab');
  button.setAttribute('aria-controls', id);

  const close = document.createElement('button');
  close.className = 'tab-close';
  close.textContent = '×';
  close.title = 'Close tab (Ctrl+W)';

  // An empty title (e.g. `title('')` in the sheet) restores the default one.
  function setTitle(title: string): void {
    title ||= defaultTitle;
    button.textContent = title;
    close.setAttribute('aria-label', `Close ${title}`);
  }
  setTitle(defaultTitle);

  element.append(button, close);

  const panel = document.createElement('section');
  panel.className = 'tab-panel';
  panel.id = id;
  panel.setAttribute('role', 'tabpanel');

  const sheetConsole = new SheetConsole(id, setTitle);
  panel.append(sheetConsole.element);

  const tab: Tab = { element, button, panel, console: sheetConsole };
  button.addEventListener('click', () => activateTab(tab));
  close.addEventListener('click', () => closeTab(tab));

  tabs.push(tab);
  tabBar.append(element);
  tabPanels.append(panel);
  activateTab(tab);
  updateClosable();
}

// Ctrl+Tab activates the next tab, Ctrl+Shift+Tab the previous one, wrapping around.
function cycleTab(step: number): void {
  if (!activeTab) return;
  const index = tabs.indexOf(activeTab);
  activateTab(tabs[(index + step + tabs.length) % tabs.length]);
}

document.addEventListener('keydown', (e) => {
  if (e.ctrlKey && !e.altKey && !e.metaKey && e.key === 'Tab') {
    e.preventDefault();
    cycleTab(e.shiftKey ? -1 : 1);
    return;
  }
  if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
  const key = e.key.toLowerCase();
  if (key === 't') {
    e.preventDefault();
    openTab();
  } else if (key === 'w') {
    e.preventDefault();
    if (activeTab) closeTab(activeTab);
  }
});

openTab();
