// What is seen before merging (the overlap and the time each collection covers), and what a merged
// collection says of its parts afterwards.

import { getDb } from '../db.js';
import { collectionsWhoseAnswersCount, mergedFrom, mergedNames, partsOf, topPartOf, type StoredPart } from '../db/merged.js';
import { mergedName, type MergedInfo, type MergePartOverview, type MergePreview, type Overlap } from '../../shared/merge.js';
import { isUneven, sharedTime, type Span } from '../../shared/sharedTime.js';
import { suggestedShortNames } from '../../shared/shortNames.js';
import { valueOf } from '../../shared/snapshotValue.js';
import { readAtOf, sinceOf, type CollectionRow } from './read.js';
import type { Id } from '../../shared/types.js';

const marks = (ids: unknown[]) => ids.map(() => '?').join(', ') || 'NULL';
const unix = (iso: string) => Math.floor(Date.parse(iso) / 1000);
const count = (sql: string, ...params: (string | number)[]) => Number((getDb().prepare(sql).get(...params) as { n: number }).n);

/** The comment sets of the selections of these collections. */
const commentSetsOf = (collectionIds: Id[]) =>
  count(
    `SELECT count(*) AS n FROM comment_sets c JOIN selections s ON s.id = c.selection_id WHERE s.collection_id IN (${marks(collectionIds)})`,
    ...collectionIds,
  );

/** What a short name is made of: the user's name of it, or what it was merged or walked from; '' when nothing says so. */
export function calledBy(row: CollectionRow): string {
  const parts = mergedNames(row.id);
  const seeds = row.snapshot
    ? valueOf((JSON.parse(row.snapshot) as { seeds?: Parameters<typeof valueOf<{ title?: string }[]>>[0] }).seeds)
    : undefined;
  return row.name ?? (parts ? mergedName(parts) : seeds?.[0]?.title) ?? '';
}

const spanOf = (part: StoredPart): Span => ({ from: sinceOf(part.snapshot), to: unix(part.readAt) });

/** The time each walk of these parts covers: of one that was itself merged, that of its own parts. */
const walkSpans = (parts: StoredPart[]): Span[] => parts.filter((p) => !parts.some((q) => q.parentId === p.id)).map(spanOf);

function overlapOf(table: 'collection_posts' | 'collection_channels', ids: Id[]): Overlap {
  const key = table === 'collection_posts' ? 'channel_tg_id, msg_id' : 'tg_id';
  const row = getDb()
    .prepare(
      `SELECT count(*) AS total, sum(n > 1) AS several, sum(n = ?) AS everywhere
       FROM (SELECT count(*) AS n FROM ${table} WHERE collection_id IN (${marks(ids)}) GROUP BY ${key})`,
    )
    .get(ids.length, ...ids) as { total: number; several: number | null; everywhere: number | null };
  return { total: Number(row.total), inSeveral: Number(row.several ?? 0), inAll: Number(row.everywhere ?? 0) };
}

export function mergePreview(rows: CollectionRow[]): MergePreview {
  const ids = rows.map((r) => r.id);
  const shortNames = suggestedShortNames(rows.map(calledBy));
  const parts = rows.map((row, i): MergePartOverview => ({
    id: row.id,
    name: row.name ?? '',
    shortName: shortNames[i]!,
    status: row.status,
    posts: count('SELECT count(*) AS n FROM collection_posts WHERE collection_id = ?', row.id),
    channels: count('SELECT count(*) AS n FROM collection_channels WHERE collection_id = ?', row.id),
    from: sinceOf(row.snapshot),
    to: unix(readAtOf(row).readAt),
  }));
  const shared = sharedTime(parts.map(({ id, from, to }) => (mergedNames(id) ? walkSpans(partsOf(id)) : [{ from, to }])));
  return {
    parts,
    posts: overlapOf('collection_posts', ids),
    channels: overlapOf('collection_channels', ids),
    sharedTime: shared,
    uneven: isUneven(shared),
    commentSets: commentSetsOf([...new Set(ids.flatMap(collectionsWhoseAnswersCount))]),
    sameParts: mergedFrom(ids),
  };
}

/** A part and every part below it. */
function below(part: StoredPart, parts: StoredPart[]): StoredPart[] {
  return [part, ...parts.filter((p) => p.parentId === part.id).flatMap((p) => below(p, parts))];
}

/** The parts that were merged, without those inside them. */
const topsOf = (parts: StoredPart[]): StoredPart[] => parts.filter((p) => p.parentId === null).sort((a, b) => a.place - b.place);

/** How much of the time that these parts cover all of them cover. */
export function sharedTimeOf(parts: StoredPart[]): Pick<MergedInfo, 'sharedTime' | 'uneven'> {
  const shared = sharedTime(topsOf(parts).map((part) => walkSpans(below(part, parts))));
  return { sharedTime: shared, uneven: isUneven(shared) };
}

/** Null for a collection that wasn't merged. */
export function mergedInfo(collectionId: Id): MergedInfo | null {
  const parts = partsOf(collectionId);
  if (parts.length === 0) return null;
  const tops = topsOf(parts);
  const of = topPartOf(parts);
  const posts = new Map<number, Set<number>>();
  const perPart = new Map<number, number>();
  for (const r of getDb()
    .prepare('SELECT o.post_id, o.part_id FROM post_origins o JOIN collection_posts p ON p.id = o.post_id WHERE p.collection_id = ?')
    .all(collectionId) as { post_id: number; part_id: number }[]) {
    const top = of.get(Number(r.part_id))!.id;
    const seen = posts.get(Number(r.post_id)) ?? posts.set(Number(r.post_id), new Set()).get(Number(r.post_id))!;
    if (!seen.has(top)) perPart.set(top, (perPart.get(top) ?? 0) + 1);
    seen.add(top);
  }
  const listed = tops.map((part) => {
    const ids = below(part, parts);
    const exists = getDb().prepare('SELECT 1 FROM collections WHERE id = ?').get(part.sourceId) !== undefined;
    return {
      sourceId: part.sourceId,
      name: part.sourceName,
      shortName: part.shortName,
      status: part.status,
      exists,
      posts: perPart.get(part.id) ?? 0,
      channels: count(
        `SELECT count(DISTINCT tg_id) AS n FROM part_channels WHERE part_id IN (${marks(ids)})`,
        ...ids.map((p) => p.id),
      ),
      ...spanOf(part),
      inside: parts.filter((p) => p.parentId === part.id).sort((a, b) => a.place - b.place).map((p) => p.shortName),
    };
  });
  return {
    parts: listed,
    postsInSeveral: [...posts.values()].filter((s) => s.size > 1).length,
    commentSets: commentSetsOf([...new Set(parts.map((p) => p.sourceId))]),
    editedPosts: count('SELECT count(*) AS n FROM merged_posts m JOIN collection_posts p ON p.id = m.post_id WHERE p.collection_id = ? AND m.edited = 1', collectionId),
    ...sharedTimeOf(parts),
  };
}
