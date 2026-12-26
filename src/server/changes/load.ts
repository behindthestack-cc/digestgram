// One collection as a side of a comparison (#163): its posts, channels, and what each of its walks
// covered. Of a merged collection the lowest parts are each by themselves.

import { setImmediate } from 'node:timers/promises';
import * as db from '../db.js';
import { getDb, type Row } from '../sqlite.js';
import { partsOf } from '../db/merged.js';
import { collectionRow, readAtOf, type CollectionRow } from '../combine/read.js';
import { sinceOf } from '../db/mergedInfo.js';
import { collectionCalled } from '../combined/sides.js';
import { parseCollectionSnapshot, type CollectionSnapshot } from '../snapshot.js';
import { valueOf } from '../../shared/snapshotValue.js';
import type { ChannelRecord, Id } from '../../shared/types.js';
import type { ChannelSide } from './channels.js';
import type { ChannelReading, WalkCoverage } from './coverage.js';
import { wasRead } from './coverage.js';
import type { Reading, StoredPost } from './classify.js';

const BATCH = 2000;

export interface LoadedSide {
  row: CollectionRow;
  name: string;
  readAt: string;
  reading: Reading;
  channels: ChannelSide;
  /** The usernames of the seeds, for the sentence about a changed list; null where nobody knows. */
  seedNames: Map<string, string> | null;
}

/** The posts, a batch at a time, so that the server answers meanwhile. */
async function postsOf(collectionId: Id): Promise<StoredPost[]> {
  const read = getDb().prepare(`SELECT id, channel_tg_id, msg_id, date, text FROM collection_posts WHERE collection_id = ? AND id > ? ORDER BY id LIMIT ${BATCH}`);
  const posts: StoredPost[] = [];
  let after = 0;
  for (;;) {
    const rows = read.all(collectionId, after) as Row[];
    for (const r of rows) posts.push({ id: Number(r.id), channel: r.channel_tg_id as string, msgId: Number(r.msg_id), date: Number(r.date), text: r.text as string });
    if (rows.length < BATCH) return posts;
    after = posts.at(-1)!.id;
    await setImmediate();
  }
}

const seedsOf = (snapshot: CollectionSnapshot | null) => valueOf(snapshot?.seeds);

type Spans = Map<string, NonNullable<ChannelReading['span']>>;

/** The lowest and highest message number of each channel, of the posts a walk stored. */
function spansOf(posts: { channel: string; msgId: number }[]): Spans {
  const found: Spans = new Map();
  for (const { channel, msgId } of posts) {
    const span = found.get(channel);
    if (!span) found.set(channel, { oldest: msgId, newest: msgId });
    else if (msgId < span.oldest) span.oldest = msgId;
    else if (msgId > span.newest) span.newest = msgId;
  }
  return found;
}

function coverage(
  since: number | null,
  walkReadAt: string,
  channels: { tgId: string; status: ChannelRecord['status'] }[],
  readings: db.Reading[],
  spans: Spans,
): WalkCoverage {
  const noted = new Map(readings.map((r) => [r.tgId, r]));
  const read = channels.filter((c) => wasRead(c.status));
  return {
    since,
    channels: new Map(
      read.map((c): [string, ChannelReading] => {
        const own = noted.get(c.tgId);
        return [c.tgId, { readAt: Date.parse(own?.readAt ?? walkReadAt) / 1000, reach: own?.reach ?? null, span: spans.get(c.tgId) }];
      }),
    ),
  };
}

function partPosts(partId: number): { channel: string; msgId: number }[] {
  return (
    getDb()
      .prepare('SELECT p.channel_tg_id, p.msg_id FROM post_origins o JOIN collection_posts p ON p.id = o.post_id WHERE o.part_id = ?')
      .all(partId) as Row[]
  ).map((r) => ({ channel: r.channel_tg_id as string, msgId: Number(r.msg_id) }));
}

function walksOf(row: CollectionRow, posts: StoredPost[]): { walks: WalkCoverage[]; snapshots: (CollectionSnapshot | null)[] } {
  const parts = partsOf(row.id);
  if (!parts.length) {
    const snapshot = db.collectionSnapshot(row.id);
    const walk = coverage(sinceOf(row.snapshot), readAtOf(row), db.listChannels(row.id), db.readingsOfCollection(row.id), spansOf(posts));
    return { walks: [walk], snapshots: [snapshot] };
  }
  const merged = new Set(parts.map((p) => p.parentId));
  const lowest = parts.filter((p) => !merged.has(p.id));
  const channels = getDb().prepare('SELECT tg_id, status FROM part_channels WHERE part_id = ?');
  return {
    walks: lowest.map((p) =>
      coverage(
        sinceOf(p.snapshot),
        p.readAt,
        (channels.all(p.id) as Row[]).map((r) => ({ tgId: r.tg_id as string, status: r.status as ChannelRecord['status'] })),
        db.readingsOfPart(p.id),
        spansOf(partPosts(p.id)),
      ),
    ),
    snapshots: lowest.map((p) => (p.snapshot ? parseCollectionSnapshot(p.snapshot) : null)),
  };
}

export async function loadSide(id: Id): Promise<LoadedSide | null> {
  const row = collectionRow(id);
  if (!row) return null;
  const posts = await postsOf(id);
  await setImmediate();
  const { walks, snapshots } = walksOf(row, posts);
  const counts = new Map<string, number>();
  for (const p of posts) counts.set(p.channel, (counts.get(p.channel) ?? 0) + 1);
  const seeds = snapshots.map(seedsOf);
  const known = seeds.every((s) => s !== undefined) ? seeds.flat() : null;
  await setImmediate();
  return {
    row,
    name: collectionCalled(id),
    readAt: readAtOf(row),
    reading: { walks, posts },
    channels: {
      channels: db.listChannels(id),
      edges: db.listEdges(id),
      seeds: known ? new Set(known.map((s) => s!.tgId)) : null,
      read: new Set(walks.flatMap((w) => [...w.channels.keys()])),
      posts: counts,
      finished: row.status === 'finished',
    },
    seedNames: known ? new Map(known.map((s) => [s!.tgId, s!.username ? `@${s!.username}` : s!.title])) : null,
  };
}
