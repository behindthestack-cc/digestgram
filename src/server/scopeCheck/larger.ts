// The larger sample that would probably decide an undecided check, with the reading of that size in
// it (#147). What a larger sample could find is simulated from what was seen: the bands of the further
// posts and the reader's answers. A size is offered only when at least two thirds of the likely
// outcomes would decide.

import { setImmediate } from 'node:timers/promises';
import type { ScopeLimits } from '../../shared/scopeCheck.js';
import { withKnown, type KnownPosts } from './estimate.js';
import { BANDS, estimateStages, planReading, randoms, type StageGroup } from './secondStage.js';

/** From this part of the left-out posts on all of them are offered: the few more cost little. */
const NEARLY_ALL = 0.8;
const PROBABLY = 2 / 3;
const OUTCOMES = 15;
const DRAWS = 300;
const SEED = 147;

export interface SampleSizes {
  selected: number;
  leftOut: number;
}

type Random = ReturnType<typeof randoms>;

/** What a group could look like once `size` of its posts are asked, before the further ones are read. */
function further(g: StageGroup, size: number, random: Random): StageGroup {
  const answered = g.bands.reduce((n, b) => n + b.answered, 0);
  let more = Math.max(0, size - Math.max(g.asked, answered));
  const weights = g.bands.map((b) => random.gamma(b.answered + 0.1));
  let left = weights.reduce((a, b) => a + b, 0);
  const bands = g.bands.map((b, h) => {
    const taken = more === 0 ? 0 : h === g.bands.length - 1 ? more : random.binomial(more, Math.min(1, weights[h]! / left));
    left -= weights[h]!;
    more -= taken;
    return { ...b, answered: b.answered + taken };
  });
  return { ...g, asked: Math.max(g.asked, size), bands };
}

/** The reader's answers for what the plan would still read, at a rate drawn from what it read. */
function readFurther(groups: [StageGroup, StageGroup], budget: number, random: Random): void {
  const known = groups.map((g) => g.bands.map((b) => b.read));
  const plan = planReading(groups[0], groups[1], Math.max(0, budget - known.flat().reduce((a, b) => a + b, 0)), known);
  groups.forEach((g, i) =>
    g.bands.forEach((band, h) => {
      const more = Math.max(0, Math.min(band.answered, plan[i]![h]!) - band.read);
      if (more === 0) return;
      const prior = BANDS[h]! >= 0.15 ? 0.5 : 0.1;
      const rate = random.beta(band.confirmed + prior, band.read - band.confirmed + 1 - prior);
      band.confirmed += random.binomial(more, rate);
      band.read += more;
    }),
  );
}

/** Lets other requests have their turn between two simulated checks. */
export async function largerSample(
  counts: { selected: StageGroup; leftOut: StageGroup; known?: KnownPosts; again?: boolean },
  limits: ScopeLimits,
  budget: number,
): Promise<(SampleSizes & { all: boolean }) | null> {
  const { selected, leftOut, known, again } = counts;
  const now = estimateStages(selected, leftOut, limits, undefined, known, { again });
  if (now.state === 'not_measured' || now.results.length === 1) return null;
  // Whether it is read at all says whether the reader is part of the next one.
  const reads = budget > 0 && [...selected.bands, ...leftOut.bands].some((b) => b.read > 0);
  let size = Math.max(leftOut.asked, 1);
  for (;;) {
    size = Math.ceil(size * 1.3);
    const all = size >= NEARLY_ALL * leftOut.posts;
    const own = all ? selected.posts : Math.min(selected.posts, Math.max(selected.asked, Math.ceil(size / 3)));
    const other = all ? leftOut.posts : size;
    const random = randoms(SEED);
    let decided = 0;
    for (let i = 0; i < OUTCOMES; i++) {
      await setImmediate();
      const groups: [StageGroup, StageGroup] = [further(selected, own, random), further(leftOut, other, random)];
      if (reads) readFurther(groups, budget, random);
      const next = estimateStages(...groups, limits, DRAWS, undefined, { again: true });
      // The known posts stay known.
      const raised = known ? withKnown(leftOut.posts, next.leftOut, known) : null;
      decided += Number(next.results.length === 1 && !(raised?.missed && next.results[0] === 'fits'));
    }
    if (decided >= PROBABLY * OUTCOMES) return { selected: own, leftOut: other, all };
    if (all) return null;
  }
}
