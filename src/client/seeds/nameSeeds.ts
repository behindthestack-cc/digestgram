// How the collections of one list are named by their seed channels, decided for all of them together (#172):
// two that began with different channels never read alike.

import { earlierSeeds, seedName, type Seed } from '../../shared/seeds';

const SHOWN = 3;

export interface Naming {
  named: Seed[];
  more: number;
}

const first = (seeds: Seed[], count: number): Naming => ({ named: seeds.slice(0, count), more: Math.max(0, seeds.length - count) });

export const nameAlone = (seeds: Seed[] | undefined): Naming | undefined => (seeds?.length ? first(seeds, SHOWN) : undefined);

const inAnyOrder = (words: string[]): string => JSON.stringify([...words].sort());
const names = (seeds: Seed[]): string => inAnyOrder(seeds.map(seedName));
const ids = (seeds: Seed[]): string => inAnyOrder(seeds.map((s) => s.tgId));

/**
 * Two lines that read the same, in whatever order they name, although they are of other channels.
 * Not where all the names are the same too: then no line could tell the two apart.
 */
const clash = (a: Naming, aAll: Seed[], b: Naming, bAll: Seed[]): boolean =>
  a.more === b.more && names(a.named) === names(b.named) && ids(aAll) !== ids(bAll) && names(aAll) !== names(bAll);

/** The lines of collections that would read alike: what the fewest of them have comes first. */
function nameAlike(lists: Seed[][], place: Map<Seed['tgId'], number>): Naming[] {
  const having = new Map<Seed['tgId'], number>();
  for (const s of lists.flat()) having.set(s.tgId, (having.get(s.tgId) ?? 0) + 1);
  const rarestFirst = lists.map((seeds) => [...seeds].sort((a, b) => having.get(a.tgId)! - having.get(b.tgId)! || place.get(a.tgId)! - place.get(b.tgId)!));
  const longest = Math.max(...lists.map((l) => l.length));
  for (let count = SHOWN; ; count++) {
    const made = rarestFirst.map((seeds) => first(seeds, count));
    if (count >= longest || !made.some((a, i) => made.some((b, j) => j < i && clash(a, lists[i]!, b, lists[j]!)))) return made;
  }
}

/** One per list, in its order; undefined where the channels aren't known. */
export function nameSeeds(lists: (Seed[] | undefined)[]): (Naming | undefined)[] {
  const made = lists.map(nameAlone);
  const place = new Map(earlierSeeds(lists).map((s, i) => [s.tgId, i]));
  let groups = lists.flatMap((l, i) => (l?.length ? [[i]] : []));
  // A new line can read like one that was alone before, so the whole list is looked at again until none does.
  for (let joined = true; joined; ) {
    joined = false;
    const next: number[][] = [];
    for (const group of groups) {
      const alike = next.find((other) => other.some((j) => group.some((i) => clash(made[i]!, lists[i]!, made[j]!, lists[j]!))));
      if (alike) alike.push(...group);
      else next.push([...group]);
      joined ||= Boolean(alike);
    }
    groups = next;
    for (const group of groups) {
      if (group.length < 2) continue;
      const lines = nameAlike(group.map((i) => lists[i]!), place);
      group.forEach((i, n) => (made[i] = lines[n]));
    }
  }
  return made;
}
