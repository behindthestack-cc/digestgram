// Writing a merged collection: all of it in one transaction, or nothing (#159). The posts are first
// noted in tables of their own connection, in steps, so that the transaction copies them in a few
// statements and holds the server only for a moment.

import { setImmediate } from 'node:timers/promises';
import type { Merged, Node, Read } from './mergeTree.js';
import type { Id } from '../../shared/types.js';
import { getDb, newId, nowIso } from '../sqlite.js';
import { DeletedMeanwhile, inTransaction, mustStillExist } from './parts.js';
import { writePartReadings } from './readings.js';

const BATCH = 500;

export interface MergedWrite {
  projectId: Id;
  runId: Id;
  sources: Read[];
  merged: Merged;
  status: 'finished' | 'incomplete';
  snapshot: string;
  readAt: string;
  /** Waited for before the collection is written: it never settles where nothing may be stored any more. */
  mayStore(): Promise<void>;
}

/** Every node of the sources' trees, a part's own parts after it. */
const allNodes = (nodes: Node[]): Node[] => nodes.flatMap((n) => [n, ...allNodes(n.parts)]);

export async function writeMerged({ projectId, runId, sources, merged, status, snapshot, readAt, mayStore }: MergedWrite): Promise<Id> {
  const nodes = allNodes(sources.map((s) => s.node));
  const number = new Map(nodes.map((n, i) => [n, i]));
  const suffix = runId.replace(/\W/g, '');
  const [posts, origins, parts] = [`temp.merge_posts_${suffix}`, `temp.merge_origins_${suffix}`, `temp.merge_parts_${suffix}`];
  const d = getDb();
  d.exec(`CREATE TABLE ${posts} (ord INTEGER PRIMARY KEY, source_post INTEGER, version INTEGER, edited INTEGER);
    CREATE TABLE ${origins} (ord INTEGER, node INTEGER);
    CREATE TABLE ${parts} (node INTEGER PRIMARY KEY, part_id INTEGER)`);
  try {
    const addPost = d.prepare(`INSERT INTO ${posts} VALUES (?, ?, ?, ?)`);
    const addOrigin = d.prepare(`INSERT INTO ${origins} VALUES (?, ?)`);
    for (let at = 0; at < merged.posts.length; at += BATCH) {
      inTransaction(() =>
        merged.posts.slice(at, at + BATCH).forEach((p, i) => {
          addPost.run(at + i, p.sourcePostId, number.get(p.version)!, p.edited ? 1 : 0);
          for (const origin of p.origins) addOrigin.run(at + i, number.get(origin)!);
        }),
      );
      await setImmediate();
    }
    await mayStore();
    return inTransaction(() => {
      for (const source of sources) mustStillExist('collection', source.node.sourceId);
      const id = newId('col');
      d.prepare('INSERT INTO collections (id, project_id, status, snapshot, created_at, read_ended) VALUES (?, ?, ?, ?, ?, ?)').run(
        id,
        projectId,
        status,
        snapshot,
        nowIso(),
        JSON.stringify({ origin: 'recorded', recorded: readAt }),
      );
      writeParts(id, sources.map((s) => s.node), null, number, parts);
      writeChannels(id, merged);
      // The posts get the numbers from here on in their order, so that the rows about them need no look-up.
      const first = Number((d.prepare('SELECT coalesce(max(id), 0) + 1 AS n FROM collection_posts').get() as { n: number }).n);
      const { changes } = d
        .prepare(
          `INSERT INTO collection_posts (id, collection_id, channel_tg_id, msg_id, date, text, views, forwards, is_forward, has_media, links_json, comments, reactions_json)
           SELECT ? + t.ord, ?, p.channel_tg_id, p.msg_id, p.date, p.text, p.views, p.forwards, p.is_forward, p.has_media, p.links_json, p.comments, p.reactions_json
           FROM ${posts} t JOIN collection_posts p ON p.id = t.source_post ORDER BY t.ord`,
        )
        .run(first, id);
      // A post that went away with its source between the reading and now would be missing silently.
      if (Number(changes) !== merged.posts.length) throw new DeletedMeanwhile('A collection that was being merged changed meanwhile. Nothing was made.');
      d.prepare(`INSERT INTO merged_posts (post_id, version_part_id, edited) SELECT ? + t.ord, m.part_id, t.edited FROM ${posts} t JOIN ${parts} m ON m.node = t.version`).run(first);
      d.prepare(`INSERT INTO post_origins (post_id, part_id) SELECT ? + o.ord, m.part_id FROM ${origins} o JOIN ${parts} m ON m.node = o.node`).run(first);
      d.prepare('UPDATE runs SET collection_id = ?, updated_at = ? WHERE id = ?').run(id, nowIso(), runId);
      return id;
    });
  } finally {
    d.exec(`DROP TABLE ${posts}; DROP TABLE ${origins}; DROP TABLE ${parts}`);
  }
}

function writeParts(collectionId: Id, nodes: Node[], parent: number | null, number: Map<Node, number>, table: string): void {
  const d = getDb();
  const add = d.prepare(
    `INSERT INTO collection_parts (collection_id, parent_id, place, source_id, source_name, short_name, status, snapshot, read_at, source_created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const note = d.prepare(`INSERT INTO ${table} VALUES (?, ?)`);
  nodes.forEach((n, place) => {
    const { lastInsertRowid } = add.run(
      collectionId,
      parent,
      place,
      n.sourceId,
      n.name,
      n.shortName,
      n.status === 'finished' ? 'finished' : 'incomplete',
      n.snapshot,
      n.readAt,
      n.createdAt,
    );
    const id = Number(lastInsertRowid);
    note.run(number.get(n)!, id);
    if (n.parts.length) return writeParts(collectionId, n.parts, id, number, table);
    const channel = d.prepare(
      `INSERT INTO part_channels (part_id, tg_id, username, title, about, participants, depth, discovered_via, status, score, reason, stats_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const c of n.walk!.channels) {
      channel.run(id, c.tgId, c.username, c.title, c.about, c.participants, c.depth, c.discoveredVia, c.status, c.score, c.reason, JSON.stringify(c.stats));
    }
    const edge = d.prepare('INSERT OR IGNORE INTO part_edges (part_id, from_tg_id, to_tg_id) VALUES (?, ?, ?)');
    for (const e of n.walk!.edges) edge.run(id, e.from, e.to);
    writePartReadings(id, n.walk!.readings);
  });
}

function writeChannels(collectionId: Id, { channels, edges }: Merged): void {
  const d = getDb();
  const channel = d.prepare(
    `INSERT INTO collection_channels (collection_id, tg_id, username, title, about, participants, depth, discovered_via, status, score, reason, stats_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const c of channels) {
    channel.run(collectionId, c.tgId, c.username, c.title, c.about, c.participants, c.depth, c.discoveredVia, c.status, c.score, c.reason, JSON.stringify(c.stats));
  }
  const edge = d.prepare('INSERT OR IGNORE INTO collection_edges (collection_id, from_tg_id, to_tg_id) VALUES (?, ?, ?)');
  for (const e of edges) edge.run(collectionId, e.from, e.to);
}

