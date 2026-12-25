// Whether a larger sample could still change what a check says (#151): the range is worked out as if the
// larger sample, and the reading of it, held the same shares by band. Where fits, may miss and other are
// all still possible then, more posts wouldn't tell which: what keeps the range wide is how often the
// second model is wrong, or what Jev alone can't tell.

import type { ScopeLimits } from '../../shared/scopeCheck.js';
import type { KnownPosts } from './estimate.js';
import { DRAWS, estimateStages, type StageGroup } from './secondStage.js';

/** The group with `size` of its posts asked, in the same shares. */
function grown(g: StageGroup, size: number): StageGroup {
  const answered = g.bands.reduce((n, b) => n + b.answered, 0);
  const factor = answered === 0 ? 1 : Math.max(1, Math.min(g.posts, size) / answered);
  const times = (n: number) => Math.round(n * factor);
  return { ...g, asked: Math.max(g.asked, Math.min(g.posts, size)), bands: g.bands.map((b) => ({ ...b, answered: times(b.answered), read: times(b.read), confirmed: times(b.confirmed) })) };
}

export function staysOpen(selected: StageGroup, leftOut: StageGroup, limits: ScopeLimits, size: { selected: number; leftOut: number }, known?: KnownPosts): boolean {
  const { results } = estimateStages(grown(selected, size.selected), grown(leftOut, size.leftOut), limits, DRAWS, known, { again: true });
  return (['fits', 'may_miss', 'other'] as const).every((r) => results.includes(r));
}
