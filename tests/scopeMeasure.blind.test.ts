import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseVerdicts, scoreBlind, writeBlind, type KeyEntry } from '../scripts/scopeMeasure/blind.js';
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
