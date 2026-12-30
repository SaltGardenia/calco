import { afterEach, expect, it, vi } from 'vitest';
import { distinct, searchSongs } from '../src/search';

const track = (trackName: string, artistName: string, year: string) => ({ trackName, artistName, releaseDate: `${year}-01-01T00:00:00Z`, trackViewUrl: 'https://music.apple.com/x' });

it('lists each song once, keeps live versions apart and finds the first year', () => {
  const out = distinct([
    track('De Música Ligera (Remasterizado)', 'Soda Stereo', '2007'),
    track('De Música Ligera', 'Soda Stereo', '1990'),
    track('De Música Ligera (En Vivo)', 'Soda Stereo', '1997'),
    { artistName: 'No title' },
  ]);
  expect(out.map((f) => [f.title, f.year])).toEqual([['De Música Ligera', '1990'], ['De Música Ligera (En Vivo)', '1997']]);
});

afterEach(() => vi.unstubAllGlobals());

it('rejects when the catalogue answers with an error, so the finder can explain it instead of showing nothing', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 503 }));
  await expect(searchSongs('soda stereo')).rejects.toThrow('search 503');
});

it('rejects when the catalogue cannot be reached', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
  await expect(searchSongs('soda stereo')).rejects.toThrow('Failed to fetch');
});
