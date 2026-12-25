// What collections and selections are called on every page.

import type { CollectionSnapshot } from '../server/snapshot';
import { mergedName } from '../shared/merge';
import { windowLength } from '../shared/snapshotWords';
import { formatDateTime } from './ui';

export { PART_STATE_WORDS, selectionName, windowLength } from '../shared/snapshotWords';

/** The given name of a collection, or else its date and window. */
export function collectionName(c: { name: string | null; mergedOf?: string[]; createdAt: string; window: CollectionSnapshot['window'] | null }): string {
  return c.name ?? (c.mergedOf ? mergedName(c.mergedOf) : madeCollectionName(c));
}

export function madeCollectionName(c: { createdAt: string; window: CollectionSnapshot['window'] | null }): string {
  return `${formatDateTime(c.createdAt)} · window ${windowLength(c.window)}`;
}
