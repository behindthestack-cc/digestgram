// What the estimate of a form keeps of a selection between two pauses in typing: its posts and the
// sizes of the reconciler's requests, neither of which the typed text changes. A finished selection
// never changes, so they can be kept (#110). Without this, each pause reads and counts everything
// again, and the server answers nothing else meanwhile.

import * as db from '../db.js';
import { readerPosts, type ReaderPost } from '../readers/split.js';
import { Kept } from '../selections/kept.js';
import type { Id } from '../../shared/types.js';
import { mostWrittenIn } from './postsLanguage.js';
import { withOrigins } from './origins.js';
import type { AnswerSizes } from './estimate.js';

interface KeptSelection {
  posts: ReaderPost[];
  /** The language most of them are written in, once it was asked for. */
  language?: string | null;
  /** By the snapshot they were made for; the last one is enough. */
  answers: Kept<AnswerSizes>;
}

/** Two, for a person who goes back and forth between two selections; more would only hold memory. */
const selections = new Kept<KeptSelection>(2);

export function postsLanguage(selectionId: Id): string | null {
  const kept = keptOf(selectionId);
  if (kept.language === undefined) kept.language = mostWrittenIn(kept.posts.map((p) => p.text));
  return kept.language;
}

export const keptOf = (selectionId: Id): KeptSelection =>
  selections.get(
    selectionId,
    () => ({ posts: withOrigins(selectionId, readerPosts(db.listPosts(selectionId, { stage: 'jev' }))), answers: new Kept(1) }),
    // While it is still being made, its posts change.
    db.selectionRecord(selectionId)?.status !== 'being_made',
  );
