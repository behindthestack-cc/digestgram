// What a scope check reads of a combined selection besides (#162).

import { combinationOf } from '../../shared/madeFrom.js';
import type { OriginSamples } from '../../shared/scopeCheck.js';
import type { Id } from '../../shared/types.js';
import { nestedRows, type NestedRow } from './combined.js';
import { selectionSnapshot } from './selections.js';
import type { GroupablePost, PostRow } from './scopeChecks.js';

/** What the selections at the bottom of the tree said of a post. */
const leaves = (rows: NestedRow[]): NestedRow[] => rows.filter((r) => !rows.some((other) => other.path.startsWith(`${r.path}.`)));

/**
 * The posts of a combined selection with the origins of each, the sides that kept it; one that every
 * side that had it dropped in its prefilter was judged by none, and says so. Others are as they were.
 */
export function withSidesOfCombined(selectionId: Id, posts: GroupablePost[]): GroupablePost[] {
  if (!combinationOf(selectionSnapshot(selectionId))) return posts;
  const rows = nestedRows(selectionId);
  return posts.map((post) => {
    const said = rows.get(post.postId) ?? [];
    const judged = leaves(said);
    const dropped = judged.length > 0 && judged.every((r) => r.prefilter === 'drop') ? judged[0]! : null;
    const origins = post.jev?.keep ? said.filter((r) => r.state === 'kept' && !r.path.includes('.')).map((r) => r.path).sort().join() : '';
    return { ...post, origins, ...(dropped ? { prefilter: 'drop' as const, prefilterReason: dropped.prefilterReason } : {}) };
  });
}

/** How many posts of each drawn sample are of which origin; the left-out ones are of none. */
export function originSamples(selectionId: Id, rows: PostRow[]): { origins?: OriginSamples } {
  const combination = combinationOf(selectionSnapshot(selectionId));
  if (!combination) return {};
  const drawn = rows.filter((r) => r.place !== null);
  const kept = nestedRows(selectionId);
  const sides = drawn
    .filter((r) => r.stratum === 'selected')
    .map((r) => (kept.get(r.postId) ?? []).filter((s) => s.state === 'kept' && !s.path.includes('.')).map((s) => Number(s.path)));
  return {
    origins: {
      names: combination.sides.map((s) => s.shortName),
      selected: combination.sides.map((_, i) => sides.filter((of) => of.includes(i)).length),
      both: sides.filter((of) => of.length > 1).length,
      leftOut: drawn.length - sides.length,
    },
  };
}
