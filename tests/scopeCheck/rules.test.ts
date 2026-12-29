import { describe, expect, it } from 'vitest';
import { groupsOf } from '../../src/server/scopeCheck/groups.js';
import { openShare } from '../../src/server/scopeCheck/judged.js';
import { estimateOfRows } from '../../src/server/scopeCheck/ofRows.js';
import type { GroupablePost, PostRow } from '../../src/server/db/scopeChecks.js';
import { DEFAULT_LIMITS } from '../../src/shared/scopeCheck.js';

/** Rules of a scope check that need no database and no model, one at a time. */

describe('the groups of a selection’s posts', () => {
  const post = (postId: number, prefilterReason: string | null, prefilter: 'keep' | 'drop' = 'drop') => ({ postId, prefilterReason, prefilter, text: 'x', jev: null }) as unknown as GroupablePost;

  it('count copies and posts without text apart, and keep for a search only what another rule dropped', () => {
    const { notSampled, dropped } = groupsOf([post(1, 'duplicate'), post(2, 'near_duplicate'), post(3, 'no_text'), post(4, 'short')]);
    expect(notSampled).toEqual({ total: 4, nearDuplicates: 2, noText: 1, other: 1 });
    expect(dropped.map((p) => p.postId)).toEqual([4]);
  });
});

describe('the part of a band’s “yes” that nobody judged', () => {
  it('is that of the whole group where the model said no yes and a person added one', () => {
    const none = { read: 5, confirmed: 0, judged: { of: 0, change: 1 } };
    const group = { bands: [none, { read: 10, confirmed: 4, judged: { of: 2, change: 0 } }] };
    // Of the group's 4 yes a person judged 2.
    expect(openShare(group)(none)).toBe(0.5);
  });
});

describe('the estimate from a check’s posts', () => {
  const row = (postId: number, stratum: 'selected' | 'left_out', probability: number): PostRow => ({ postId, stratum, place: postId, probability, failure: null, reader: null, judged: null });
  const rows = (n: number, stratum: 'selected' | 'left_out', probability: number, from: number) => Array.from({ length: n }, (_, i) => row(from + i, stratum, probability));
  // Every left-out post is in the sample: nothing is known beside it but what a person says.
  const estimate = (all: PostRow[], leftOut = 40) => estimateOfRows(all, { groups: { selected: 40, leftOut }, selectedSize: 40, leftOutSize: 40, found: [], again: false }, DEFAULT_LIMITS, 500).estimate;
  const read = (all: PostRow[], yes: number) => all.map((r, i) => ({ ...r, reader: i < yes }));

  it('ends the range of the left-out posts at what a person says matters, less one slip of theirs', () => {
    const left = rows(40, 'left_out', 0.01, 100).map((r, i) => (i < 6 ? { ...r, judged: true } : r));
    expect(estimate([...rows(40, 'selected', 0.9, 1), ...left]).leftOut.low).toBe(5);
  });

  it('is still a result where the second model called no left-out post matching and a person did', () => {
    const left = read(rows(40, 'left_out', 0.6, 100), 0).map((r, i) => (i < 3 ? { ...r, judged: true } : r));
    // 40 of about 43 matching posts are in the selection.
    expect(estimate([...read(rows(40, 'selected', 0.9, 1), 40), ...left]).results).toEqual(['fits']);
  });

  it('takes a “Matters” on a selected post for none of the left-out ones', () => {
    const selected = rows(40, 'selected', 0.9, 1).map((r, i) => (i < 6 ? { ...r, judged: true } : r));
    expect(estimate([...selected, ...rows(40, 'left_out', 0.01, 100)]).leftOut.low).toBe(0);
  });

  const both = () => [...read(rows(40, 'selected', 0.9, 1), 20), ...read(rows(40, 'left_out', 0.6, 100), 20)];
  const dismiss = (all: PostRow[], stratum: PostRow['stratum'], n: number) => all.map((r, i) => (r.stratum === stratum && i % 40 < n ? { ...r, judged: false } : r));

  it('does not lower the share because a left-out post was dismissed', () => {
    expect(estimate(dismiss(both(), 'left_out', 15)).share!.low).toBeGreaterThanOrEqual(estimate(both()).share!.low);
  });

  it('lowers the share when selected posts are dismissed', () => {
    const clear = [...read(rows(40, 'selected', 0.9, 1), 40), ...read(rows(40, 'left_out', 0.01, 100), 1)];
    expect(estimate(dismiss(clear, 'selected', 15)).share!.low).toBeLessThan(estimate(clear).share!.low);
  });

  it('allows for a slip about a sampled post in its whole band', () => {
    expect(estimate(dismiss(both(), 'left_out', 10), 4000).leftOut.high).toBeGreaterThan(1630);
  });
});
