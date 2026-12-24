import { describe, expect, it } from 'vitest';
import { drawOrder } from '../src/server/scopeCheck/draw.js';
import { groupEstimate, measure, withKnown, type KnownPosts } from '../src/server/scopeCheck/estimate.js';
import { DEFAULT_LIMITS } from '../src/shared/scopeCheck.js';

/**
 * What the posts a check knows to match do to the range of the left-out posts (#146). The search's
 * matches never touch the estimate; they raise the lower end, and the upper end only where the
 * sample was shown to be wrong.
 */

/** A seeded random number from 0 to 1, so that the collections are the same every time. */
function random(seed: number) {
  let state = seed;
  return () => (state = (state * 48271) % 2147483647) / 2147483647;
}

interface Made {
  posts: number;
  truth: number;
  sample: { asked: number; answered: number; matching: number; refused: number };
  known: KnownPosts;
}

/** A left-out group with a known number of matching posts, its random sample and what a search found. */
function made(seed: number, options: { posts: number; truth: number; asked: number; finds: number; wrong: number; places: number }): Made {
  const { posts, truth, asked, finds, wrong, places } = options;
  const next = random(seed);
  const all = Array.from({ length: posts }, (_, i) => ({ postId: i, channelTgId: 'c', msgId: i, matches: i < truth }));
  const found = new Set(all.filter((p) => next() < (p.matches ? finds : wrong)).map((p) => p.postId));
  const sample = drawOrder(all, seed, 'left_out').slice(0, asked);
  const inSample = new Set(sample.map((p) => p.postId));
  const searched = drawOrder(all.filter((p) => found.has(p.postId) && !inSample.has(p.postId)), seed, 'selected').slice(0, places);
  const answered = [...sample, ...searched];
  const rest = sample.filter((p) => !found.has(p.postId));
  const ofFound = answered.filter((p) => found.has(p.postId));
  return {
    posts,
    truth,
    sample: { asked, answered: asked, matching: sample.filter((p) => p.matches).length, refused: 0 },
    known: {
      matching: answered.filter((p) => p.matches).length,
      found: found.size,
      foundMatching: ofFound.filter((p) => p.matches).length,
      foundOpen: found.size - ofFound.length,
      rest: { answered: rest.length, matching: rest.filter((p) => p.matches).length, refused: 0 },
    },
  };
}

const measured = ({ posts, sample, known }: Made, withSearch: boolean) =>
  measure({ selected: { posts: 100, asked: 100, answered: 100, matching: 50, refused: 0 }, leftOut: { posts, ...sample, ...(withSearch ? { known } : {}) } }, DEFAULT_LIMITS);

describe('the range with the posts known to match', () => {
  it('keeps estimate and upper end where the sample’s upper end holds what is known, and raises the lower one', () => {
    let below = 0;
    let above = 0;
    for (let seed = 1; seed <= 400; seed++) {
      const next = random(seed * 7919);
      const posts = 1 + Math.floor(next() * 3000);
      const c = made(seed, { posts, truth: Math.floor(next() ** 3 * posts), asked: Math.floor(next() * Math.min(posts, 800)), finds: next(), wrong: next() * 0.05, places: 100 });
      const without = measured(c, false).leftOut;
      const after = measured(c, true).leftOut;
      expect(after.point).toBe(without.point);
      expect(after.low).toBe(Math.max(without.low, c.known.matching));
      expect(after.low).toBeLessThanOrEqual(after.high);
      expect(after.high).toBeLessThanOrEqual(posts);
      if (c.known.matching <= without.high) {
        below++;
        expect(after.high).toBe(without.high);
        expect(after.missed).toBe(false);
      } else {
        above++;
        expect(after.low).toBe(c.known.matching);
        expect(after.missed).toBe(true);
      }
    }
    // Both cases were there.
    expect(below).toBeGreaterThan(100);
    expect(above).toBeGreaterThan(0);
  }, 60_000);

  it('works out a new upper end from the posts the search didn’t find, where the sample was wrong', () => {
    // 5,500 posts, none in a sample of 1,200, which gives at most 12; the search knows 40 and has 5 more unasked.
    const known = { matching: 40, found: 45, foundMatching: 40, foundOpen: 5, rest: { answered: 1190, matching: 0, refused: 0 } };
    const sample = groupEstimate(5500, 1200, 0);
    expect(sample.high).toBe(12);
    expect(withKnown(5500, sample, known)).toEqual({ low: 40, high: 40 + groupEstimate(5455, 1190, 0).high + 5, missed: true });
  });

  it('holds the truth in at least 85 of 100 for a rare subject that the search finds almost completely', () => {
    let held = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const truth = 5 + (seed % 60);
      const c = made(seed, { posts: 5000, truth, asked: 1200, finds: 0.95, wrong: 0.01, places: 100 });
      const { low, high } = measured(c, true).leftOut;
      if (low <= truth && truth <= high) held++;
    }
    expect(held).toBeGreaterThanOrEqual(170);
  }, 60_000);
});
