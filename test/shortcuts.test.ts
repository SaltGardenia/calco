import { afterEach, expect, it, vi } from 'vitest';

/** `src/ui/Shortcuts.tsx` pulls the store in, which reads `document.baseURI` when it loads. */
async function load() {
  vi.resetModules();
  vi.stubGlobal('document', { baseURI: 'https://x.test/', activeElement: null, documentElement: {} });
  vi.stubGlobal('navigator', { language: 'en' });
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} });
  return import('../src/ui/Shortcuts');
}

afterEach(() => {
  vi.unstubAllGlobals();
});

/** A panel with one focusable summary, and a window that records the listeners it is given. */
function rig() {
  const handlers = new Map<string, ((e: Event) => void)[]>();
  const win = {
    addEventListener: (type: 'keydown' | 'pointerdown', fn: (e: Event) => void) => {
      handlers.set(type, [...(handlers.get(type) ?? []), fn]);
    },
    removeEventListener: (type: 'keydown' | 'pointerdown', fn: (e: Event) => void) => {
      handlers.set(type, (handlers.get(type) ?? []).filter((x) => x !== fn));
    },
  };
  const summary = { focus: vi.fn() };
  const inside = {};
  const outside = {};
  let toggle: (() => void) | null = null;
  const panel = {
    open: false,
    addEventListener: (_type: 'toggle', fn: () => void) => {
      toggle = fn;
    },
    removeEventListener: () => {},
    contains: (node: unknown) => node === summary || node === inside,
    querySelector: (selector: string) => (selector === 'summary' ? summary : null),
  };
  const doc = { activeElement: summary as unknown };
  const emit = (type: string, e: unknown) => {
    for (const fn of handlers.get(type) ?? []) fn(e as Event);
  };
  const count = (type: string) => (handlers.get(type) ?? []).length;
  return { panel, win, doc, summary, inside, outside, emit, count, toggle: () => toggle?.() };
}

it('closes the open panel on Escape and returns focus to its summary', async () => {
  const { watchShortcuts } = await load();
  const r = rig();
  const stop = watchShortcuts(r.panel, r.win, r.doc);

  r.panel.open = true;
  r.toggle(); // the toggle event a browser sends when the panel opens
  r.emit('keydown', { key: 'Escape' });

  expect(r.panel.open).toBe(false);
  expect(r.summary.focus).toHaveBeenCalledOnce();
  stop();
});

it('leaves the panel open on Escape while focus is outside it', async () => {
  const { watchShortcuts } = await load();
  const r = rig();
  const stop = watchShortcuts(r.panel, r.win, r.doc);

  r.panel.open = true;
  r.toggle();
  r.doc.activeElement = r.outside;
  r.emit('keydown', { key: 'Escape' });

  expect(r.panel.open).toBe(true);
  stop();
});

it('closes on a press outside the panel, but not on a press inside it', async () => {
  const { watchShortcuts } = await load();
  const r = rig();
  const stop = watchShortcuts(r.panel, r.win, r.doc);

  r.panel.open = true;
  r.toggle();
  r.emit('pointerdown', { target: r.inside });
  expect(r.panel.open).toBe(true);
  r.emit('pointerdown', { target: r.outside });

  expect(r.panel.open).toBe(false);
  stop();
});

it('keeps the listeners only while the panel is open', async () => {
  const { watchShortcuts } = await load();
  const r = rig();
  const stop = watchShortcuts(r.panel, r.win, r.doc);

  expect(r.count('keydown')).toBe(0); // closed: nothing to listen for
  r.panel.open = true;
  r.toggle();
  expect(r.count('keydown')).toBe(1);
  expect(r.count('pointerdown')).toBe(1);
  r.panel.open = false; // closed by the summary again
  r.toggle();

  expect(r.count('keydown')).toBe(0);
  expect(r.count('pointerdown')).toBe(0);
  stop();
});

it('removes the listeners when the panel unmounts while open', async () => {
  const { watchShortcuts } = await load();
  const r = rig();
  const stop = watchShortcuts(r.panel, r.win, r.doc);

  r.panel.open = true;
  r.toggle();
  stop();

  expect(r.count('keydown')).toBe(0);
  expect(r.count('pointerdown')).toBe(0);
});
