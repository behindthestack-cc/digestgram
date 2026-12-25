import type { CollectionSummary } from '../../shared/collections';

/** The collections with each line of refreshes together, newest first; lines by their newest (#161). */
export function byLine(collections: CollectionSummary[]): { collection: CollectionSummary; inLine: boolean }[] {
  const byId = new Map(collections.map((c) => [c.id, c]));
  const rootOf = (c: CollectionSummary) => {
    const seen = new Set<string>();
    let at = c;
    while (at.refreshOf && byId.has(at.refreshOf) && !seen.has(at.id)) {
      seen.add(at.id);
      at = byId.get(at.refreshOf)!;
    }
    return at.id;
  };
  const lines = new Map<string, CollectionSummary[]>();
  for (const c of collections) lines.set(rootOf(c), [...(lines.get(rootOf(c)) ?? []), c]);
  const newest = (line: CollectionSummary[]) => line.map((c) => c.createdAt).sort().at(-1)!;
  return [...lines.values()]
    .sort((a, b) => newest(b).localeCompare(newest(a)))
    .flatMap((line) => line.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((collection) => ({ collection, inLine: line.length > 1 })));
}
