// The seed channels a collection began with (#165): of a merged one, those of the walks in it.

import { earlierSeeds, type Seed } from '../../shared/seeds.js';
import { valueOf } from '../../shared/snapshotValue.js';
import { collectionSnapshot } from './collections.js';
import { partsOf } from './merged.js';
import type { Id } from '../../shared/types.js';

const recordedIn = (snapshot: string | null): Seed[] | undefined =>
  snapshot ? (valueOf((JSON.parse(snapshot) as { seeds?: Parameters<typeof valueOf<Seed[]>>[0] }).seeds) as Seed[] | undefined) : undefined;

/** Undefined where nothing says which they were. */
export function seedsOfCollection(collectionId: Id): Seed[] | undefined {
  const parts = partsOf(collectionId);
  const walks = parts.length
    ? parts.filter((p) => !parts.some((q) => q.parentId === p.id)).map((p) => recordedIn(p.snapshot))
    : [valueOf(collectionSnapshot(collectionId)?.seeds) as Seed[] | undefined];
  // The seeds of some of its walks alone would read as all of them.
  const seeds = walks.includes(undefined) ? [] : earlierSeeds(walks);
  return seeds.length ? seeds : undefined;
}
