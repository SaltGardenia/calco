import { afterEach, expect, it, vi } from 'vitest';
import { loadSession, saveSession, type Session } from '../src/session';

type Handler = (() => void) | null;

/** An in-memory stand-in for IndexedDB: one database with one object store, enough for `src/session.ts`. */
function fakeIndexedDb(fail?: 'open' | 'write') {
  const records = new Map<string, unknown>();
  const stores = new Set<string>();
  let upgrades = 0;
  let created = false;
  const later = (run: () => void) => queueMicrotask(run);
  const request = <T>(run: () => T) => {
    const r = { result: undefined as T, error: null as Error | null, onsuccess: null as Handler, onerror: null as Handler };
    later(() => {
      if (fail === 'write') {
        r.error = new Error('write refused');
        r.onerror?.();
        return;
      }
      r.result = run();
      r.onsuccess?.();
    });
    return r;
  };
  const objectStore = {
    put: (value: unknown, key: string) => request(() => {
      records.set(key, value);
      return key;
    }),
    delete: (key: string) => request(() => records.delete(key)),
    get: (key: string) => request(() => records.get(key)),
  };
  const db = {
    createObjectStore: (name: string) => {
      upgrades += 1;
      stores.add(name);
    },
    transaction: (name: string) => {
      if (!stores.has(name)) throw new Error(`no store ${name}`);
      return { objectStore: () => objectStore };
    },
  };
  const open = () => {
    const r = { result: db, error: null as Error | null, onupgradeneeded: null as Handler, onsuccess: null as Handler, onerror: null as Handler };
    later(() => {
      if (fail === 'open') {
        r.error = new Error('storage refused');
        r.onerror?.();
        return;
      }
      if (!created) {
        created = true;
        r.onupgradeneeded?.();
      }
      r.onsuccess?.();
    });
    return r;
  };
  vi.stubGlobal('indexedDB', { open });
  return { records, get upgrades() { return upgrades; } };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

const saved: Session = {
  song: { title: 'Demo', demo: false, left: new Float32Array([0.5]), right: new Float32Array([-0.5]) },
  stem: { left: new Float32Array([0.1]), right: new Float32Array([0.2]) },
  region: { start: 8, length: 4 },
};

it('creates the session store on the first open only', async () => {
  const fake = fakeIndexedDb();

  await saveSession(saved);
  await saveSession(saved);

  expect(fake.upgrades).toBe(1);
});

it('saves a session and loads it back', async () => {
  fakeIndexedDb();

  await saveSession(saved);

  expect(await loadSession()).toBe(saved);
});

it('clears the saved session with a null', async () => {
  const fake = fakeIndexedDb();
  await saveSession(saved);

  await saveSession(null);

  expect(fake.records.size).toBe(0);
  expect(await loadSession()).toBeNull();
});

it('loads nothing when no session was saved', async () => {
  fakeIndexedDb();

  expect(await loadSession()).toBeNull();
});

it('saves nothing and stays quiet when the database cannot be opened', async () => {
  const fake = fakeIndexedDb('open');

  await expect(saveSession(saved)).resolves.toBeUndefined();

  expect(fake.records.size).toBe(0);
});

it('saves nothing and stays quiet when the write fails', async () => {
  const fake = fakeIndexedDb('write');

  await expect(saveSession(saved)).resolves.toBeUndefined();

  expect(fake.records.size).toBe(0);
});
