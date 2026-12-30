import { afterEach, expect, it, vi } from 'vitest';

type Globals = Record<string, unknown>;

/** The NAM worklet as the module loads it: a base class, registerProcessor, and a sampleRate. */
async function load() {
  vi.resetModules(); // the module caches the processor constructor between calls
  const { OfflineNam } = await import('../src/dsp/nam-offline');
  return { OfflineNam };
}

/** A fake nam-worklet: registers a processor that answers init/load and renders `input * gain * scale`. */
function worklet({ loudnessDb = -18, scale = 1, register = true }: { loudnessDb?: number | null; scale?: number; register?: boolean } = {}) {
  return async () => {
    const g = globalThis as Globals;
    if (!register) return; // a worklet that registers nothing
    if (typeof g.AudioWorkletProcessor !== 'function') throw new Error('module did not install the base class');
    const Base = g.AudioWorkletProcessor as new () => {
      port: { onmessage: ((e: { data: Record<string, unknown> }) => void) | null; postMessage(m: unknown): void };
    };
    class Proc extends Base {
      static parameterDescriptors = [{ name: 'inputGain' }];
      constructor() {
        super();
        this.port.onmessage = (e) => {
          const { requestId, type } = e.data;
          if (type === 'init') this.port.postMessage({ requestId, ok: true });
          if (type === 'load-model') this.port.postMessage({ requestId, ok: true, modelInfo: { loudnessDb } });
        };
      }
      process(inputs: Float32Array[][], outputs: Float32Array[][], params: Record<string, Float32Array>) {
        const x = inputs[0][0];
        const y = outputs[0][0];
        for (let i = 0; i < y.length; i++) y[i] = x[i] * params.inputGain[0] * scale;
        return true;
      }
    }
    (g.registerProcessor as (name: string, c: unknown) => void)('nam', Proc);
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  const g = globalThis as Globals;
  delete g.AudioWorkletProcessor;
  delete g.registerProcessor;
  delete g.sampleRate;
});

it('initializes the worklet and loads a model, exposing its loudness', async () => {
  const { OfflineNam } = await load();

  const nam = await OfflineNam.create(worklet({ loudnessDb: -16.5 }), new ArrayBuffer(8));
  expect(nam.loudness).toBeNull();
  await nam.load('{"weights": []}');
  expect(nam.loudness).toBe(-16.5);
});

it('renders whole 128-sample blocks with the input gain', async () => {
  const { OfflineNam } = await load();
  const nam = await OfflineNam.create(worklet(), new ArrayBuffer(8));
  const input = Float32Array.from({ length: 256 }, (_, i) => i / 256);

  const out = nam.render(input, 2);

  expect(out.length).toBe(256);
  expect(Array.from(out.slice(0, 4))).toEqual([0, 2 / 256, 4 / 256, 6 / 256]);
  expect(out[255]).toBeCloseTo((255 / 256) * 2, 6);
});

it('renders a trailing partial block without length drift', async () => {
  const { OfflineNam } = await load();
  const nam = await OfflineNam.create(worklet({ scale: 0.5 }), new ArrayBuffer(8));
  const input = Float32Array.from({ length: 200 }, (_, i) => i / 200);

  const out = nam.render(input, 1);

  expect(out.length).toBe(200);
  expect(out[199]).toBeCloseTo((199 / 200) * 0.5, 6);
});

it('rejects a worklet that registers no processor', async () => {
  const { OfflineNam } = await load();

  await expect(OfflineNam.create(worklet({ register: false }), new ArrayBuffer(8))).rejects.toThrow('did not register');
});
