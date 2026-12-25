import { describe, expect, it } from 'vitest';
import type { PostRow } from '../src/server/db/scopeChecks.js';
import { choosePosts, readingUsd, type Readable } from '../src/server/scopeCheck/reading.js';
import { bandOf } from '../src/server/scopeCheck/secondStage.js';

/** What the reading of a scope check is expected to cost, and in which order it reads (#147). */

/** DeepSeek's listed price per million tokens on the day of the real try: that of its cheapest provider. */
const LISTED = { prompt: 0.02, completion: 0.1 };

describe('the estimate of a reading', () => {
  // The real try on the owner's machine: 110 posts in 11 requests, 41,642 tokens in, 0.0084 USD paid.
  it('is near what such a reading was billed, not what the listed price says', () => {
    const posts = Array.from({ length: 110 }, () => ({ channel: 'Alpha', text: 'harbour wall '.repeat(105) }));
    const usd = readingUsd(posts, 'Would this post help to answer the question “Who speaks about the wall?”?', LISTED, 10, 'low');
    expect(usd).toBeGreaterThan(0.0076);
    expect(usd).toBeLessThan(0.0095);
  });

  it('stays on the dear side for an effort nobody measured', () => {
    const posts = [{ channel: 'Alpha', text: 'harbour wall' }];
    expect(readingUsd(posts, 'q?', LISTED, 10, 'high')).toBeGreaterThan(readingUsd(posts, 'q?', LISTED, 10, 'low') * 2);
  });
});

describe('the order posts are read in', () => {
  // Every group and band has posts, some few and some many.
  const sizes: [string, number, number][] = [];
  for (const group of ['selected', 'left_out'] as const) for (const [p, n] of [[0.02, 40], [0.1, 30], [0.2, 25], [0.4, 3], [0.55, 12], [0.7, 1], [0.9, 30]] as const) sizes.push([group, p, n]);
  const rows: PostRow[] = sizes.flatMap(([group, p, n]) => Array.from({ length: n }, () => ({ group, p }))).map(
    ({ group, p }, i): PostRow => ({ postId: i + 1, stratum: group as PostRow['stratum'], place: i, probability: p, failure: null, reader: null }),
  );
  const byId = new Map(rows.map((r) => [r.postId, { channel: 'Alpha', text: 'harbour wall' }]));
  const check: Readable = { seed: 5, postQuestion: 'q?', groups: { selected: 500, leftOut: 900 }, selectedSize: 141, leftOutSize: 141 };
  const chosen = choosePosts(check, rows, byId, { budgetUsd: 1, price: LISTED, perRequest: 10, effort: 'low' }).rows;
  const cell = (r: PostRow) => `${r.stratum} ${bandOf(r.probability!)}`;

  it('takes from every group and band in turn, so that a reading that stops has read them evenly', () => {
    const all = new Map<string, number>();
    for (const r of chosen) all.set(cell(r), (all.get(cell(r)) ?? 0) + 1);
    expect(all.size).toBe(14);
    for (let end = 10; end < chosen.length + 10; end += 10) {
      const read = new Map([...all.keys()].map((k) => [k, 0]));
      for (const r of chosen.slice(0, end)) read.set(cell(r), read.get(cell(r))! + 1);
      const open = [...read].filter(([k, n]) => n < all.get(k)!).map(([, n]) => n);
      // No band that still has posts to read is more than one behind another.
      if (open.length > 0) expect(Math.max(...read.values()) - Math.min(...open)).toBeLessThanOrEqual(1);
    }
    // Each request is mixed.
    expect(new Set(chosen.slice(0, 10).map((r) => r.stratum)).size).toBe(2);
  });
});
