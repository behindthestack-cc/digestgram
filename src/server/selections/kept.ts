// What a preview works out once and the next one can use again. Only what can't change is kept: the
// posts of a collection that is made (ADR 0003), and estimates, which follow from what they are made of.

import * as db from '../db.js';
import type { Id } from '../../shared/types.js';

/** A small cache that drops what was used longest ago. */
export class Kept<V> {
  private map = new Map<string, V>();
  constructor(private limit: number) {}

  get(key: string, make: () => V, keep = true): V {
    const found = this.map.get(key);
    if (found !== undefined) {
      this.map.delete(key);
      this.map.set(key, found);
      return found;
    }
    const made = make();
    if (keep) {
      this.map.set(key, made);
      if (this.map.size > this.limit) this.map.delete(this.map.keys().next().value!);
    }
    return made;
  }

  forget(key: string): void {
    this.map.delete(key);
  }
}

const texts = new Kept<Map<number, { channel: string; text: string }>>(2);
db.whenCollectionGoes((id) => texts.forget(id));

/** `db.postTexts`, read once for a collection that is made. */
export const textsOfCollection = (collectionId: Id) =>
  texts.get(collectionId, () => db.postTexts(collectionId), db.collectionStatus(collectionId) !== 'being_made');
