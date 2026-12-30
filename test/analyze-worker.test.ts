import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import type { AmpPrint, CabPrint } from '../src/dsp/match';

/** The real table the app ships, so a change in its shape breaks here first. */
const table = JSON.parse(readFileSync(join(process.cwd(), 'public', 'prints.json'), 'utf8')) as {
  prints: AmpPrint[];
  cabs: CabPrint[];
};

type Reply = { id: number; value?: unknown; error?: string };
type Worker = { onmessage: ((e: { data: unknown }) => void) | null };

/** Loads the worker module against stubbed globals: `fetch` answers `respond`, `postMessage` records replies. */
async function load(respond: () => Response | Promise<Response>) {
  vi.resetModules();
  const posts: Reply[] = [];
  const waiters: (() => void)[] = [];
  const fetchMock = vi.fn(() => Promise.resolve(respond()));
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('postMessage', (msg: Reply) => {
    posts.push(msg);
    for (const wake of waiters.splice(0)) wake();
  });
  vi.stubGlobal('onmessage', null); // the module assigns it; the property must exist first (ESM is strict)
  await import('../src/workers/analyze');
  const worker = globalThis as unknown as Worker;

  const send = (id: number, message: Record<string, unknown>) =>
    worker.onmessage!({ data: { id, base: 'https://calco.test/', ...message } });
  const next = async (): Promise<Reply> => {
    while (posts.length === 0) await new Promise<void>((wake) => waiters.push(wake));
    return posts.shift()!;
  };
  return { fetchMock, send, next };
}

const ok = () => new Response(JSON.stringify(table));

afterEach(() => {
  vi.unstubAllGlobals();
});

it('answers a levels request for every print in the shipped table', async () => {
  const { fetchMock, send, next } = await load(ok);

  send(1, { type: 'levels' });

  const reply = await next();
  expect(reply.id).toBe(1);
  const levels = reply.value as Record<string, [number, number][]>;
  expect(Object.keys(levels).sort()).toEqual([...new Set(table.prints.map((p) => p.amp))].sort());
  const first = levels[Object.keys(levels)[0]];
  expect(first.length).toBeGreaterThan(0);
  expect(first[0]).toEqual([expect.any(Number), expect.any(Number)]);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect((fetchMock.mock.calls[0] as unknown[])[0]).toBe('https://calco.test/prints.json');
});

it('answers a match request with a print, matches, an echo guess and the levels, downloading prints.json once', async () => {
  const { fetchMock, send, next } = await load(ok);
  const audio = new Float32Array(8820);
  for (let i = 0; i < audio.length; i++) audio[i] = 0.2 * Math.sin((2 * Math.PI * 220 * i) / 44100);

  send(1, { type: 'levels' });
  send(2, { type: 'match', audio });

  expect((await next()).id).toBe(1);
  const reply = await next();
  expect(reply.id).toBe(2);
  const value = reply.value as { print: unknown; matches: unknown[]; echo: unknown; levels: unknown };
  expect(value.print).toHaveProperty('spectrum');
  expect(value.print).toHaveProperty('drive');
  expect(Array.isArray(value.matches)).toBe(true);
  expect(value.matches.length).toBeGreaterThan(0);
  expect(value).toHaveProperty('echo');
  expect(value.levels).toEqual(expect.objectContaining({}));
  expect(fetchMock).toHaveBeenCalledTimes(1); // the second request reused the table
});

it('replies to a queued request in order even after one fails', async () => {
  const { send, next } = await load(() => new Response('nope', { status: 500 }));

  send(1, { type: 'levels' });
  send(2, { type: 'levels' });

  const first = await next();
  expect(first).toEqual({ id: 1, error: 'prints 500' });
  const second = await next();
  expect(second).toEqual({ id: 2, error: 'prints 500' });
});

it('reports a network failure as the request error, not as a crash', async () => {
  const { send, next } = await load(() => Promise.reject(new Error('offline')));

  send(7, { type: 'levels' });

  expect(await next()).toEqual({ id: 7, error: 'offline' });
});
