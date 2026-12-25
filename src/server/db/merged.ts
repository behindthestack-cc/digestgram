// What a merged collection was made from: its parts, their walks and the origins of its posts (#159).

import type { PartState } from '../../shared/collections.js';
import type { MadeMerged } from '../../shared/merge.js';
import type { Id, JevVerdict } from '../../shared/types.js';
import { getDb, json, type Row } from '../sqlite.js';
import { postUrl } from './posts.js';
import { refreshOfCollection } from './refreshLine.js';

export interface StoredPart {
  id: number;
  parentId: number | null;
  place: number;
  sourceId: Id;
  sourceName: string;
  shortName: string;
  status: PartState;
  snapshot: string | null;
  readAt: string;
  readFrom: string | null;
  sourceCreatedAt: string;
}

/** Every part of a merged collection, a part's own parts after it; none for any other. */
export function partsOf(collectionId: Id): StoredPart[] {
  return (getDb().prepare('SELECT * FROM collection_parts WHERE collection_id = ? ORDER BY parent_id IS NOT NULL, place, id').all(collectionId) as Row[]).map((r) => ({
    id: Number(r.id),
    parentId: r.parent_id === null ? null : Number(r.parent_id),
    place: Number(r.place),
    sourceId: r.source_id as string,
    sourceName: r.source_name as string,
    shortName: r.short_name as string,
    status: r.status as PartState,
    snapshot: (r.snapshot as string | null) ?? null,
    readAt: r.read_at as string,
    readFrom: (r.read_from as string | null) ?? null,
    sourceCreatedAt: r.source_created_at as string,
  }));
}

export const isMerged = (collectionId: Id): boolean =>
  getDb().prepare('SELECT 1 FROM collection_parts WHERE collection_id = ? LIMIT 1').get(collectionId) !== undefined;

/** The short names of a merged collection's parts, in their order; null for any other collection. */
export function mergedNames(collectionId: Id): string[] | null {
  const rows = getDb()
    .prepare('SELECT short_name FROM collection_parts WHERE collection_id = ? AND parent_id IS NULL ORDER BY place')
    .all(collectionId) as Row[];
  return rows.length ? rows.map((r) => r.short_name as string) : null;
}

/** The part of the merge above each part, by the part's id. */
export function topPartOf(parts: StoredPart[]): Map<number, StoredPart> {
  const byId = new Map(parts.map((p) => [p.id, p]));
  return new Map(
    parts.map((p) => {
      let top = p;
      while (top.parentId !== null) top = byId.get(top.parentId)!;
      return [p.id, top];
    }),
  );
}

/**
 * The collections whose stored answers may count for a selection of this one: itself, every
 * collection it was made from, at whatever depth, and what it is the refresh of with what that was
 * made from (#161), as far as they still exist.
 */
export function collectionsWhoseAnswersCount(collectionId: Id): Id[] {
  const sources = getDb().prepare('SELECT DISTINCT p.source_id AS id FROM collection_parts p JOIN collections c ON c.id = p.source_id WHERE p.collection_id = ?');
  const found = [collectionId];
  const seen = new Set(found);
  for (let at = 0; at < found.length; at++) {
    const of = refreshOfCollection(found[at]!);
    const before = [...(of ? [of.id, ...(of.also ?? [])] : []), ...(sources.all(found[at]!) as Row[]).map((r) => r.id as string)];
    for (const id of before) {
      if (seen.has(id) || !getDb().prepare('SELECT 1 FROM collections WHERE id = ?').get(id)) continue;
      seen.add(id);
      found.push(id);
    }
  }
  return found;
}

/**
 * The merged collections made of exactly these sources, the newest first; #160 looks here before it
 * merges again.
 */
export function mergedFrom(sourceIds: Id[]): MadeMerged[] {
  const wanted = [...sourceIds].sort().join('\n');
  const rows = getDb()
    .prepare(
      `SELECT p.collection_id AS id, p.source_id, p.short_name, c.created_at FROM collection_parts p
       JOIN collections c ON c.id = p.collection_id
       WHERE p.parent_id IS NULL ORDER BY c.created_at DESC, c.rowid DESC, p.place`,
    )
    .all() as Row[];
  const found = new Map<Id, { ids: string[]; names: string[] }>();
  for (const r of rows) {
    const one = found.get(r.id as string) ?? { ids: [], names: [] };
    one.ids.push(r.source_id as string);
    one.names.push(r.short_name as string);
    found.set(r.id as string, one);
  }
  return [...found].filter(([, p]) => p.ids.sort().join('\n') === wanted).map(([id, p]) => ({ id, names: p.names }));
}

/** The merged collections that were made from this one, at whatever depth. */
export function madeFromCollection(collectionId: Id): MadeMerged[] {
  const rows = getDb()
    .prepare(
      `SELECT c.id FROM collections c WHERE c.id IN (SELECT collection_id FROM collection_parts WHERE source_id = ?) ORDER BY c.created_at, c.rowid`,
    )
    .all(collectionId) as Row[];
  return rows.map((r) => ({ id: r.id as string, names: mergedNames(r.id as string)! }));
}

export interface PostOrigin {
  names: string[];
  edited: boolean;
}

/** The origins of posts of a merged collection, by their numbers: the parts of the merge that had them. */
export function originsOfPosts(collectionId: Id, postIds: number[]): Map<number, PostOrigin> {
  const parts = partsOf(collectionId);
  const tops = topPartOf(parts);
  const list = JSON.stringify(postIds);
  const found = new Map<number, { places: Set<number>; edited: boolean }>();
  for (const r of getDb()
    .prepare(
      `SELECT o.post_id, o.part_id, m.edited FROM post_origins o JOIN merged_posts m ON m.post_id = o.post_id
       WHERE o.post_id IN (SELECT value FROM json_each(?))`,
    )
    .all(list) as Row[]) {
    const id = Number(r.post_id);
    const one = found.get(id) ?? { places: new Set<number>(), edited: Boolean(r.edited) };
    one.places.add(tops.get(Number(r.part_id))!.place);
    found.set(id, one);
  }
  const names = new Map(parts.filter((p) => p.parentId === null).map((p) => [p.place, p.shortName]));
  return new Map([...found].map(([id, o]) => [id, { names: [...o.places].sort((a, b) => a - b).map((p) => names.get(p)!), edited: o.edited }]));
}

/**
 * The answers of a selection of another collection to the posts that `collectionId` has too, by
 * that collection's post numbers, with the text the answer was given to.
 */
export function answersElsewhere(selectionId: Id, collectionId: Id): { postId: number; text: string; jev: JevVerdict }[] {
  return (
    getDb()
      .prepare(
        `SELECT mine.id AS post_id, theirs.text, v.jev_json FROM selection_posts v
         JOIN collection_posts theirs ON theirs.id = v.post_id
         JOIN collection_posts mine ON mine.collection_id = ? AND mine.channel_tg_id = theirs.channel_tg_id AND mine.msg_id = theirs.msg_id
         WHERE v.selection_id = ? AND v.jev_json IS NOT NULL`,
      )
      .all(collectionId, selectionId) as Row[]
  ).map((r) => ({ postId: Number(r.post_id), text: r.text as string, jev: json<JevVerdict | null>(r.jev_json, null)! }));
}

/** What the examples of a preview show of posts of a collection that has no verdicts to show them by. */
export function postsOfCollection(collectionId: Id, ids: number[]): { id: number; channelTgId: string; channelTitle: string | undefined; date: number; text: string; url: string }[] {
  return (
    getDb()
      .prepare(
        `SELECT p.id, p.channel_tg_id, p.msg_id, p.date, p.text, c.title, c.username FROM collection_posts p
         LEFT JOIN collection_channels c ON c.collection_id = p.collection_id AND c.tg_id = p.channel_tg_id
         WHERE p.collection_id = ? AND p.id IN (SELECT value FROM json_each(?))`,
      )
      .all(collectionId, JSON.stringify(ids)) as Row[]
  ).map((r) => ({
    id: Number(r.id),
    channelTgId: r.channel_tg_id as string,
    channelTitle: (r.title as string | null) ?? undefined,
    date: r.date as number,
    text: r.text as string,
    url: postUrl(r.username as string | null, r.channel_tg_id as string, r.msg_id as number),
  }));
}

/** The short names of the parts of a merged collection that were incomplete when merged. */
export function incompletePartsOf(collectionId: Id): string[] {
  return (getDb().prepare("SELECT short_name FROM collection_parts WHERE collection_id = ? AND parent_id IS NULL AND status = 'incomplete' ORDER BY place").all(collectionId) as Row[]).map(
    (r) => r.short_name as string,
  );
}
