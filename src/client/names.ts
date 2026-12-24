// What collections and selections are called on every page.

import type { CollectionSnapshot } from '../server/snapshot';
import { PART_STATE_WORDS, selectionName, windowLength } from '../shared/snapshotWords';
import { formatDateTime } from './ui';

export { windowLength };

/** The given name of a collection, or else its date and window. */
export function collectionName(c: { name: string | null; createdAt: string; window: CollectionSnapshot['window'] | null }): string {
  return c.name ?? madeCollectionName(c);
}

export function madeCollectionName(c: { createdAt: string; window: CollectionSnapshot['window'] | null }): string {
  return `${formatDateTime(c.createdAt)} · window ${windowLength(c.window)}`;
}

export { PART_STATE_WORDS, selectionName };
