// A recorded combination as the pages show it: whether each side is still there (#160).

import { getDb } from '../sqlite.js';
import type { Id } from '../../shared/types.js';
import type { Combination, CombinationView, CombinedSideRecord, SideNow } from '../../shared/combine.js';

/** Comment sets of a selection. */
export const commentSetsOf = (selectionId: Id): number =>
  Number((getDb().prepare('SELECT count(*) AS n FROM comment_sets WHERE selection_id = ?').get(selectionId) as { n: number }).n);

export function viewOf(c: Combination): CombinationView {
  const now = (side: CombinedSideRecord): CombinedSideRecord & SideNow => ({
    ...side,
    exists: getDb().prepare('SELECT 1 FROM selections WHERE id = ?').get(side.id) !== undefined,
    commentSets: commentSetsOf(side.id),
  });
  return { ...c, sides: [now(c.sides[0]), now(c.sides[1])] };
}
