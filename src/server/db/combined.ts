// The posts of the two sides of a combination and what they said of them (#160).

import { setImmediate } from 'node:timers/promises';
import { isIn, jevWasOffFor, type CombineOperation, type SideState, type SideVerdict } from '../../shared/combine.js';
import type { Id, JevVerdict } from '../../shared/types.js';
import { combinationOf } from '../../shared/madeFrom.js';
import { isUnjudgedReason } from '../../shared/reasons.js';
import { getDb, json, newId, nowIso, type Row } from '../sqlite.js';
import { close, inTransaction, mustStillExist } from './parts.js';
import { originsOfPosts, isMerged, type PostOrigin } from './merged.js';
import { stageOf } from './postPages.js';
import { createSelection, selectionRecord, selectionSnapshot } from './selections.js';
import type { SelectionSnapshot } from '../snapshot.js';

/** The key of a post across collections: its channel and message number. */
export const keyOf = (channelTgId: string, msgId: number): string => `${channelTgId}:${msgId}`;

/** What a side says of one post of its collection. */
export interface SidePost {
  postId: number;
  state: Exclude<SideState, 'never'>;
  prefilter: string | null;
  prefilterReason: string | null;
  jevJson: string | null;
  text: string;
}

/**
 * Every post of a selection's collection with what the selection says of it, by channel and message
 * number. A post it never judged is without an answer. The same text in two channels stays two posts
 * (#162 reports on it): each collection's prefilter dropped repeats only within itself.
 */
export function sidePosts(selectionId: Id): Map<string, SidePost> {
  const rows = getDb()
    .prepare(
      `SELECT p.id, p.channel_tg_id, p.msg_id, p.text, v.prefilter, v.prefilter_reason, v.jev_json, ${stageOf('v')} AS stage
       FROM selections s JOIN collection_posts p ON p.collection_id = s.collection_id
       LEFT JOIN selection_posts v ON v.selection_id = s.id AND v.post_id = p.id
       WHERE s.id = ?`,
    )
    .all(selectionId) as Row[];
  return new Map(
    rows.map((r) => [
      keyOf(r.channel_tg_id as string, Number(r.msg_id)),
      {
        postId: Number(r.id),
        state: r.stage === 'kept' ? 'kept' : r.stage === 'no_answer' ? 'unanswered' : 'left_out',
        prefilter: (r.prefilter as string | null) ?? null,
        prefilterReason: (r.prefilter_reason as string | null) ?? null,
        jevJson: (r.jev_json as string | null) ?? null,
        text: r.text as string,
      },
    ]),
  );
}

/** What the sides of a side that is itself combined said, by that side's post number. */
export interface NestedRow {
  path: string;
  state: string;
  prefilter: string | null;
  prefilterReason: string | null;
  jevJson: string | null;
  otherText: boolean;
}

export function nestedRows(selectionId: Id): Map<number, NestedRow[]> {
  const found = new Map<number, NestedRow[]>();
  for (const r of getDb().prepare('SELECT * FROM combined_sides WHERE selection_id = ?').all(selectionId) as Row[]) {
    const id = Number(r.post_id);
    (found.get(id) ?? found.set(id, []).get(id)!).push({
      path: r.path as string,
      state: r.state as string,
      prefilter: (r.prefilter as string | null) ?? null,
      prefilterReason: (r.prefilter_reason as string | null) ?? null,
      jevJson: (r.jev_json as string | null) ?? null,
      otherText: Boolean(r.other_text),
    });
  }
  return found;
}

const BATCH = 500;

export interface CombinedWrite {
  runId: Id;
  collectionId: Id;
  /** The two sides: they and the collection have to be there still when the selection is made. */
  sides: [Id, Id];
  operation: CombineOperation;
  snapshot: SelectionSnapshot;
  name: string;
  madeName: string;
  posts: [Map<string, SidePost>, Map<string, SidePost>];
}

/**
 * The combined selection with its verdicts, all of it in one transaction or nothing. The rows are
 * first noted in tables of their own connection, in steps, so that the transaction holds the server
 * only for a moment. Every post of the collection gets a row, kept or not, with a reason of its own
 * and no score of its own.
 */
export async function writeCombined(write: CombinedWrite): Promise<{ selectionId: Id; posts: number; kept: number }> {
  const d = getDb();
  const suffix = write.runId.replace(/\W/g, '');
  const [own, sides] = [`temp.combine_posts_${suffix}`, `temp.combine_sides_${suffix}`];
  d.exec(`CREATE TABLE ${own} (post_id INTEGER PRIMARY KEY, kept INTEGER);
    CREATE TABLE ${sides} (post_id INTEGER, path TEXT, state TEXT, prefilter TEXT, prefilter_reason TEXT, jev_json TEXT, other_text INTEGER)`);
  try {
    const target = d
      .prepare('SELECT id, channel_tg_id, msg_id, text FROM collection_posts WHERE collection_id = ? ORDER BY id')
      .all(write.collectionId) as Row[];
    const nested = write.sides.map(nestedRows);
    const addPost = d.prepare(`INSERT INTO ${own} VALUES (?, ?)`);
    const addSide = d.prepare(`INSERT INTO ${sides} VALUES (?, ?, ?, ?, ?, ?, ?)`);
    let kept = 0;
    for (let at = 0; at < target.length; at += BATCH) {
      inTransaction(() => {
        for (const r of target.slice(at, at + BATCH)) {
          const id = Number(r.id);
          const key = keyOf(r.channel_tg_id as string, Number(r.msg_id));
          const said = write.posts.map((p) => p.get(key));
          const isKept = isIn(write.operation, said[0]?.state ?? 'never', said[1]?.state ?? 'never');
          if (isKept) kept++;
          addPost.run(id, isKept ? 1 : 0);
          said.forEach((side, i) => {
            if (!side) return;
            const otherText = side.text !== r.text;
            addSide.run(id, String(i), side.state, side.prefilter, side.prefilterReason, side.jevJson, otherText ? 1 : 0);
            for (const below of nested[i]!.get(side.postId) ?? []) {
              addSide.run(id, `${i}.${below.path}`, below.state, below.prefilter, below.prefilterReason, below.jevJson, otherText || below.otherText ? 1 : 0);
            }
          });
        }
      });
      await setImmediate();
    }
    const selectionId = inTransaction(() => {
      for (const side of write.sides) mustStillExist('selection', side);
      mustStillExist('collection', write.collectionId);
      const id = createSelection(write.collectionId, write.snapshot, write.name, write.madeName);
      const verdict = (keep: 0 | 1, reason: string) => JSON.stringify({ relevance: keep, signal: keep, kind: null, keep: keep === 1, reason });
      d.prepare(
        `INSERT INTO selection_posts (selection_id, post_id, prefilter, prefilter_reason, jev_json)
         SELECT ?, post_id, 'keep', NULL, CASE kept WHEN 1 THEN ? ELSE ? END FROM ${own}`,
      ).run(id, verdict(1, 'combined'), verdict(0, 'not_combined'));
      d.prepare(
        `INSERT INTO combined_sides (selection_id, post_id, path, state, prefilter, prefilter_reason, jev_json, other_text)
         SELECT ?, post_id, path, state, prefilter, prefilter_reason, jev_json, other_text FROM ${sides}`,
      ).run(id);
      close('selection', id, 'finished');
      d.prepare('UPDATE runs SET selection_id = ?, collection_id = ?, updated_at = ? WHERE id = ?').run(id, write.collectionId, nowIso(), write.runId);
      return id;
    });
    return { selectionId, posts: target.length, kept };
  } finally {
    d.exec(`DROP TABLE ${own}; DROP TABLE ${sides}`);
  }
}

/** The run of a combination: it names its collection once it is known and its selection once it is made. */
export function createCombineRun(projectId: Id, stats: { combine?: { sides: Id[] } }): Id {
  const id = newId('run');
  const ts = nowIso();
  inTransaction(() => {
    for (const side of stats.combine!.sides) mustStillExist('selection', side);
    getDb()
      .prepare(`INSERT INTO runs (id, project_id, status, phase, stats_json, created_at, updated_at, kind) VALUES (?, ?, 'running', 'queued', ?, ?, ?, 'combine')`)
      .run(id, projectId, JSON.stringify(stats), ts, ts);
  });
  return id;
}

/** What each side of a combined selection said of posts, as a tree, by the posts' numbers. */
export function sidesOfPosts(selectionId: Id, postIds: number[]): Map<number, SideVerdict[]> {
  const combination = combinationOf(selectionSnapshot(selectionId));
  const found = new Map<number, SideVerdict[]>();
  if (!combination) return found;
  const rows = getDb()
    .prepare('SELECT * FROM combined_sides WHERE selection_id = ? AND post_id IN (SELECT value FROM json_each(?))')
    .all(selectionId, JSON.stringify(postIds)) as Row[];
  const by = new Map<string, Row>(rows.map((r) => [`${Number(r.post_id)}/${r.path as string}`, r]));
  const verdictsOf = (post: number, sides: typeof combination.sides, path: string): SideVerdict[] =>
    sides.map((side, i) => {
      const at = `${path}${i}`;
      const r = by.get(`${post}/${at}`);
      const below = side.madeBy.kind === 'combined' ? verdictsOf(post, side.madeBy.combination.sides, `${at}.`) : undefined;
      if (!r) return { name: side.shortName, state: 'never', reason: null, jev: null, ...(below ? { sides: below } : {}) };
      const jev = json<JevVerdict | null>(r.jev_json, null);
      const reason = r.prefilter === 'drop' ? ((r.prefilter_reason as string | null) ?? null) : (jev?.reason ?? null);
      return {
        name: side.shortName,
        state: r.state as SideState,
        reason,
        // Where nothing was judged, the stored numbers are no scores.
        jev: jev && !isUnjudgedReason(jev.reason) && !jevWasOffFor(side.madeBy) ? { relevance: jev.relevance, signal: jev.signal } : null,
        ...(r.other_text ? { otherText: true as const } : {}),
        ...(below ? { sides: below } : {}),
      };
    });
  for (const id of postIds) found.set(id, verdictsOf(id, combination.sides, ''));
  return found;
}

/** The origin of a post by what the sides said of it: those that kept it. */
export const originOfSides = (said: SideVerdict[]): PostOrigin => ({
  names: said.filter((s) => s.state === 'kept').map((s) => s.name),
  edited: said.some((s) => s.otherText === true),
});

/**
 * The origins of posts that a selection holds, by their numbers: of a combined selection the sides
 * that kept the post, and else, of a merged collection, its parts. #162 uses it for both.
 */
export function originsOfSelection(selectionId: Id, postIds: number[]): Map<number, PostOrigin> {
  const sides = sidesOfPosts(selectionId, postIds);
  if (sides.size > 0) return new Map([...sides].map(([id, said]) => [id, originOfSides(said)]));
  const collectionId = selectionRecord(selectionId)?.collectionId;
  return collectionId && isMerged(collectionId) ? originsOfPosts(collectionId, postIds) : new Map();
}
