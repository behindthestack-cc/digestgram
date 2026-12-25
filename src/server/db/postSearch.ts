// Which posts of a collection a search finds. SQL can't normalise, so the texts are matched here and
// the queries of postPages.ts are given the row numbers.
//
// Normalising thousands of posts takes a moment, and a search is typed a letter at a time, so the
// normalised texts of the collection searched last are kept in memory: about two bytes a character,
// some 13 MB for 8,000 posts of 800 characters. They are dropped when another collection is opened
// or searched, or after ten minutes unused. A collection that a walk is still writing isn't kept.

import { setImmediate } from 'node:timers/promises';
import { normalise } from '../../shared/normalise.js';
import { matches, type SearchQuery } from '../../shared/searchQuery.js';
import type { Id } from '../../shared/types.js';
import { getDb, type Row } from '../sqlite.js';
import { collectionStatus } from './parts.js';

const KEPT_FOR_MS = 10 * 60 * 1000;

interface Texts {
  ids: number[];
  texts: string[];
}

let kept: (Texts & { collectionId: Id; drop: NodeJS.Timeout }) | null = null;

function forget(): void {
  clearTimeout(kept?.drop);
  kept = null;
}

/** Drops the texts of a collection that was deleted. */
export function forgetSearchTexts(collectionId: Id): void {
  if (kept?.collectionId === collectionId) forget();
}

function normalisedTexts(collectionId: Id): Texts {
  if (kept?.collectionId === collectionId) {
    kept.drop.refresh();
    return kept;
  }
  forget();
  const rows = getDb().prepare('SELECT id, text FROM collection_posts WHERE collection_id = ?').all(collectionId) as Row[];
  const read: Texts = { ids: rows.map((r) => Number(r.id)), texts: rows.map((r) => normalise(r.text as string)) };
  const status = collectionStatus(collectionId);
  if (status === 'finished' || status === 'incomplete') {
    kept = { ...read, collectionId, drop: setTimeout(forget, KEPT_FOR_MS).unref() };
  }
  return read;
}

/**
 * Somebody opened a list and may search it next: read its texts once the answer has left, so that the
 * first search doesn't wait for it. Should that fail, the search does it again and says why.
 */
export function prepareSearch(collectionId: Id): void {
  if (kept?.collectionId === collectionId) return;
  globalThis.setImmediate(() => {
    try {
      if (collectionStatus(collectionId) !== 'being_made') normalisedTexts(collectionId);
    } catch {
      // Such as a database that was closed meanwhile.
    }
  });
}

/** The row numbers of the posts that the search finds. */
export function foundPosts(collectionId: Id, query: SearchQuery): number[] {
  const { ids, texts } = normalisedTexts(collectionId);
  return ids.filter((_, i) => matches(texts[i]!, query));
}

/** For each term, the row numbers of the posts that hold it (#146: the words of a scope check). */
export function foundByEach(collectionId: Id, terms: string[]): number[][] {
  const { ids, texts } = normalisedTexts(collectionId);
  return terms.map((term) => ids.filter((_, i) => matches(texts[i]!, { terms: [term] })));
}

/** The same in slices, so that other requests get their turn: for a job that nobody waits for. */
export async function foundByEachInTurns(collectionId: Id, terms: string[]): Promise<number[][]> {
  await setImmediate();
  const { ids, texts } = normalisedTexts(collectionId);
  const found: number[][] = [];
  for (const term of terms) {
    await setImmediate();
    found.push(ids.filter((_, i) => matches(texts[i]!, { terms: [term] })));
  }
  return found;
}
