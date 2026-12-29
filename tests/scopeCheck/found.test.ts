import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_LIMITS } from '../../src/shared/scopeCheck.js';
import type { PostRow } from '../../src/server/db/scopeChecks.js';

/** What a scope check found to match, from the rows of its posts alone. */

let stored: PostRow[] = [];
vi.mock('../../src/server/db/scopeChecks.js', async (original) => ({ ...(await original<object>()), checkPosts: () => stored, drawnBefore: () => false }));

const { foundPosts } = await import('../../src/server/scopeCheck/found.js');
const { knownPosts, newMatches, searched } = await import('../../src/server/scopeCheck/search.js');
const { countsOf, measurementOf } = await import('../../src/server/scopeCheck/view.js');

let ids = 0;
const row = (stratum: PostRow['stratum'], probability: number, over: Partial<PostRow> = {}): PostRow => {
  ids++;
  return { postId: ids, stratum, place: ids, probability, failure: null, reader: null, judged: null, ...over };
};

describe('the posts found to match', () => {
  it('stand each for as many posts as the draw, or the part of a band the second model read, lets them', () => {
    const [yes, no, unread1, unread2, judged] = [
      row('selected', 0.6, { reader: true }),
      row('selected', 0.6, { reader: false }),
      row('selected', 0.6),
      row('selected', 0.6),
      row('selected', 0.6, { judged: true }),
    ];
    const [other, alsoOther, searchedFor] = [row('left_out', 0.9), row('left_out', 0.9), row('left_out', 0.9, { place: null })];
    stored = [yes, no, unread1, unread2, judged, other, alsoOther, searchedFor];
    const found = foundPosts({ id: 'check', groups: { selected: 50, leftOut: 400 } } as never);
    expect(found.map((f) => [f.postId, f.group, f.how, f.stands])).toEqual([
      [yes.postId, 'selected', 'draw', 25],
      [unread1.postId, 'selected', 'draw', 0],
      [unread2.postId, 'selected', 'draw', 0],
      [judged.postId, 'selected', 'draw', 1],
      [other.postId, 'left_out', 'draw', 200],
      [alsoOther.postId, 'left_out', 'draw', 200],
      [searchedFor.postId, 'left_out', 'search', 1],
    ]);
  });
});

describe('what is known of the left-out posts', () => {
  it('counts as the rest of the sample only the answered posts the search did not find', () => {
    const rows = [row('left_out', 0.9), row('left_out', 0.1), row('left_out', 0.9, { place: null }), row('left_out', 0.9, { probability: null, failure: 'jev_refusal' }), row('left_out', 0.9, { probability: null, failure: 'jev_error' })];
    expect(knownPosts(rows, []).rest).toEqual({ answered: 2, matching: 1, refused: 1 });
  });

  it('holds what the second model confirmed for sure, where no person judged it', () => {
    const rows = Array.from({ length: 40 }, () => row('left_out', 0.4, { reader: true }));
    expect(knownPosts(rows, []).surely).toBeGreaterThan(30);
  });
});

describe('the matches a check asks about', () => {
  const posts = (ids: number[]) => ids.map((postId) => ({ postId, channelTgId: '1', msgId: postId }));
  const groups = (selected: number[], leftOut: number[]) => ({ selected: posts(selected), leftOut: posts(leftOut), dropped: [], notSampled: { total: 0, nearDuplicates: 0, noText: 0, other: 0 } }) as never;

  it('are no more than there are places', () => {
    expect(newMatches([[1, 2, 3], [4, 5, 6]], 7, groups([], [1, 2, 3, 4, 5, 6]), new Set(), 3)).toHaveLength(3);
  });

  it('are of a word in up to a fifth of the posts, and of no more common one', () => {
    const { counts } = searched('collection', groups([1, 2], [3, 4, 5, 6, 7, 8, 9, 10]), ['quay', 'mole'], [], [], [[1, 2], [1, 2, 3]]);
    expect(counts.map((c) => c.tooCommon)).toEqual([false, true]);
  });
});

describe('the numbers of a check’s view', () => {
  // 30 sampled of each group, no left-out one matching, and 40 matches that the search found outside the sample.
  const rows = () => [...Array.from({ length: 30 }, () => row('selected', 0.9)), ...Array.from({ length: 30 }, () => row('left_out', 0.01)), ...Array.from({ length: 40 }, () => row('left_out', 0.9, { place: null }))];
  const check = (found: number[]) => ({ id: 'check', result: null, search: JSON.stringify({ found }), groups: { selected: 30, leftOut: 100 }, selectedSize: 30, leftOutSize: 30, limits: DEFAULT_LIMITS }) as never;

  it('knows what the search found, while the check runs and when its result is worked out', () => {
    stored = rows();
    const found = stored.filter((r) => r.place === null).map((r) => r.postId);
    expect(countsOf(check(found), stored).known.found).toBe(40);
    // What the search found is no part of the random rest of the sample.
    expect(measurementOf(check(found)).leftOut.high).toBeGreaterThan(measurementOf(check([])).leftOut.high);
  });
});
