// Why a check that isn't sure stays so (#151). Whether a larger sample is offered is `larger.ts`'s to
// say; this only tells whether the second model's mistakes are the reason that none is: the range is
// worked out as if every post were asked and read by it, with the same shares by band. What is open
// even then no further reading settles.

import type { ScopeLimits } from '../../shared/scopeCheck.js';
import { BANDS, DRAWS, estimateStages, type StageGroup } from './secondStage.js';

/** The group with every post asked and read; in a band nobody read as many match as Jev's probability says. */
function allRead(g: StageGroup): StageGroup {
  const answered = g.bands.reduce((n, b) => n + b.answered, 0);
  const factor = answered === 0 ? 1 : g.posts / answered;
  const bands = g.bands.map((b, h) => {
    const posts = Math.round(b.answered * factor);
    const share = b.read > 0 ? b.confirmed / b.read : h === 0 ? 0 : (BANDS[h]! + (BANDS[h + 1] ?? 1)) / 2;
    return { ...b, answered: posts, read: posts, confirmed: Math.round(posts * share) };
  });
  return { ...g, asked: g.posts, refused: 0, bands };
}

/** `byJev`: Jev's own answers made the groups, as in a check of a selection's criteria. */
export const staysOpen = (selected: StageGroup, leftOut: StageGroup, limits: ScopeLimits, byJev: boolean): boolean =>
  estimateStages(allRead(selected), allRead(leftOut), limits, DRAWS, undefined, { byJev }).results.length > 1;
