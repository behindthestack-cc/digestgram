// What the estimate of a form keeps of a selection between two pauses in typing: its posts and the
// sizes of the reconciler's requests, neither of which the typed text changes. A finished selection
// never changes, so they can be kept (#110). Without this, each pause reads and counts everything
// again, and the server answers nothing else meanwhile.

import * as db from '../db.js';
import { readerPosts, type ReaderPost } from '../readers/split.js';
import { Kept } from '../selections/kept.js';
import type { Id } from '../../shared/types.js';
import type { Answered } from './estimate.js';

interface KeptSelection {
  posts: ReaderPost[];
  /** By the snapshot they were made for; the last one is enough. */
  answers: Kept<Answered[]>;
}

/** Two, for a person who goes back and forth between two selections; more would only hold memory. */
const selections = new Kept<KeptSelection>(2);

export const keptOf = (selectionId: Id): KeptSelection =>
  selections.get(
    selectionId,
    () => ({ posts: readerPosts(db.listPosts(selectionId, { stage: 'jev' })), answers: new Kept(1) }),
    // While it is still being made, its posts change.
    db.selectionRecord(selectionId)?.status !== 'being_made',
  );
