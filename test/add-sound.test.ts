import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { fromHash, slug, toHash, type Sound } from '../src/share';

const repo = process.cwd();
const realLibrary = readFileSync(join(repo, 'public', 'sounds.json'), 'utf8');
const workspaces: string[] = [];

/** A temporary copy of what the script reads — itself, `src/` for the link parser, `public/sounds.json` for the
 * library — so a test never touches the real one. */
function workspace(library: unknown[]): string {
  const root = mkdtempSync(join(tmpdir(), 'calco-sound-'));
  workspaces.push(root);
  cpSync(join(repo, 'scripts', 'add-sound.ts'), join(root, 'scripts', 'add-sound.ts'));
  cpSync(join(repo, 'src'), join(root, 'src'), { recursive: true });
  mkdirSync(join(root, 'public'), { recursive: true });
  writeFileSync(join(root, 'public', 'sounds.json'), `${JSON.stringify(library, null, 1)}\n`);
  return root;
}

afterEach(() => {
  for (const root of workspaces.splice(0)) rmSync(root, { recursive: true, force: true });
  // The copy is only a courtesy: fail loudly if the real library ever changed.
  expect(readFileSync(join(repo, 'public', 'sounds.json'), 'utf8')).toBe(realLibrary);
});

const sound: Sound = {
  song: 'Back in Black',
  amp: 'jcm800',
  cab: 'celestion',
  gain: 4,
  eq: [2, -2, 1, 2, 0],
  reverb: 0.1,
  delay: 0.2,
  time: 0.4,
};
const link = `https://leofdezzz.github.io/calco/${toHash(sound)}`;
const entry = (song: string, id: string, by = 'someone') => ({ id, by, song, amp: 'jcm800', cab: 'celestion', gain: 0, eq: [0, 0, 0, 0, 0], reverb: 0, delay: 0, time: 0.4 });

function run(root: string, issueBody: string) {
  return spawnSync(process.execPath, ['scripts/add-sound.ts'], {
    cwd: root,
    env: { ...process.env, ISSUE_BODY: issueBody, ISSUE_USER: 'octocat' },
    encoding: 'utf8',
  });
}

function library(root: string): { id: string; song: string; by: string }[] {
  return JSON.parse(readFileSync(join(root, 'public', 'sounds.json'), 'utf8'));
}

it('adds the sound whose link is inside an issue body', () => {
  const root = workspace([entry('Calco demo', 'calco-demo', 'leofdezzz')]);

  const result = run(root, `Here is my sound, hope you like it:\n\n${link}\n`);

  expect(result.status).toBe(0);
  expect(result.stdout.trim()).toBe(`added ${slug(sound.song)}`);
  const added = library(root).find((x) => x.id === slug(sound.song));
  expect(added).toEqual({ id: slug(sound.song), by: 'octocat', ...fromHash(toHash(sound)) });
});

it('gives a repeated title the next free id', () => {
  const root = workspace([entry('Another song', slug(sound.song))]);

  expect(run(root, link).status).toBe(0);

  const ids = library(root).map((x) => x.id);
  expect(ids).toContain(`${slug(sound.song)}-2`);
  expect(ids.filter((id) => id === slug(sound.song))).toHaveLength(1);
});

it('keeps the library sorted by song title', () => {
  const root = workspace([entry('Zebra', 'zebra'), entry('Apple', 'apple')]);

  expect(run(root, link).status).toBe(0);

  const songs = library(root).map((x) => x.song);
  expect(songs).toEqual([...songs].sort((a, b) => a.localeCompare(b)));
  expect(songs).toContain(sound.song);
});

it('refuses a link whose amp is unknown and leaves the library unchanged', () => {
  const root = workspace([entry('Calco demo', 'calco-demo')]);
  const before = readFileSync(join(root, 'public', 'sounds.json'), 'utf8');
  const broken = `https://leofdezzz.github.io/calco/#${new URLSearchParams({ song: 'X', amp: 'no-such-amp', cab: 'celestion' })}`;

  const result = run(root, `my sound: ${broken}`);

  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain('no working Calco link');
  expect(readFileSync(join(root, 'public', 'sounds.json'), 'utf8')).toBe(before);
});

it('refuses an issue without a link and leaves the library unchanged', () => {
  const root = workspace([entry('Calco demo', 'calco-demo')]);
  const before = readFileSync(join(root, 'public', 'sounds.json'), 'utf8');

  const result = run(root, 'Sounds great, thanks!');

  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain('no working Calco link');
  expect(readFileSync(join(root, 'public', 'sounds.json'), 'utf8')).toBe(before);
});
