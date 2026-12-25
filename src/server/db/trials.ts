// The trials of questions (#110). They are not analyses and have a table of their own, so that no
// query of the analyses finds them.

import { getDb, json, newId, nowIso, type Row } from '../sqlite.js';
import { inTransaction, mustStillExist } from './parts.js';
import { postUrl } from './posts.js';
import type { PartResult } from '../readers/read.js';
import { passageKey, type FindingRow } from '../questions/answer.js';
import type { ReadingState } from '../../shared/reading.js';
import type { TrialPost } from '../../shared/trials.js';
import type { Id, RunStats } from '../../shared/types.js';

/** How many trials of a selection are kept: the pages need only the last ones. */
export const TRIALS_KEPT = 10;

export interface TrialPart {
  posts: number[];
  state: ReadingState;
  error: string | null;
  rows: FindingRow[];
  /** The posts that were read of a part that was halved and isn't read whole. */
  read?: number[];
  /** Where each of `posts` is an entry with comments: how many it asks about, and how many of the part were read. */
  comments?: { asked: number[]; read: number };
}

export interface TrialRecord {
  id: Id;
  runId: Id;
  selectionId: Id;
  draw: number;
  selectionPosts: number;
  snapshot: string;
  parts: TrialPart[];
}

/** A new run that tries a question, with its trial and every part not yet reached. Older trials of the selection go. */
export function createTrialRun(job: {
  projectId: Id;
  collectionId: Id;
  selectionId: Id;
  stats: RunStats;
  snapshot: unknown;
  draw: number;
  selectionPosts: number;
  /** The posts of each part. */
  parts: number[][];
  /** With comments, how many each of those asks about. */
  comments?: number[][];
}): { runId: Id; trialId: Id } {
  const runId = newId('run');
  const trialId = newId('try');
  const ts = nowIso();
  inTransaction(() => {
    mustStillExist('selection', job.selectionId);
    const d = getDb();
    d.prepare(
      `INSERT INTO runs (id, project_id, status, phase, stats_json, created_at, updated_at, collection_id, selection_id, kind)
       VALUES (?, ?, 'running', 'queued', ?, ?, ?, ?, ?, 'trial')`,
    ).run(runId, job.projectId, JSON.stringify(job.stats), ts, ts, job.collectionId, job.selectionId);
    const parts: TrialPart[] = job.parts.map((posts, i) => ({
      posts,
      state: 'not_reached',
      error: null,
      rows: [],
      ...(job.comments ? { comments: { asked: job.comments[i]!, read: 0 } } : {}),
    }));
    d.prepare(
      'INSERT INTO trials (id, selection_id, run_id, draw, selection_posts, snapshot, parts_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(trialId, job.selectionId, runId, job.draw, job.selectionPosts, JSON.stringify(job.snapshot), JSON.stringify(parts), ts);
    d.prepare(
      `DELETE FROM trials WHERE selection_id = ?1
         AND id NOT IN (SELECT id FROM trials WHERE selection_id = ?1 ORDER BY created_at DESC, rowid DESC LIMIT ${TRIALS_KEPT})
         AND NOT EXISTS (SELECT 1 FROM runs r WHERE r.id = trials.run_id AND r.status = 'running')`,
    ).run(job.selectionId);
  });
  return { runId, trialId };
}

/** Null when there is none, also when its selection was deleted. */
export function trialRecord(id: Id): TrialRecord | null {
  const row = getDb().prepare('SELECT * FROM trials WHERE id = ?').get(id) as Row | undefined;
  if (!row) return null;
  return {
    id,
    runId: row.run_id as string,
    selectionId: row.selection_id as string,
    draw: Number(row.draw),
    selectionPosts: Number(row.selection_posts),
    snapshot: row.snapshot as string,
    parts: json<TrialPart[]>(row.parts_json, []),
  };
}

/** The posts of a part that were read. */
export const readIn = ({ state, posts, read }: TrialPart): number[] => (state === 'read' ? posts : read ?? []);

/** Stores what one request said of the posts `from` to `to` (excluded) of a part, the whole part or a piece of it. */
export function saveTrialPiece(trialId: Id, { number, state, error, rows }: PartResult<FindingRow>, { from, to }: { from: number; to: number }): void {
  inTransaction(() => {
    const trial = trialRecord(trialId);
    const part = trial?.parts[number - 1];
    if (!trial || !part) throw new Error('The selection was deleted while it was read.');
    // A post or a comment that stands in several entries is read as often: what one said of a passage stays.
    const said = new Set(trial.parts.flatMap((p) => p.rows).map(passageKey));
    if (part.comments && state === 'read') part.comments.read += part.comments.asked.slice(from, to).reduce((a, b) => a + b, 0);
    part.rows = [...part.rows, ...(part.comments ? rows.filter((r) => !said.has(passageKey(r))) : rows)].sort((a, b) => a.position - b.position);
    const read = [...readIn(part), ...(state === 'read' ? part.posts.slice(from, to) : [])];
    if (read.length === part.posts.length) Object.assign(part, { state: 'read', error: null, read: undefined });
    else {
      if (read.length > 0) part.read = read;
      // What failed isn't hidden by another piece that was read or wasn't reached.
      if (state === 'failed' || (state === 'not_reached' && part.state !== 'failed')) Object.assign(part, { state, error });
    }
    getDb().prepare('UPDATE trials SET parts_json = ? WHERE id = ?').run(JSON.stringify(trial.parts), trialId);
  });
}

/** Stored posts with their channel and link, by their ids. */
export function trialPosts(ids: number[]): Map<number, TrialPost> {
  const rows = getDb()
    .prepare(
      `SELECT p.id, p.msg_id, p.date, p.channel_tg_id, p.text, c.title, c.username
       FROM collection_posts p
       LEFT JOIN collection_channels c ON c.collection_id = p.collection_id AND c.tg_id = p.channel_tg_id
       WHERE p.id IN (SELECT value FROM json_each(?))`,
    )
    .all(JSON.stringify(ids)) as Row[];
  return new Map(
    rows.map((r) => [
      Number(r.id),
      {
        postId: Number(r.id),
        channelId: r.channel_tg_id as string,
        channel: (r.title as string | null) ?? (r.channel_tg_id as string),
        date: Number(r.date),
        text: r.text as string,
        url: postUrl(r.username as string | null, r.channel_tg_id as string, Number(r.msg_id)),
      },
    ]),
  );
}

/** What the trials of a selection asked and got, the newest first; none that is still running. */
export function finishedTrials(selectionId: Id): { snapshot: string; parts: TrialPart[]; inputTokens: number; outputTokens: number }[] {
  const rows = getDb()
    .prepare(
      `SELECT t.snapshot, t.parts_json, json_extract(r.stats_json, '$.cost.chatOutputTokens') AS output,
              json_extract(r.stats_json, '$.cost.chatInputTokens') AS input
       FROM trials t JOIN runs r ON r.id = t.run_id
       WHERE t.selection_id = ? AND r.status != 'running' ORDER BY t.created_at DESC, t.rowid DESC`,
    )
    .all(selectionId) as Row[];
  return rows.map((r) => ({ snapshot: r.snapshot as string, parts: json<TrialPart[]>(r.parts_json, []), inputTokens: Number(r.input ?? 0), outputTokens: Number(r.output ?? 0) }));
}
