// Work that two who ask at once share: what is kept is the promise.

import { Kept } from '../selections/kept.js';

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
