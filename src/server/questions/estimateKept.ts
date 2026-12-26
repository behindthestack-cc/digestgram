// What the estimate of a form keeps of a selection between two pauses in typing: its posts and the
// sizes of the reconciler's requests, neither of which the typed text changes. A finished selection
// never changes, so they can be kept (#110). Without this, each pause reads and counts everything
// again. Both are read and worked out in turns, so that the server answers others meanwhile (#170);
// what is kept is the promise, so that two who ask at once share the work.

import * as db from '../db.js';
import { readablePosts, survivingPostIds } from '../db/selectionPosts.js';
import { readerPosts, type ReaderPost } from '../readers/split.js';
import { atOnce, inTurns, type Turns } from '../readers/turns.js';
import { Kept } from '../selections/kept.js';
import type { Id } from '../../shared/types.js';
import { languageOfMost, mostWrittenIn } from './postsLanguage.js';
import { withOrigins } from './origins.js';
import type { AnswerSizes } from './estimate.js';

export interface KeptSelection {
  posts: ReaderPost[];
  /** The language most of them are written in, once it was asked for. */
  language?: string | null;
  /** By the snapshot they were made for; the last one is enough. */
  answers: Kept<Promise<AnswerSizes>>;
}

/** Two, for a person who goes back and forth between two selections; more would only hold memory. */
const selections = new Kept<Promise<KeptSelection>>(2);
const loaded = new WeakMap<Promise<KeptSelection>, KeptSelection>();
db.whenSelectionGoes((id) => selections.forget(id));

/** `kept.get` of work that may fail: what failed is forgotten, and never a newer promise under its key. */
export function shared<T>(kept: Kept<Promise<T>>, key: string, make: () => Promise<T>, keep = true): Promise<T> {
  return kept.get(
    key,
    () => {
      const made = make();
      // Whoever asked gets the failure; here it only makes room for the next try.
      made.catch(() => {
        if (kept.get(key, () => made, false) === made) kept.forget(key);
      });
      return made;
    },
    keep,
  );
}

const SLICE = 500;

function* loading(selectionId: Id): Turns<KeptSelection> {
  const ids = survivingPostIds(selectionId);
  yield;
  const posts: ReaderPost[] = [];
  for (let i = 0; i < ids.length; i += SLICE) {
    posts.push(...withOrigins(selectionId, readerPosts(readablePosts(ids.slice(i, i + SLICE)))));
    yield;
  }
  return { posts, answers: new Kept(1) };
}

/** While a selection is still being made, its posts change. Asked before they are read: it can be finished meanwhile. */
const unchanging = (selectionId: Id): boolean => db.selectionRecord(selectionId)?.status !== 'being_made';

export function keptPosts(selectionId: Id): Promise<KeptSelection> {
  const keep = unchanging(selectionId);
  return shared(
    selections,
    selectionId,
    () => {
      const made = inTurns(loading(selectionId));
      made.then(
        (kept) => loaded.set(made, kept),
        () => {},
      );
      return made;
    },
    keep,
  );
}

/** The same for a caller that can't wait: the kept ones once they are there, else read in one go. */
export function keptOf(selectionId: Id): KeptSelection {
  const coming = selections.get(selectionId, () => Promise.resolve(undefined as never), false);
  const ready = loaded.get(coming);
  if (ready) return ready;
  const kept = atOnce(loading(selectionId));
  if (unchanging(selectionId)) {
    const made = Promise.resolve(kept);
    loaded.set(made, kept);
    selections.forget(selectionId);
    selections.get(selectionId, () => made);
  }
  return kept;
}

export function postsLanguage(selectionId: Id): string | null {
  const kept = keptOf(selectionId);
  if (kept.language === undefined) kept.language = mostWrittenIn(kept.posts.map((p) => p.text));
  return kept.language;
}

/** The same in turns. */
export async function languageIn(kept: KeptSelection): Promise<string | null> {
  if (kept.language === undefined) kept.language = await inTurns(languageOfMost(kept.posts.map((p) => p.text)));
  return kept.language;
}
