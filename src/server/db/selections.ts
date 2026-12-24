// Selections: their verdicts and snapshot.

import type { Id, JevVerdict, LlmVerdict } from '../../shared/types.js';
import { parseSelectionSnapshot, type SelectionSnapshot } from '../snapshot.js';
import { getDb, newId, nowIso, type Row } from '../sqlite.js';
import { mustBeBeingMade, type PartStatus } from './parts.js';

/** A new selection of a collection, with no verdicts yet. A collection can have any number of them. */
export function createSelection(collectionId: Id, snapshot?: SelectionSnapshot): Id {
  const id = newId('sel');
  getDb()
    .prepare('INSERT INTO selections (id, collection_id, status, snapshot, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(id, collectionId, 'being_made' satisfies PartStatus, snapshot ? JSON.stringify(snapshot) : null, nowIso());
  return id;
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
