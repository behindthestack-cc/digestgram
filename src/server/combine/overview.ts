// What is seen before merging (the overlap and the time each collection covers), and what a merged
// collection says of its parts afterwards.

import { getDb } from '../db.js';
import { collectionsWhoseAnswersCount, mergedFrom, mergedNames, partsOf } from '../db/merged.js';
import { commentSetsOf, count, marks, sinceOf, unix, walkSpans } from '../db/mergedInfo.js';
import { mergedName, type MergePartOverview, type MergePreview, type Overlap } from '../../shared/merge.js';
import { isUneven, sharedTime } from '../../shared/sharedTime.js';
import { suggestedShortNames } from '../../shared/shortNames.js';
import { valueOf } from '../../shared/snapshotValue.js';
import { readAtOf, type CollectionRow } from './read.js';
import type { Id } from '../../shared/types.js';

/** What a short name is made of: the user's name of it, or what it was merged or walked from; '' when nothing says so. */
export function calledBy(row: CollectionRow): string {
  const parts = mergedNames(row.id);
  const seeds = row.snapshot
    ? valueOf((JSON.parse(row.snapshot) as { seeds?: Parameters<typeof valueOf<{ title?: string }[]>>[0] }).seeds)
    : undefined;
  return row.name ?? (parts ? mergedName(parts) : seeds?.[0]?.title) ?? '';
}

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
    to: unix(readAtOf(row)),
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
