// Why two selections can't be combined (#160).

import { COMBINE_OPERATIONS, EMPTY_RESULT, type CombineOperation, GROUP_OPERATIONS } from '../../shared/combine.js';
import { sidePosts } from '../db/combined.js';
import { sizesOf } from './sizes.js';
import { sideRow, type SideRow } from './sides.js';
import type { Id } from '../../shared/types.js';

export type Sides = { ok: true; sides: [SideRow, SideRow] } | { ok: false; error: string; status: number };

export function sidesOf(first: Id, second: Id): Sides {
  const refuse = (error: string, status = 400): Sides => ({ ok: false, error, status });
  if (first === second) return refuse('These are the same selection. Choose another one to combine it with.');
  const a = sideRow(first);
  const b = sideRow(second);
  if (!a || !b) return refuse('Selection not found.', 404);
  if (a.projectId !== b.projectId) {
    return refuse('Only selections of one project can be combined: a project is one investigation, and these belong to two.');
  }
  if (a.status === 'being_made' || b.status === 'being_made') return refuse('A selection that is still being made can’t be combined. Wait until it is done.');
  return { ok: true, sides: [a, b] };
}

/** Why this choice can't be started on these sides; null when it can. */
export function choiceProblem(operation: CombineOperation, [a, b]: [SideRow, SideRow]): string | null {
  if ((GROUP_OPERATIONS as readonly string[]).includes(operation) && a.collectionId !== b.collectionId) {
    return 'The groups of the comparison are of two selections of one collection.';
  }
  return sizesOf(sidePosts(a.id), sidePosts(b.id)).sizes[operation] === 0 ? EMPTY_RESULT : null;
}

export const isOperation = (o: string): o is CombineOperation => (COMBINE_OPERATIONS as readonly string[]).includes(o);
