// What the page shows before two selections are combined (#160).

import { getDb } from '../db.js';
import { sidePosts } from '../db/combined.js';
import { mergedFrom } from '../db/merged.js';
import { mergePreview } from '../combine/overview.js';
import { collectionRow } from '../combine/read.js';
import { suggestedShortNames } from '../../shared/shortNames.js';
import type { CombinePreview } from '../../shared/combinePreview.js';
import { collectionCalled, holds, shortNameBase, type SideRow } from './sides.js';
import { sizesOf } from './sizes.js';
import type { Id } from '../../shared/types.js';

/** Comment sets of a selection. */
export const commentSetsOf = (selectionId: Id): number =>
  Number((getDb().prepare('SELECT count(*) AS n FROM comment_sets WHERE selection_id = ?').get(selectionId) as { n: number }).n);

/** The collection the combined selection goes into; null where the two have to be merged first. */
export function targetOf(a: SideRow, b: SideRow): Id | null {
  if (a.collectionId === b.collectionId) return a.collectionId;
  if (holds(a.collectionId, b.collectionId)) return a.collectionId;
  if (holds(b.collectionId, a.collectionId)) return b.collectionId;
  return mergedFrom([a.collectionId, b.collectionId])[0]?.id ?? null;
}

export function combinePreview(a: SideRow, b: SideRow): CombinePreview {
  const posts = [sidePosts(a.id), sidePosts(b.id)] as const;
  const sizes = sizesOf(...posts);
  const shortNames = suggestedShortNames([shortNameBase(a), shortNameBase(b)]);
  const sides = [a, b].map((side, i) => {
    const said = [...posts[i]!.values()];
    return {
      id: side.id,
      name: side.name,
      shortName: shortNames[i]!,
      collection: { id: side.collectionId, name: collectionCalled(side.collectionId) },
      posts: said.length,
      kept: said.filter((p) => p.state === 'kept').length,
      unanswered: sizes.unanswered[i]!,
      incomplete: side.status !== 'finished',
      commentSets: commentSetsOf(side.id),
    };
  }) as CombinePreview['sides'];
  const sameCollection = a.collectionId === b.collectionId;
  let merge: CombinePreview['merge'] = null;
  if (!sameCollection) {
    const rows = [a, b].map((s) => collectionRow(s.collectionId)!);
    const m = mergePreview(rows);
    merge = {
      needed: targetOf(a, b) === null,
      held: holds(a.collectionId, b.collectionId) || holds(b.collectionId, a.collectionId),
      shortNames: m.parts.map((p) => p.shortName) as [string, string],
      uneven: m.uneven,
      sharedTime: m.sharedTime,
    };
  }
  return { sides, sameCollection, merge, ...sizes };
}
