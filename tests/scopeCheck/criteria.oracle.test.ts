import { afterEach, describe, expect, it, vi } from 'vitest';
import { BANDS, estimateStages, randoms, READER_FACTOR, READER_FALSE_YES, READER_MISSES } from '../../src/server/scopeCheck/secondStage.js';
import { DEFAULT_LIMITS, MATCHES_FROM } from '../../src/shared/scopeCheck.js';
import { bandedGroup, FAR, madeGroup, MEASURED_READER, NEAR, randomFrom, REAL_LEFT, seen, type MadePost, type Reader } from '../helpers/madeUpChecks.js';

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

/**
 * A digest as large and as spread over Jev's bands as the one measured (#151): 1,015 of 5,496 selected,
 * 200 read. The second model's rates are those of one more question, drawn from the spread between the
 * measured ones, or those of the other made-up checks. No seed from 501 on was used to find the rates.
 */
describe('a digest like the one measured', () => {
  const SELECTED = [0, 0, 0, 0, 355, 462, 198];
  const LEFT = [1243, 1050, 1117, 873, 196, 2, 0];
  /** How the matching posts of each group stand in the bands. */
  const LIKE_SELECTED = [0, 0, 0, 0, 0.25, 0.45, 0.3];
  const LIKE_LEFT = [0, 0.1, 0.25, 0.35, 0.28, 0.02, 0];
  const KEPT = 460;

  /** The rates of one question, as the estimate takes them to differ from one to the next. */
  function drawn(seed: number): { finds: number[]; falsely: number[] } {
    const random = randoms(seed);
    const factor = ({ level, spread }: { level: number; spread: number }) => level * Math.exp(spread * random.normal());
    const [wrong, missed] = [factor(READER_FACTOR.falseYes), factor(READER_FACTOR.misses)];
    const falsely = READER_FALSE_YES.map(([yes, of]) => Math.min(0.95, wrong * random.beta(yes + 0.5, of - yes + 0.5)));
    const finds = READER_MISSES.map(([no, of]) => {
      const rate = Math.min(0.99, random.beta(no + 0.5, of - no + 0.5));
      return 1 / (1 + (missed * rate) / (1 - rate));
    });
    return { finds, falsely };
  }

  it.each(['drawn', 'measured'].flatMap((reader) => [0.6, 0.8, 0.95].map((share) => ({ reader, share }))))('holds the true share $share with a second model’s rates $reader', ({ reader, share }) => {
    let held = 0;
    let wrongFits = 0;
    for (let seed = 501; seed < 501 + CHECKS; seed++) {
      const random = randomFrom(seed * 7919 + share * 1000);
      const { finds, falsely } = reader === 'drawn' ? drawn(seed * 31 + share * 100) : MEASURED_READER;
      const groups: [MadePost[], MadePost[]] = [
        bandedGroup(SELECTED, KEPT, LIKE_SELECTED, finds, falsely, random),
        bandedGroup(LEFT, (KEPT * (1 - share)) / share, LIKE_LEFT, finds, falsely, random),
      ];
      const [selected, left] = groups.map((g) => g.filter((p) => p.truth).length) as [number, number];
      const truth = selected / (selected + left);
      const m = estimateStages(...seen(groups, [9999, 9999], 200), DEFAULT_LIMITS, 1000, undefined, { byJev: true });
      held += Number(m.share !== null && m.share.low <= truth && truth <= m.share.high);
      wrongFits += Number(m.results.join() === 'fits' && truth < DEFAULT_LIMITS.fitsShare);
    }
    expect(held).toBeGreaterThanOrEqual(90);
    expect(wrongFits).toBeLessThanOrEqual(5);
  });
});
