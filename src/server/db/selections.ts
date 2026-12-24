// Selections: their verdicts and snapshot.

import type { PartState } from '../../shared/collections.js';
import type { Id, JevVerdict, LlmVerdict } from '../../shared/types.js';
import { parseSelectionSnapshot, type SelectionSnapshot } from '../snapshot.js';
import { getDb, json, newId, nowIso, type Row } from '../sqlite.js';
import { allJudged, close, inTransaction, mustBeBeingMade } from './parts.js';

/** A new selection of a collection, with no verdicts yet. A collection can have any number of them. */
export function createSelection(collectionId: Id, snapshot?: SelectionSnapshot, name?: string, madeName = name): Id {
  const id = newId('sel');
  getDb()
    .prepare('INSERT INTO selections (id, collection_id, status, snapshot, created_at, name, made_name) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(id, collectionId, 'being_made' satisfies PartState, snapshot ? JSON.stringify(snapshot) : null, nowIso(), name ?? null, madeName ?? null);
  return id;
}

/** Where a selection belongs and what state it is in; null when there is none. */
export function selectionRecord(selectionId: Id): { collectionId: Id; projectId: Id; status: PartState } | null {
  const row = getDb()
    .prepare(
      `SELECT s.collection_id, c.project_id, s.status FROM selections s
       JOIN collections c ON c.id = s.collection_id WHERE s.id = ?`,
    )
    .get(selectionId) as Row | undefined;
  return row
    ? { collectionId: row.collection_id as string, projectId: row.project_id as string, status: row.status as PartState }
    : null;
}

/** What a selection holds of one post of its collection. */
export interface SelectionPostRow {
  postId: number;
  channelTgId: string;
  /** Null for a post the selection never judged, as after a cancelled walk. */
  prefilter: 'keep' | 'drop' | null;
  prefilterReason: string | null;
  jev: JevVerdict | null;
}

/** Every post of a selection's collection with its verdicts, without the texts, in the order they were read. */
export function selectionPostRows(selectionId: Id): SelectionPostRow[] {
  const rows = getDb()
    .prepare(
      `SELECT p.id, p.channel_tg_id, v.prefilter, v.prefilter_reason, v.jev_json
       FROM selections s
       JOIN collection_posts p ON p.collection_id = s.collection_id
       LEFT JOIN selection_posts v ON v.selection_id = s.id AND v.post_id = p.id
       WHERE s.id = ? ORDER BY p.id`,
    )
    .all(selectionId) as Row[];
  return rows.map((r) => ({
    postId: Number(r.id),
    channelTgId: r.channel_tg_id as string,
    prefilter: (r.prefilter as 'keep' | 'drop' | null) ?? null,
    prefilterReason: (r.prefilter_reason as string | null) ?? null,
    jev: json<JevVerdict | null>(r.jev_json, null),
  }));
}

/**
 * The verdicts of many posts of the selection's collection at once, taken from another selection of
 * it. A post that was never judged there gets no row here either.
 */
export function insertSelectionPosts(selectionId: Id, posts: (SelectionPostRow & { verdict: JevVerdict | null })[]): void {
  inTransaction(() => {
    mustBeBeingMade('selection', selectionId);
    const insert = getDb().prepare(
      'INSERT INTO selection_posts (selection_id, post_id, prefilter, prefilter_reason, jev_json) VALUES (?, ?, ?, ?, ?)',
    );
    for (const p of posts) {
      if (p.prefilter === null) continue;
      insert.run(selectionId, p.postId, p.prefilter, p.prefilterReason, p.verdict ? JSON.stringify(p.verdict) : null);
    }
  });
}

/** Jev's answers to some posts of a selection that is being made, stored as they come. */
export function setJevVerdictsOfPosts(selectionId: Id, answers: { postId: number; verdict: JevVerdict }[]): void {
  inTransaction(() => {
    mustBeBeingMade('selection', selectionId);
    const update = getDb().prepare('UPDATE selection_posts SET jev_json = ? WHERE selection_id = ? AND post_id = ?');
    for (const a of answers) update.run(JSON.stringify(a.verdict), selectionId, a.postId);
  });
}

/** The selections of a collection, the newest first. */
export function selectionIdsOfCollection(collectionId: Id): Id[] {
  const rows = getDb()
    .prepare('SELECT id FROM selections WHERE collection_id = ? ORDER BY created_at DESC, rowid DESC')
    .all(collectionId) as Row[];
  return rows.map((r) => r.id as string);
}

/** The selection has everything it gets: finished when all posts were judged, incomplete when not. */
export function finishSelection(selectionId: Id): void {
  inTransaction(() => close('selection', selectionId, allJudged(selectionId) ? 'finished' : 'incomplete'));
}

/** What shaped a selection; null when there is none or it was made without a snapshot. */
export function selectionSnapshot(selectionId: Id): SelectionSnapshot | null {
  const row = getDb().prepare('SELECT snapshot FROM selections WHERE id = ?').get(selectionId) as Row | undefined;
  return row?.snapshot ? parseSelectionSnapshot(row.snapshot as string) : null;
}

/** The posts of a selection's collection that have this channel and message number. */
const POST_OF_SELECTION = `FROM selections s JOIN collection_posts p ON p.collection_id = s.collection_id
  WHERE s.id = ? AND p.channel_tg_id = ? AND p.msg_id = ?`;

/** Throws when the post is not in the selection's collection. */
export function setPrefilterVerdict(
  selectionId: Id,
  channelTgId: string,
  msgId: number,
  verdict: 'keep' | 'drop',
  reason: string | null,
): void {
  mustBeBeingMade('selection', selectionId);
  const { changes } = getDb()
    .prepare(
      `INSERT INTO selection_posts (selection_id, post_id, prefilter, prefilter_reason)
       SELECT s.id, p.id, ?, ? ${POST_OF_SELECTION}
       ON CONFLICT(selection_id, post_id) DO UPDATE SET
        prefilter = excluded.prefilter, prefilter_reason = excluded.prefilter_reason`,
    )
    .run(verdict, reason, selectionId, channelTgId, msgId);
  if (changes === 0) {
    throw new Error(`Selection ${selectionId} has no post ${msgId} of channel ${channelTgId} to judge.`);
  }
}

/** Jev judges what the prefilter judged: throws when the selection has no prefilter verdict on the post. */
export function setJevVerdict(selectionId: Id, channelTgId: string, msgId: number, verdict: JevVerdict): void {
  mustBeBeingMade('selection', selectionId);
  const { changes } = getDb()
    .prepare(
      `UPDATE selection_posts SET jev_json = ?
       WHERE selection_id = ? AND post_id = (SELECT p.id ${POST_OF_SELECTION})`,
    )
    .run(JSON.stringify(verdict), selectionId, selectionId, channelTgId, msgId);
  if (changes === 0) {
    throw new Error(`Selection ${selectionId} has no prefilter verdict on post ${msgId} of channel ${channelTgId}.`);
  }
}

/** Throws when the analysis is not unfinished, or the post is not in its selection's collection. */
export function setLlmVerdict(analysisId: Id, channelTgId: string, msgId: number, verdict: LlmVerdict): void {
  const { changes } = getDb()
    .prepare(
      `INSERT INTO filter_verdicts (analysis_id, post_id, llm_json)
       SELECT a.id, p.id, ?
       FROM analyses a
       JOIN selections s ON s.id = a.selection_id
       JOIN collection_posts p ON p.collection_id = s.collection_id
       WHERE a.id = ? AND a.status = 'unfinished' AND p.channel_tg_id = ? AND p.msg_id = ?
       ON CONFLICT(analysis_id, post_id) DO UPDATE SET llm_json = excluded.llm_json`,
    )
    .run(JSON.stringify(verdict), analysisId, channelTgId, msgId);
  if (changes === 0) {
    throw new Error(`Analysis ${analysisId} is finished or has no post ${msgId} of channel ${channelTgId} to judge.`);
  }
}
