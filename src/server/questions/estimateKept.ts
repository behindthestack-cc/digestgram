// What the estimate of a form keeps of a selection between two pauses in typing: its posts and the
// sizes of the reconciler's requests, neither of which the typed text changes. A finished selection
// never changes, so they can be kept (#110). Without this, each pause reads and counts everything
// again, and the server answers nothing else meanwhile.

import * as db from '../db.js';
import { readerPosts, type ReaderPost } from '../readers/split.js';
import type { Id } from '../../shared/types.js';

/** Two, for a person who goes back and forth between two selections; more would only hold memory. */
const KEPT = 2;

interface Entry {
  posts: ReaderPost[];
  values: Map<string, unknown>;
}

const kept = new Map<Id, Entry>();

function entryOf(selectionId: Id): Entry {
  const found = kept.get(selectionId);
  if (found) {
    kept.delete(selectionId);
    kept.set(selectionId, found);
    return found;
  }
  const entry = { posts: readerPosts(db.listPosts(selectionId, { stage: 'jev' })), values: new Map<string, unknown>() };
  // While it is still being made, its posts change.
  if (db.selectionRecord(selectionId)?.status !== 'being_made') {
    kept.set(selectionId, entry);
    if (kept.size > KEPT) kept.delete(kept.keys().next().value!);
  }
  return entry;
}

export const keptPosts = (selectionId: Id): ReaderPost[] => entryOf(selectionId).posts;

/** The value made for `key` from the selection's posts; only the last key of each `name` is kept. */
export function keptFor<T>(selectionId: Id, name: string, key: string, make: (posts: ReaderPost[]) => T): T {
  const entry = entryOf(selectionId);
  const found = entry.values.get(name) as { key: string; value: T } | undefined;
  if (found?.key === key) return found.value;
  const value = make(entry.posts);
  entry.values.set(name, { key, value });
  return value;
}
