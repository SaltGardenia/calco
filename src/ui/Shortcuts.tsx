import { useEffect, useRef } from 'preact/hooks';
import { t } from '../i18n';
import * as s from '../store';

/** The minimum of <details> the panel behavior needs, so it can be tested without a DOM. */
export interface ShortcutsPanel {
  open: boolean;
  addEventListener(type: 'toggle', listener: () => void): void;
  removeEventListener(type: 'toggle', listener: () => void): void;
  contains(node: unknown): boolean;
  querySelector(selector: string): { focus(): void } | null;
}

type Listeners = {
  addEventListener(type: 'keydown' | 'pointerdown', listener: (e: Event) => void): void;
  removeEventListener(type: 'keydown' | 'pointerdown', listener: (e: Event) => void): void;
};

/** Escape, while focus is inside the open panel, closes it and hands focus back to its summary; a press outside
 * the open panel closes it too, a press inside does not. The two listeners exist only while the panel is open:
 * `toggle` is the attach/detach point. Returns the teardown for unmount. */
export function watchShortcuts(
  panel: ShortcutsPanel,
  win: Listeners = window,
  doc: { activeElement: unknown } = document,
): () => void {
  let attached = false;
  const escape = (e: Event) => {
    if ((e as KeyboardEvent).key !== 'Escape' || !panel.open) return;
    if (!doc.activeElement || !panel.contains(doc.activeElement)) return;
    panel.open = false;
    panel.querySelector('summary')?.focus();
  };
  const press = (e: Event) => {
    if (panel.open && !panel.contains((e as PointerEvent).target)) panel.open = false;
  };
  const detach = () => {
    win.removeEventListener('keydown', escape);
    win.removeEventListener('pointerdown', press);
    attached = false;
  };
  const sync = () => {
    if (panel.open && !attached) {
      win.addEventListener('keydown', escape);
      win.addEventListener('pointerdown', press);
      attached = true;
    } else if (!panel.open && attached) {
      detach();
    }
  };
  panel.addEventListener('toggle', sync);
  return () => {
    panel.removeEventListener('toggle', sync);
    if (attached) detach();
  };
}

/** The player dock's keyboard shortcuts panel. It stays a native <details>, so the summary still toggles it with
 * Space or a click without starting playback. */
export function Shortcuts() {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => watchShortcuts(ref.current!), []);
  return (
    <details ref={ref} class="shortcuts">
      <summary>{t('shortcuts')}</summary>
      <ul>
        <li><kbd>Space</kbd>{t('shortcutsPlay')}</li>
        {s.stage.value === 'traced' && <li><kbd>X</kbd>{t('shortcutsHear')}</li>}
        <li><kbd>← → ↑ ↓</kbd>{t('shortcutsKnob')}</li>
        <li><kbd>PgUp PgDn</kbd>{t('shortcutsKnobBig')}</li>
        <li><kbd>Home End</kbd>{t('shortcutsKnobEnds')}</li>
      </ul>
    </details>
  );
}
