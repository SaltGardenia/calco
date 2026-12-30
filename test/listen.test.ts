import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NoTabAudio, canListen, listenToTab } from '../src/audio/listen';

/** The fake clock the module reads through performance.now(), so a time-limit run is exact. */
let now = 0;

class FakeTrack extends EventTarget {
  kind: 'audio' | 'video';
  stopped = false;

  constructor(kind: 'audio' | 'video') {
    super();
    this.kind = kind;
  }

  stop() {
    this.stopped = true;
  }
}

class FakeStream {
  tracks: FakeTrack[];

  constructor(tracks: FakeTrack[]) {
    this.tracks = tracks;
  }

  getAudioTracks() {
    return this.tracks.filter((t) => t.kind === 'audio');
  }

  getTracks() {
    return this.tracks;
  }
}

/** A MediaRecorder that records one 4-byte chunk on stop, and can fail like the browser's. */
class FakeRecorder {
  static last: FakeRecorder | null = null;

  static reset() {
    FakeRecorder.last = null;
  }

  state = 'inactive';
  mimeType = 'audio/webm';
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: (() => void) | null = null;
  stops = 0;
  options: unknown;

  constructor(_stream: FakeStream, options: unknown) {
    this.options = options;
    FakeRecorder.last = this;
  }

  start() {
    this.state = 'recording';
  }

  stop() {
    this.stops += 1;
    if (this.state === 'inactive') return;
    this.state = 'inactive';
    this.ondataavailable?.({ data: new Blob([new Uint8Array([1, 2, 3, 4])]) });
    this.onstop?.();
  }

  fail() {
    this.state = 'inactive';
    this.onerror?.();
  }
}

class FakeCaptureController {
  focus: string[] = [];

  setFocusBehavior(behavior: string) {
    this.focus.push(behavior);
  }
}

/** Stubs the tab-capture stack; returns the shared tracks and the getDisplayMedia mock. */
function capture({ audio = 1, video = 1 } = {}) {
  const tracks = [
    ...Array.from({ length: audio }, () => new FakeTrack('audio')),
    ...Array.from({ length: video }, () => new FakeTrack('video')),
  ];
  const getDisplayMedia = vi.fn(async (_options: unknown) => new FakeStream(tracks));
  vi.stubGlobal('navigator', { mediaDevices: { getDisplayMedia } });
  vi.stubGlobal('MediaStream', FakeStream);
  vi.stubGlobal('MediaRecorder', FakeRecorder);
  vi.stubGlobal('window', { MediaRecorder: FakeRecorder, CaptureController: FakeCaptureController });
  return { tracks, getDisplayMedia };
}

beforeEach(() => {
  now = 0;
  vi.useFakeTimers();
  vi.stubGlobal('performance', { now: () => now });
  FakeRecorder.reset();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('records until the time limit and then stops every track', async () => {
  const { tracks, getDisplayMedia } = capture();
  const left: number[] = [];
  const recording = listenToTab(1, (s) => left.push(s), new AbortController().signal);

  await vi.advanceTimersByTimeAsync(1); // the share is granted and the recorder starts
  expect(left).toEqual([1]);

  now = 600;
  await vi.advanceTimersByTimeAsync(200);
  expect(left).toEqual([1, 0.4]);

  now = 1300;
  await vi.advanceTimersByTimeAsync(200);

  expect([...new Uint8Array(await recording)]).toEqual([1, 2, 3, 4]);
  expect(tracks.every((t) => t.stopped)).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
  expect(FakeRecorder.last!.options).toEqual({ audioBitsPerSecond: 256_000 });
  expect(getDisplayMedia).toHaveBeenCalledWith(
    expect.objectContaining({ video: true, selfBrowserSurface: 'exclude', systemAudio: 'include' }),
  );
  const options = getDisplayMedia.mock.calls[0]![0] as { controller: FakeCaptureController };
  expect(options.controller.focus).toEqual(['no-focus-change']);
});

it('stops through the abort signal without waiting for the timer', async () => {
  const { tracks } = capture();
  const abort = new AbortController();
  const recording = listenToTab(60, () => {}, abort.signal);
  await vi.advanceTimersByTimeAsync(1);

  abort.abort();

  expect(new Uint8Array(await recording).length).toBe(4);
  expect(FakeRecorder.last!.stops).toBe(1);
  expect(tracks.every((t) => t.stopped)).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
  tracks[0]!.dispatchEvent(new Event('ended')); // an inactive recorder is not stopped twice
  expect(FakeRecorder.last!.stops).toBe(1);
});

it('stops when the shared tab stops playing, even without a CaptureController', async () => {
  const { tracks, getDisplayMedia } = capture();
  vi.stubGlobal('window', { MediaRecorder: FakeRecorder });
  const recording = listenToTab(60, () => {}, new AbortController().signal);
  await vi.advanceTimersByTimeAsync(1);

  tracks[0]!.dispatchEvent(new Event('ended'));

  expect(new Uint8Array(await recording).length).toBe(4);
  expect(FakeRecorder.last!.stops).toBe(1);
  expect(vi.getTimerCount()).toBe(0);
  expect('controller' in (getDisplayMedia.mock.calls[0]![0] as Record<string, unknown>)).toBe(false);
});

it('refuses a share that has no audio and stops the whole stream', async () => {
  const { tracks } = capture({ audio: 0 });

  await expect(listenToTab(1, () => {}, new AbortController().signal)).rejects.toBeInstanceOf(NoTabAudio);

  expect(tracks.every((t) => t.stopped)).toBe(true); // the video track too
  expect(FakeRecorder.last).toBeNull();
  expect(vi.getTimerCount()).toBe(0);
});

it('surfaces a recorder error and still stops the tracks', async () => {
  const { tracks } = capture();
  const recording = listenToTab(60, () => {}, new AbortController().signal);
  await vi.advanceTimersByTimeAsync(1);

  FakeRecorder.last!.fail();

  await expect(recording).rejects.toThrow('recording failed');
  expect(tracks.every((t) => t.stopped)).toBe(true);
  expect(FakeRecorder.last!.stops).toBe(0); // the recorder failed on its own, nothing asked it to stop
  expect(vi.getTimerCount()).toBe(0);
});

it('reports when the browser cannot capture a tab', () => {
  vi.stubGlobal('window', { MediaRecorder: FakeRecorder });
  vi.stubGlobal('navigator', { mediaDevices: {} });
  expect(canListen()).toBe(false);

  vi.stubGlobal('navigator', { mediaDevices: { getDisplayMedia: vi.fn() } });
  expect(canListen()).toBe(true);

  vi.stubGlobal('window', {});
  expect(canListen()).toBe(false);
});
