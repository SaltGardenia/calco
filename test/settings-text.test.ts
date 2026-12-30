import { expect, it } from 'vitest';
import { rigSettingsText, type RigLabelKey } from '../src/settings-text';

const label = (key: RigLabelKey) => key;
const formatDb = (v: number) => v.toFixed(1);
const base = { title: 'Entre Dos Tierras', amp: 'JCM 800 (NAM A2)', cab: 'Greenback', label, formatDb };

it('signs positive and negative values, and no plus on zero', () => {
  const text = rigSettingsText({
    ...base,
    settings: { gain: 3.5, eq: [0, -2, 0.5, 0, 9], reverb: 0.2, delay: 0, time: 0.4 },
  });
  expect(text).toContain('drive: +3.5 dB');
  expect(text).toContain('bass: 0.0 dB (120 Hz)');
  expect(text).toContain('lowmid: -2.0 dB (350 Hz)');
  expect(text).toContain('mid: +0.5 dB (900 Hz)');
  expect(text).toContain('presence: +9.0 dB (4.5 kHz)');
});

it('keeps the delay line only while a delay is used', () => {
  const without = rigSettingsText({
    ...base,
    settings: { gain: 0, eq: [0, 0, 0, 0, 0], reverb: 0.2, delay: 0, time: 0.4 },
  });
  expect(without).not.toContain('delay:');

  const withDelay = rigSettingsText({
    ...base,
    settings: { gain: 0, eq: [0, 0, 0, 0, 0], reverb: 0.2, delay: 0.35, time: 0.412 },
  });
  expect(withDelay).toContain('delay: 35%, 412 ms');
});

it('rounds the reverb to whole percent and passes the cab name through', () => {
  const text = rigSettingsText({
    ...base,
    cab: 'no cab',
    settings: { gain: 0, eq: [0, 0, 0, 0, 0], reverb: 0.205, delay: 0, time: 0.4 },
  });
  expect(text).toContain('cab: no cab');
  expect(text).toContain('reverb: 21%');
});

it('keeps the exported lines and their order', () => {
  const text = rigSettingsText({
    ...base,
    settings: { gain: 1, eq: [1, 2, 3, 4, 5], reverb: 0.1, delay: 0.2, time: 0.3 },
  });
  expect(text.split('\n')).toEqual([
    'Entre Dos Tierras',
    'JCM 800 (NAM A2)',
    'cab: Greenback',
    'drive: +1.0 dB',
    'bass: +1.0 dB (120 Hz)',
    'lowmid: +2.0 dB (350 Hz)',
    'mid: +3.0 dB (900 Hz)',
    'treble: +4.0 dB (2.4 kHz)',
    'presence: +5.0 dB (4.5 kHz)',
    'reverb: 10%',
    'delay: 20%, 300 ms',
  ]);
});
