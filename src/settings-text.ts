/**
 * The rig summary that "Copy settings" puts on the clipboard and the exported zip writes into its text file.
 *
 * Kept apart from the store so the formatting can be tested without a browser: `store.ts` needs
 * `localStorage`, the audio player and the DOM, this file needs nothing.
 */
export type RigLabelKey = 'cab' | 'drive' | 'bass' | 'lowmid' | 'mid' | 'treble' | 'presence' | 'reverb' | 'delay';

export interface RigTextSettings {
  gain: number;
  eq: readonly number[];
  reverb: number;
  delay: number;
  time: number;
}

export interface RigTextInput {
  title: string;
  amp: string;
  cab: string;
  settings: RigTextSettings;
  label: (key: RigLabelKey) => string;
  formatDb: (value: number) => string;
}

const BANDS: [RigLabelKey, string][] = [
  ['bass', '120 Hz'],
  ['lowmid', '350 Hz'],
  ['mid', '900 Hz'],
  ['treble', '2.4 kHz'],
  ['presence', '4.5 kHz'],
];

export function rigSettingsText({ title, amp, cab, settings: s, label, formatDb }: RigTextInput): string {
  const line = (key: RigLabelKey, value: number) => `${label(key)}: ${value > 0 ? '+' : ''}${formatDb(value)} dB`;
  return [
    title,
    amp,
    `${label('cab')}: ${cab}`,
    line('drive', s.gain),
    ...BANDS.map(([key, hz], i) => `${line(key, s.eq[i])} (${hz})`),
    `${label('reverb')}: ${Math.round(s.reverb * 100)}%`,
    ...(s.delay > 0 ? [`${label('delay')}: ${Math.round(s.delay * 100)}%, ${Math.round(s.time * 1000)} ms`] : []),
  ].join('\n');
}
