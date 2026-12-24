// Deleting a collection or a selection: what goes with it, and what keeps it from being deleted.

import type { Id, RunSummary } from './types.js';

export type DeletableKind = 'collection' | 'selection';

/**
 * Everything a deletion removes, and the runs that stay as a record. The dialog asks with exactly
 * this list, and the deletion takes exactly what is in it.
 */
export interface DeletionList {
  kind: DeletableKind;
  id: Id;
  name: string | null;
  /** The selections that go: a collection's all, or the one that is deleted. */
  selections: { id: Id; name: string | null; runId: Id | null; createdAt: string }[];
  digests: { id: Id; title: string }[];
  /** How many posts go; 0 for a selection, whose posts stay in its collection. */
  posts: number;
  runs: { id: Id; kind: RunSummary['kind']; createdAt: string }[];
}

/** The running job that uses what is to be deleted. */
export interface UsingJob {
  runId: Id;
  kind: RunSummary['kind'];
}

export interface Deletion {
  list: DeletionList;
  /** Names the list; sent with the deletion, which is refused when the list is another by then. */
  token: string;
  inUse: UsingJob | null;
}
