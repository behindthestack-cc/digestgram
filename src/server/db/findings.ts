// What is done with a question's findings after they were stored: excluding them by hand, taking
// them over into a new analysis, and the post behind one.
//
// An exclusion is a mark beside a finding, not a change of the result (ADR 0003): the finding, its
// quote, its check and the written answer stay as they were, the mark has its time and reason and can
// be taken back. What the mark changes is only what is counted and sent from now on, which is why it
// may be set on a finished analysis, where nothing else can.

import { getDb, newId, nowIso, type Row } from '../sqlite.js';
import { inTransaction, mustStillExist } from './parts.js';
import { postUrl } from './posts.js';
import { commentUrl, setComments } from './commentEntries.js';
import { numbersInPost, type SetComment } from '../readers/entries.js';
import type { Side } from '../../shared/commentSide.js';
import type { CommentWriter, FindingPost } from '../../shared/questions.js';
import type { Id, RunStats } from '../../shared/types.js';

/**
 * Marks the findings with these numbers, or takes the mark back, and returns the numbers that changed
 * so that the change can be undone. A reason replaces the one of a finding that is excluded already, an
 * empty one takes it away, and null leaves it.
 */
export function setExcluded(analysisId: Id, numbers: number[], excluded: boolean, reason: string | null): number[] {
  return inTransaction(() => {
    const d = getDb();
    const list = JSON.stringify(numbers);
    const changed = (
      d
        .prepare('SELECT number FROM findings WHERE analysis_id = ? AND excluded = ? AND number IN (SELECT value FROM json_each(?)) ORDER BY number')
        .all(analysisId, excluded ? 0 : 1, list) as Row[]
    ).map((r) => Number(r.number));
    if (excluded) {
      d.prepare(
        `UPDATE findings SET excluded = 1, excluded_at = COALESCE(excluded_at, ?), excluded_reason = NULLIF(COALESCE(?, excluded_reason), '')
         WHERE analysis_id = ? AND number IN (SELECT value FROM json_each(?))`,
      ).run(nowIso(), reason, analysisId, list);
    } else {
      d.prepare(
        'UPDATE findings SET excluded = 0, excluded_at = NULL, excluded_reason = NULL WHERE analysis_id = ? AND number IN (SELECT value FROM json_each(?))',
      ).run(analysisId, list);
    }
    return changed;
  });
}

/**
 * A new analysis of the same selection with all of this one's parts and findings, their numbers,
 * checks and exclusions, and a run that will write its answer. Nothing of the first one changes.
 * `missing` says why its parts weren't reached: the new one has no reading run to say it.
 */
export function createRewriteRun(job: {
  madeFromId: Id;
  projectId: Id;
  collectionId: Id;
  selectionId: Id;
  stats: RunStats;
  snapshot: unknown;
  missing: string | null;
}): { runId: Id; analysisId: Id } {
  const runId = newId('run');
  const analysisId = newId('ana');
  const ts = nowIso();
  inTransaction(() => {
    mustStillExist('selection', job.selectionId);
    const d = getDb();
    d.prepare(
      "INSERT INTO analyses (id, selection_id, kind, status, created_at, snapshot, made_from_id) VALUES (?, ?, 'question', 'unfinished', ?, ?, ?)",
    ).run(analysisId, job.selectionId, ts, JSON.stringify(job.snapshot), job.madeFromId);
    // Every column of a part and a finding is taken over, also those that are added later.
    const columnsOf = (table: string) =>
      (d.prepare('SELECT name FROM pragma_table_info(?) WHERE name NOT IN (\'id\', \'analysis_id\')').all(table) as Row[]).map((c) => c.name as string);
    const parts = columnsOf('analysis_parts');
    const why = parts.map((c) => (c === 'error' ? "CASE WHEN state = 'read' THEN error ELSE COALESCE(error, ?) END" : c));
    d.prepare(`INSERT INTO analysis_parts (analysis_id, ${parts.join(', ')}) SELECT ?, ${why.join(', ')} FROM analysis_parts WHERE analysis_id = ?`).run(
      analysisId,
      job.missing,
      job.madeFromId,
    );
    const findings = columnsOf('findings').join(', ');
    d.prepare(`INSERT INTO findings (analysis_id, ${findings}) SELECT ?, ${findings} FROM findings WHERE analysis_id = ? ORDER BY part, position`).run(
      analysisId,
      job.madeFromId,
    );
    d.prepare(
      `INSERT INTO taken_over_posts (analysis_id, post_id, from_analysis_id, from_name, read_at)
       SELECT ?, post_id, from_analysis_id, from_name, read_at FROM taken_over_posts WHERE analysis_id = ?`,
    ).run(analysisId, job.madeFromId);
    d.prepare(
      `INSERT INTO runs (id, project_id, status, phase, stats_json, created_at, updated_at, collection_id, selection_id, analysis_id, kind)
       VALUES (?, ?, 'running', 'queued', ?, ?, ?, ?, ?, ?, 'question')`,
    ).run(runId, job.projectId, JSON.stringify(job.stats), ts, ts, job.collectionId, job.selectionId, analysisId);
  });
  return { runId, analysisId };
}

/** The stored post of a finding; null when there is no such finding or the reader named no post of its part. */
export function findingPost(analysisId: Id, number: number): FindingPost | null {
  const r = getDb()
    .prepare(
      `SELECT p.text, p.date, p.views, p.msg_id, p.channel_tg_id, c.title, c.username, col.created_at AS captured_at,
         f.comment_msg_id, f.comment_side, f.post_id, json_extract(a.snapshot, '$.comments.setId') AS set_id
       FROM findings f
       JOIN analyses a ON a.id = f.analysis_id
       JOIN collection_posts p ON p.id = f.post_id
       JOIN collections col ON col.id = p.collection_id
       LEFT JOIN collection_channels c ON c.collection_id = p.collection_id AND c.tg_id = p.channel_tg_id
       WHERE f.analysis_id = ? AND f.number = ?`,
    )
    .get(analysisId, number) as Row | undefined;
  if (!r) return null;
  const url = postUrl(r.username as string | null, r.channel_tg_id as string, Number(r.msg_id));
  return {
    ...(r.comment_msg_id !== null && {
      comment: withSide(commentBeside(r.set_id as Id, Number(r.post_id), Number(r.comment_msg_id), url), r.comment_side as Side | null),
    }),
    channel: (r.title as string | null) ?? (r.channel_tg_id as string),
    date: Number(r.date),
    capturedAt: r.captured_at as string,
    views: Number(r.views),
    url,
    text: r.text as string,
  };
}

const withSide = (comment: NonNullable<FindingPost['comment']>, side: Side | null): NonNullable<FindingPost['comment']> =>
  side === null || 'deleted' in comment ? comment : { ...comment, side };

/** The stored comment of a finding, with the one it answers. */
function commentBeside(setId: Id, postId: number, msgId: number, postLink: string): NonNullable<FindingPost['comment']> {
  const comments = setComments(setId, postId).get(postId) ?? [];
  const comment = comments.find((c) => c.msgId === msgId);
  if (!comment) return { deleted: true };
  const numbers = numbersInPost(comments);
  const writer = (c: SetComment): CommentWriter => ({ by: c.sender, ...(c.sender === 'commenter' && { commenter: numbers.get(c.commenter!)! }) });
  const answered = comments.find((c) => c.msgId === comment.replyTo);
  return {
    ...writer(comment),
    date: comment.date,
    url: commentUrl(postLink, msgId),
    text: comment.text,
    answers: comment.replyTo === null ? null : !answered ? 'not_read' : !answered.text.trim() ? 'no_words' : { ...writer(answered), text: answered.text },
  };
}
