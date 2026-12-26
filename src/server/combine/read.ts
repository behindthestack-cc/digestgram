// Reading a collection that is to be merged, in steps, so that the server answers meanwhile.

import { setImmediate } from 'node:timers/promises';
import * as db from '../db.js';
import { getDb } from '../db.js';
import type { Node, PartPost, Read, Walk } from '../db/mergeTree.js';
import { partsOf } from '../db/merged.js';
import { mergedName } from '../../shared/merge.js';
import type { PartState } from '../../shared/collections.js';
import type { ChannelRecord, Id } from '../../shared/types.js';
import { valueOf } from '../../shared/snapshotValue.js';

/** How many posts are read before the server gets to answer other requests. */
const BATCH = 500;

export type { Node, PartPost, Read, Walk };

export interface CollectionRow {
  id: Id;
  projectId: Id;
  name: string | null;
  status: PartState;
  snapshot: string | null;
  createdAt: string;
}

export function collectionRow(id: Id): CollectionRow | null {
  const r = getDb().prepare('SELECT id, project_id, name, status, snapshot, created_at FROM collections WHERE id = ?').get(id) as
    | Record<string, unknown>
    | undefined;
  return r
    ? {
        id: r.id as string,
        projectId: r.project_id as string,
        name: (r.name as string | null) ?? null,
        status: (r.status as PartState | null) ?? 'incomplete',
        snapshot: (r.snapshot as string | null) ?? null,
        createdAt: r.created_at as string,
      }
    : null;
}

/** When the reading of a collection ended: what was noted, else the end of its run, else when it was made. */
export const readAtOf = (row: CollectionRow): string => valueOf(db.readEndedOf(row.id)) ?? db.walkFinishedAt(row.id) ?? row.createdAt;

function walkOf(collectionId: Id): Walk {
  return { channels: db.listChannels(collectionId), edges: db.listEdges(collectionId), readings: db.readingsOfCollection(collectionId) };
}

/** The parts of a merged collection as a tree, and each part's node by the number it is stored under. */
function partNodes(collectionId: Id): { top: Node[]; byId: Map<number, Node> } {
  const stored = partsOf(collectionId);
  const byId = new Map<number, Node>();
  const top: Node[] = [];
  for (const p of stored) {
    byId.set(p.id, {
      sourceId: p.sourceId,
      name: p.sourceName,
      shortName: p.shortName,
      status: p.status,
      snapshot: p.snapshot,
      readAt: p.readAt,
      createdAt: p.sourceCreatedAt,
      parts: [],
      walk: null,
    });
  }
  // A part comes after the parts it stands among, its own parts after it.
  for (const p of stored) (p.parentId === null ? top : byId.get(p.parentId)!.parts).push(byId.get(p.id)!);
  const channels = getDb().prepare('SELECT * FROM part_channels WHERE part_id = ?');
  const edges = getDb().prepare('SELECT from_tg_id, to_tg_id FROM part_edges WHERE part_id = ?');
  for (const [id, node] of byId) {
    if (node.parts.length) continue;
    node.walk = {
      channels: channels.all(id).map((r) => channelOfRow(r as Record<string, unknown>)),
      edges: edges.all(id).map((r) => ({ from: r.from_tg_id as string, to: r.to_tg_id as string })),
      readings: db.readingsOfPart(id),
    };
  }
  return { top, byId };
}

function channelOfRow(r: Record<string, unknown>): ChannelRecord {
  return {
    tgId: r.tg_id as string,
    username: (r.username as string | null) ?? null,
    title: r.title as string,
    about: (r.about as string | null) ?? null,
    participants: (r.participants as number | null) ?? null,
    depth: r.depth as number,
    discoveredVia: (r.discovered_via as string | null) ?? null,
    status: r.status as ChannelRecord['status'],
    score: (r.score as number | null) ?? null,
    reason: (r.reason as string | null) ?? null,
    stats: JSON.parse(r.stats_json as string),
  };
}

/** The posts of a collection, a batch at a time. */
async function rowsInBatches(sql: string, collectionId: Id, take: (row: Record<string, unknown>) => void): Promise<void> {
  const read = getDb().prepare(`${sql} LIMIT ${BATCH}`);
  let after = 0;
  for (;;) {
    const rows = read.all(collectionId, after) as Record<string, unknown>[];
    rows.forEach(take);
    if (rows.length < BATCH) return;
    after = Number(rows.at(-1)!.id);
    await setImmediate();
  }
}

/** A collection as a part of a merge, with its posts. */
export async function readForMerge(row: CollectionRow, shortName: string): Promise<Read> {
  const { top, byId } = partNodes(row.id);
  const node: Node = {
    sourceId: row.id,
    name: row.name ?? (top.length ? mergedName(top.map((p) => p.shortName)) : ''),
    shortName,
    status: row.status,
    snapshot: row.snapshot,
    readAt: readAtOf(row),
    createdAt: row.createdAt,
    parts: top,
    walk: top.length ? null : walkOf(row.id),
  };
  const posts: PartPost[] = [];
  const merged = new Map<number, PartPost>();
  await rowsInBatches(
    'SELECT id, channel_tg_id, msg_id, text FROM collection_posts WHERE collection_id = ? AND id > ? ORDER BY id',
    row.id,
    (r) => {
      const post: PartPost = { id: Number(r.id), channel: r.channel_tg_id as string, msgId: Number(r.msg_id), text: r.text as string, origins: top.length ? [] : [node], version: node, edited: false };
      posts.push(post);
      if (top.length) merged.set(post.id, post);
    },
  );
  if (top.length) {
    await rowsInBatches(
      `SELECT p.id, m.version_part_id, m.edited, (SELECT json_group_array(o.part_id) FROM post_origins o WHERE o.post_id = p.id) AS origins
       FROM collection_posts p JOIN merged_posts m ON m.post_id = p.id WHERE p.collection_id = ? AND p.id > ? ORDER BY p.id`,
      row.id,
      (r) => {
        const post = merged.get(Number(r.id))!;
        post.version = byId.get(Number(r.version_part_id))!;
        post.edited = Boolean(r.edited);
        post.origins = (JSON.parse(r.origins as string) as number[]).map((id) => byId.get(id)!);
      },
    );
  }
  return { node, posts };
}

/** The nodes without parts, in the tree's order. */
export const lowest = (node: Node): Node[] => (node.parts.length ? node.parts.flatMap(lowest) : [node]);
