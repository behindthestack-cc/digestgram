import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { handOfBand, parseVerdicts, pickLow, questionWords, scoreBlind, unjudged, writeBlind, writeBlindLow, type KeyEntry, type LowEntry } from '../scripts/scopeMeasure/blind.js';
import type { GroupablePost } from '../src/server/db/scopeChecks.js';

const post = (postId: number) => [postId, { postId, channel: 'Harbour news', text: `Statement ${postId}` } as GroupablePost] as const;

describe('the posts a person judges blind', () => {
  it('shows number, channel and text and nothing else, keeps the key apart and never writes over verdicts', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'blind-'));
    const probabilities = new Map([[41, 0.91], [42, 0.01]]);
    writeBlind(dir, [42, 41], new Map([post(41), post(42)]), probabilities, new Map([[41, true]]));
    expect(fs.readFileSync(path.join(dir, 'posts.txt'), 'utf8')).toBe('### 1\nChannel: Harbour news\n\nStatement 42\n\n### 2\nChannel: Harbour news\n\nStatement 41\n');
    const key = JSON.parse(fs.readFileSync(path.join(dir, 'key.json'), 'utf8')) as KeyEntry[];
    expect(key[1]).toEqual({ number: 2, postId: 41, band: '0.5 and up', jev: 0.91, reader: true });
    fs.writeFileSync(path.join(dir, 'verdicts.txt'), '1 no\n2 yes\n');
    writeBlind(dir, [42, 41], new Map([post(41), post(42)]), probabilities, new Map());
    expect(fs.readFileSync(path.join(dir, 'verdicts.txt'), 'utf8')).toBe('1 no\n2 yes\n');
  });

  it('weighs each band’s share by how many posts of the collection stand in it', () => {
    const probabilities = new Map<number, number>([...Array.from({ length: 10 }, (_, i) => [i, 0.9] as const), ...Array.from({ length: 1000 }, (_, i) => [100 + i, 0.01] as const)]);
    const key: KeyEntry[] = [
      { number: 1, postId: 0, band: '0.5 and up', jev: 0.9, reader: true },
      { number: 2, postId: 1, band: '0.5 and up', jev: 0.9, reader: false },
      { number: 3, postId: 100, band: 'under 0.05', jev: 0.01, reader: null },
      { number: 4, postId: 101, band: 'under 0.05', jev: 0.01, reader: null },
    ];
    const score = scoreBlind(key, parseVerdicts('1 yes\n2 no\n3 unsure\n4 no\nnonsense'), probabilities);
    expect(score.rows.map((r) => [r.band, r.of, r.person, r.jevAgrees, r.readerAgrees])).toEqual([
      ['0.5 and up', 10, 0.5, 1, 2],
      ['under 0.05', 1000, 0.25, 1, 0],
    ]);
    expect(score).toMatchObject({ person: 255, jev: 10, reader: 5, missing: 0 });
  });
});

describe('a list that a person filled in', () => {
  it('names the numbers that have no verdict to read, a mistyped one too', () => {
    expect(unjudged([{ number: 1 }, { number: 2 }, { number: 3 }, { number: 4 }], parseVerdicts('1 yes\n2 ?\n3 ye\n'))).toEqual([2, 3, 4]);
  });
});

describe('the list of posts under 0.05 that the word search found', () => {
  const ids = (from: number, n: number) => Array.from({ length: n }, (_, i) => from + i);

  it('mixes at most 120 found ones with 20 the search did not find and leaves out the blind posts', () => {
    const list = pickLow(ids(0, 1000), ids(0, 300), new Set([0, 1, 500]), 68);
    expect(list.foundInBand).toBe(300);
    expect(list.entries).toHaveLength(140);
    expect(list.entries.filter((e) => e.found)).toHaveLength(120);
    expect(list.entries.every((e) => e.found === e.postId < 300 && ![0, 1, 500].includes(e.postId))).toBe(true);
    expect(list.entries.map((e) => e.number)).toEqual(ids(1, 140));
    expect(list.entries.slice(0, 20).every((e) => e.found)).toBe(false);
    expect(pickLow(ids(0, 100), ids(0, 30), new Set(), 68).entries).toHaveLength(50);
  });

  it('shows number, post id and text and nothing else, with what the search found in the head', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'blind-low-'));
    writeBlindLow(dir, { foundInBand: 7, entries: [{ number: 1, postId: 42, found: true }] }, new Map([post(42)]));
    expect(fs.readFileSync(path.join(dir, 'posts.txt'), 'utf8')).toBe('The search found 7 posts of this band.\n\n### 1\nPost 42\n\nStatement 42\n');
    expect(fs.readFileSync(path.join(dir, 'verdicts.txt'), 'utf8')).toBe('1 ?\n');
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'key.json'), 'utf8'))).toEqual({ foundInBand: 7, entries: [{ number: 1, postId: 42, found: true }] });
  });

  it('takes the words of the question and those stored, each once', () => {
    expect(questionWords('What do they say about the harbour wall?', ['wall', 'quay'])).toEqual(['What', 'they', 'say', 'about', 'the', 'harbour', 'wall', 'quay']);
  });

  it('counts the person’s matches of the band, scales them to all hits and names the unsure ones', () => {
    const entries: LowEntry[] = [...ids(1, 120).map((n) => ({ number: n, postId: n, found: true })), { number: 121, postId: 900, found: false }];
    const verdicts = parseVerdicts('1 yes\n2 yes\n3 unsure\n121 yes');
    const blind: KeyEntry[] = [
      { number: 1, postId: 800, band: 'under 0.05', jev: 0.01, reader: false },
      { number: 2, postId: 801, band: '0.5 and up', jev: 0.9, reader: true },
    ];
    expect(handOfBand({ foundInBand: 360, entries }, verdicts, blind, parseVerdicts('1 yes\n2 yes'))).toEqual({
      matches: [1, 2, 900, 800],
      unsure: 1,
      foundInBand: 360,
      listedFound: 120,
      countedFound: 2,
      scaledFound: 6,
    });
  });
});
