// What collections and selections are called on every page.

import type { CollectionSnapshot } from '../server/snapshot';
import { windowLength } from '../shared/snapshotWords';
import { formatDateTime } from './ui';

export { windowLength };

/** The given name of a collection, or else its date and window. */
export function collectionName(c: { name: string | null; createdAt: string; window: CollectionSnapshot['window'] | null }): string {
  return c.name ?? madeCollectionName(c);
}

export function madeCollectionName(c: { createdAt: string; window: CollectionSnapshot['window'] | null }): string {
  return `${formatDateTime(c.createdAt)} · window ${windowLength(c.window)}`;
}

export function selectionName(s: { name: string | null; runId: string | null }): string {
  return s.name ?? (s.runId ? 'Selection made by the run' : 'Selection');
}

export const PART_STATE_WORDS = { being_made: 'being made', finished: 'complete', incomplete: 'incomplete' } as const;
