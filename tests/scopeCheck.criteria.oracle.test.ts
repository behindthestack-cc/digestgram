import { afterEach, describe, expect, it, vi } from 'vitest';
import { BANDS, estimateStages } from '../src/server/scopeCheck/secondStage.js';
import { DEFAULT_LIMITS, MATCHES_FROM } from '../src/shared/scopeCheck.js';
import { FAR, madeGroup, NEAR, randomFrom, REAL_LEFT, seen, type MadePost, type Reader } from './helpers/madeUpChecks.js';

/**
 * The oracle for the check of a digest (#148): a whole made-up collection that Jev judged by the
 * selection's own criteria. Jev's answer decides which group a post is in, every post is in the first
 * stage, and the second model reads 200 of them. The truth is known.
 */

const CHECKS = 100;
const DRAWS = 400;
const BUDGET = 200;
/** How the relevant posts stood by Jev's probability when it was measured with projects' own criteria. */
const OWN = [0, 2, 7, 5, 12, 19, 132];

vi.setConfig({ testTimeout: 120_000 });
// The checks compute without a break: between tests the worker gets to answer the runner.
afterEach(() => new Promise<void>((resolve) => setImmediate(resolve)));

/** `dropped`: how many of the posts Jev calls relevant the other thresholds leave out all the same. */
function run(posts: number, other: number[], dropped: number, reader: Reader, budget: number | null) {
  const random = randomFrom(11);
  const share = { held: 0, truth: 0 };
  let wrongFits = 0;
  for (let i = 0; i < CHECKS; i++) {
    const groups: [MadePost[], MadePost[]] = [[], []];
    for (const post of madeGroup({ posts, matching: posts / 5, other, like: OWN }, reader, random)) groups[BANDS[post.band]! >= MATCHES_FROM && random() >= dropped ? 0 : 1].push(post);
    const m = estimateStages(...seen(groups, [posts, posts], budget), DEFAULT_LIMITS, DRAWS, undefined, { byJev: true });
    const truth = groups[0].filter((p) => p.truth).length / (posts / 5);
    share.truth += truth / CHECKS;
    share.held += Number(m.share !== null && m.share.low <= truth && truth <= m.share.high);
    wrongFits += Number(m.results.length === 1 && m.results[0] === 'fits' && truth < DEFAULT_LIMITS.fitsShare);
  }
  return { ...share, wrongFits };
}

describe('the check of a selection’s own criteria', () => {
  const rows = [150, 1500, 10_000].flatMap((posts) => [0.1, 0.2, 0.5].flatMap((dropped) => (['right', 'measured'] as const).map((reader) => ({ posts, dropped, reader }))));
  it.each(rows)('holds the true share: $posts posts, $dropped of the matching ones dropped, a reader as $reader', ({ posts, dropped, reader }) => {
    for (const other of [REAL_LEFT, FAR, NEAR]) {
      const got = run(posts, other, dropped, reader, BUDGET);
      expect(got.held, `true share ${got.truth}`).toBeGreaterThanOrEqual(90);
      expect(got.wrongFits).toBeLessThanOrEqual(5);
    }
  });

  it.each([150, 1500, 10_000])('holds it without a second model: %i posts', (posts) => {
    const got = run(posts, NEAR, 0.2, 'right', null);
    expect(got.held).toBeGreaterThanOrEqual(90);
    expect(got.wrongFits).toBeLessThanOrEqual(5);
  });
});
