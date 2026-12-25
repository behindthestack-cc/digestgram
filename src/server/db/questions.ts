// Questions asked of a selection: their analyses, parts and findings.

import { originsView, withFindingOrigins } from '../questions/origins.js';
import type { DatabaseSync } from 'node:sqlite';
import { getDb, json, newId, nowIso, type Row } from '../sqlite.js';
import { inTransaction, mustStillExist } from './parts.js';
import { postUrl } from './posts.js';
import { commentSetExists, commentUrl, setComments } from './commentEntries.js';
import { parseQuestionSnapshot, type QuestionSnapshot } from '../snapshot.js';
import { takenOverSummary } from './takenOver.js';
import { checkedForRequest, dayMarks, daysSource, type DaysSource } from '../days/findings.js';
import { madeFromResult, resultExists } from './madeFrom.js';
import type { MadeFromIt, OnlyView } from '../../shared/madeFrom.js';
import type { PartResult } from '../readers/read.js';
import { countSides, sidesOfLetters, type Side } from '../../shared/commentSide.js';
import { numbersInPost } from '../readers/entries.js';
import type { FindingRow } from '../questions/answer.js';
import type { AnalysisView, CommentAuthor, FindingView, QuestionSummary } from '../../shared/questions.js';
import type { WrittenAnswer } from '../../shared/answers.js';
import type { Evidence } from '../reconciler/reconcile.js';
import { valueOf } from '../../shared/snapshotValue.js';
import type { PartView, ReadingState } from '../../shared/reading.js';
import type { Id, RunStats } from '../../shared/types.js';
import { NOT_COUNTABLE } from '../../shared/analysisWords.js';

/** A new run that asks a question of a selection, with its analysis and every part not yet reached. */
export function createQuestionRun(job: {
  projectId: Id;
  collectionId: Id;
  selectionId: Id;
  stats: RunStats;
  snapshot: unknown;
  /** How many posts each part has; with comments, how many entries. */
  parts: number[];
  /** With comments, the post of every entry of every part, and how many comments it asks about. */
  entries?: { postId: number; comments: number }[][];
}): { runId: Id; analysisId: Id } {
  const runId = newId('run');
  const analysisId = newId('ana');
  const ts = nowIso();
  inTransaction(() => {
    mustStillExist('selection', job.selectionId);
    const d = getDb();
    d.prepare("INSERT INTO analyses (id, selection_id, kind, status, created_at, snapshot) VALUES (?, ?, 'question', 'unfinished', ?, ?)").run(
      analysisId,
      job.selectionId,
      ts,
      JSON.stringify(job.snapshot),
    );
    d.prepare(
      `INSERT INTO runs (id, project_id, status, phase, stats_json, created_at, updated_at, collection_id, selection_id, analysis_id, kind)
       VALUES (?, ?, 'running', 'queued', ?, ?, ?, ?, ?, ?, 'question')`,
    ).run(runId, job.projectId, JSON.stringify(job.stats), ts, ts, job.collectionId, job.selectionId, analysisId);
    const part = d.prepare("INSERT INTO analysis_parts (analysis_id, number, posts, state, post_ids, entry_comments) VALUES (?, ?, ?, 'not_reached', ?, ?)");
    const listOf = <T>(i: number, what: (entry: { postId: number; comments: number }) => T) => (job.entries ? JSON.stringify(job.entries[i]!.map(what)) : null);
    job.parts.forEach((posts, i) => part.run(analysisId, i + 1, posts, listOf(i, (e) => e.postId), listOf(i, (e) => e.comments)));
  });
  return { runId, analysisId };
}

/** Posts `from` to `to` (excluded) of a part, asked about together. */
export interface Piece {
  from: number;
  to: number;
  /** `cut`: its answer didn't fit, so it is halved before it is asked again. */
  state: 'todo' | 'read' | 'cut';
  /** Why it wasn't read. */
  error?: string;
}

/** A part as it is stored, with the pieces it is asked in. */
export interface StoredPart {
  number: number;
  posts: number;
  state: ReadingState;
  pieces: Piece[];
}

const piecesOf = (stored: unknown, posts: number): Piece[] => json<Piece[] | null>(stored, null) ?? [{ from: 0, to: posts, state: 'todo' }];

export function storedParts(analysisId: Id): StoredPart[] {
  const rows = getDb()
    .prepare('SELECT number, posts, state, pieces FROM analysis_parts WHERE analysis_id = ? ORDER BY number')
    .all(analysisId) as Row[];
  return rows.map((r) => ({
    number: Number(r.number),
    posts: Number(r.posts),
    state: r.state as ReadingState,
    pieces: piecesOf(r.pieces, Number(r.posts)),
  }));
}

/** Stores that a piece is asked as two halves from `at` on, as if the part had been planned so. */
export function halvePiece(analysisId: Id, number: number, { from, to }: { from: number; to: number }, at: number): void {
  const d = getDb();
  const stored = d.prepare('SELECT posts, pieces FROM analysis_parts WHERE analysis_id = ? AND number = ?').get(analysisId, number) as Row | undefined;
  const pieces = stored ? piecesOf(stored.pieces, Number(stored.posts)) : [];
  const i = pieces.findIndex((p) => p.from === from && p.to === to && p.state !== 'read');
  if (i < 0) throw new Error(`Part ${number} of the analysis ${analysisId} was read already or doesn't exist.`);
  pieces.splice(i, 1, { from, to: at, state: 'todo' }, { from: at, to, state: 'todo' });
  d.prepare('UPDATE analysis_parts SET pieces = ? WHERE analysis_id = ? AND number = ?').run(JSON.stringify(pieces), analysisId, number);
}

/**
 * What the reader's request about one piece of a part did, with its findings, in one go. A piece that
 * was read can't change any more, and so neither can a read part or a finished analysis. `result.number`
 * is the part's, and the rows' positions are those within the whole part.
 */
export function savePart(
  analysisId: Id,
  { number, state, error, rows, cutOff, refused }: PartResult<FindingRow>,
  /** The whole part when left out. */
  piece?: { from: number; to: number },
): number {
  return inTransaction(() => {
    const d = getDb();
    const stored = d.prepare('SELECT posts, state, error, cause, pieces, post_ids FROM analysis_parts WHERE analysis_id = ? AND number = ?').get(analysisId, number) as
      | Row
      | undefined;
    const pieces = stored ? piecesOf(stored.pieces, Number(stored.posts)) : [];
    const asked = piece ?? { from: 0, to: Number(stored?.posts ?? 0) };
    const found = pieces.find((p) => p.from === asked.from && p.to === asked.to);
    if (!stored || stored.state === 'read' || !found || found.state === 'read') {
      throw new Error(`Part ${number} of the analysis ${analysisId} was read already or doesn't exist.`);
    }
    if (state === 'read') found.state = 'read';
    else {
      if (cutOff) found.state = 'cut';
      if (error) found.error = error;
    }
    const readPosts = pieces.reduce((n, p) => n + (p.state === 'read' ? p.to - p.from : 0), 0);
    // What failed isn't hidden by another piece that was read or wasn't reached.
    let part = { state: stored.state as ReadingState, error: stored.error as string | null, cause: stored.cause as string | null };
    if (pieces.every((p) => p.state === 'read')) part = { state: 'read', error: null, cause: null };
    else if (state === 'failed') part = { state, error, cause: refused ? 'refused' : part.cause };
    else if (state === 'not_reached' && part.state !== 'failed') part = { ...part, error };
    d.prepare('UPDATE analysis_parts SET state = ?, error = ?, cause = ?, read_posts = ?, pieces = ? WHERE analysis_id = ? AND number = ?').run(
      part.state,
      part.error,
      part.cause,
      readPosts,
      JSON.stringify(pieces),
      analysisId,
      number,
    );
    const insert = d.prepare(
      `INSERT INTO findings (analysis_id, part, position, post_id, quote, reader_quote, quote_start, quote_end, translation, verified, unverified_reason, values_json, comment_msg_id, comment_side)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    // A post or a comment that stands in several entries is read as often: what one said of a passage stays.
    const said = d.prepare('SELECT 1 FROM findings WHERE analysis_id = ? AND post_id IS ? AND comment_msg_id IS ? AND quote = ? AND quote_start IS ?');
    const fresh =
      stored.post_ids === null ? rows : rows.filter((r) => !said.get(analysisId, r.postId, r.commentMsgId ?? null, r.quote, r.quoteStart));
    for (const r of fresh) {
      insert.run(
        analysisId,
        number,
        r.position,
        r.postId,
        r.quote,
        r.readerQuote,
        r.quoteStart,
        r.quoteEnd,
        r.translation,
        r.verified ? 1 : 0,
        r.reason,
        JSON.stringify(r.values),
        r.commentMsgId ?? null,
        r.side ?? null,
      );
    }
    // The table's order goes by part, so a part that is read later moves the numbers after it. An
    // answer names numbers, and was written without that part: it goes.
    d.prepare(
      `UPDATE findings SET number = n.number
       FROM (SELECT id, row_number() OVER (ORDER BY part, position) AS number FROM findings WHERE analysis_id = ?) AS n
       WHERE findings.id = n.id AND findings.number <> n.number`,
    ).run(analysisId);
    // Only what was newly read makes the answer outdated: a failed attempt leaves it as it is.
    if (state === 'read') d.prepare('UPDATE analyses SET answer = NULL WHERE id = ?').run(analysisId);
    return fresh.length;
  });
}

/** Stores the answer of a question that isn't finished yet. A finished one can't change. */
export function saveAnswer(analysisId: Id, answer: WrittenAnswer): void {
  const { changes } = getDb()
    .prepare("UPDATE analyses SET answer = ? WHERE id = ? AND kind = 'question' AND status <> 'done'")
    .run(JSON.stringify(answer), analysisId);
  if (changes !== 1) throw new Error(`The analysis ${analysisId} is finished or gone.`);
}

/**
 * Every further job on an analysis starts here, and only here: it is refused for a finished one, which
 * never changes, and while another job works on it. Null then, and when `wanted` (a condition on
 * `a`) doesn't hold.
 */
function openJob(analysisId: Id, wanted: string, stats: RunStats, change: (d: DatabaseSync) => void): Id | null {
  return inTransaction(() => {
    const d = getDb();
    const job = d
      .prepare(
        `SELECT s.collection_id, c.project_id, a.selection_id FROM analyses a
         JOIN selections s ON s.id = a.selection_id JOIN collections c ON c.id = s.collection_id
         WHERE a.id = ? AND a.kind = 'question' AND a.status <> 'done' AND ${wanted}
           AND NOT EXISTS (SELECT 1 FROM runs r WHERE r.analysis_id = a.id AND r.status = 'running')`,
      )
      .get(analysisId) as Row | undefined;
    if (!job) return null;
    const runId = newId('run');
    const ts = nowIso();
    change(d);
    d.prepare(
      `INSERT INTO runs (id, project_id, status, phase, stats_json, created_at, updated_at, collection_id, selection_id, analysis_id, kind)
       VALUES (?, ?, 'running', 'queued', ?, ?, ?, ?, ?, ?, 'question')`,
    ).run(runId, job.project_id as string, JSON.stringify(stats), ts, ts, job.collection_id as string, job.selection_id as string, analysisId);
    return runId;
  });
}

/**
 * A new run that writes the answer of a question that lacks it, with the snapshot of what shapes the
 * requests now.
 */
export function createAnswerRun(analysisId: Id, stats: RunStats, snapshot: unknown): Id | null {
  return openJob(analysisId, 'a.answer IS NULL', stats, (d) => {
    d.prepare('UPDATE analyses SET snapshot = ? WHERE id = ?').run(JSON.stringify(snapshot), analysisId);
  });
}

/**
 * A new run that reads the parts which weren't read, in the given pieces. Those parts count as not
 * reached again, so that the page says about this job what it says about the first one.
 */
export function createReadRun(analysisId: Id, stats: RunStats, parts: { number: number; pieces: Piece[] }[]): Id | null {
  return openJob(analysisId, "EXISTS (SELECT 1 FROM analysis_parts p WHERE p.analysis_id = a.id AND p.state <> 'read')", stats, (d) => {
    const reset = d.prepare(
      "UPDATE analysis_parts SET state = 'not_reached', error = NULL, cause = NULL, pieces = ? WHERE analysis_id = ? AND number = ? AND state <> 'read'",
    );
    for (const part of parts) reset.run(JSON.stringify(part.pieces), analysisId, part.number);
  });
}

/** All its posts were read: it is never changed again. */
export function finishQuestion(analysisId: Id): void {
  getDb().prepare("UPDATE analyses SET status = 'done' WHERE id = ? AND kind = 'question'").run(analysisId);
}

export function analysisSnapshotJson(analysisId: Id): string {
  return getDb().prepare('SELECT snapshot FROM analyses WHERE id = ?').get(analysisId)!.snapshot as string;
}

export function selectionOfAnalysis(analysisId: Id): Id {
  return getDb().prepare('SELECT selection_id FROM analyses WHERE id = ?').get(analysisId)!.selection_id as string;
}

/** A run that wrote what changed since an earlier analysis (#164) says nothing of the analysis itself: not its state, its answer or its cost. */
const OF_ITS_OWN = (run: string) => `json_extract(${run}.stats_json, '$.changeAnswer') IS NULL`;

/** A question's analysis with its counts. `running` is what only its run knows. */
const QUESTIONS = `
  SELECT a.id, a.selection_id, a.status, a.snapshot, a.created_at, s.collection_id, s.name AS selection_name, c.project_id,
    p.name AS project_name,
    (SELECT r.id FROM runs r WHERE r.analysis_id = a.id AND ${OF_ITS_OWN('r')} ORDER BY r.created_at DESC, r.rowid DESC LIMIT 1) AS run_id,
    EXISTS (SELECT 1 FROM runs r WHERE r.analysis_id = a.id AND r.status = 'running' AND ${OF_ITS_OWN('r')}) AS running,
    (SELECT COALESCE(sum(posts), 0) FROM analysis_parts WHERE analysis_id = a.id) + (SELECT count(*) FROM taken_over_posts WHERE analysis_id = a.id) AS posts,
    (SELECT COALESCE(sum(CASE state WHEN 'read' THEN posts ELSE read_posts END), 0) FROM analysis_parts WHERE analysis_id = a.id)
      + (SELECT count(*) FROM taken_over_posts WHERE analysis_id = a.id) AS posts_read,
    (SELECT count(*) FROM findings WHERE analysis_id = a.id) AS findings,
    (SELECT count(*) FROM findings WHERE analysis_id = a.id AND verified = 0) AS unverified,
    (SELECT count(*) FROM findings WHERE analysis_id = a.id AND reader_quote IS NOT NULL AND verified = 1) AS corrected,
    (SELECT count(DISTINCT post_id) FROM findings WHERE analysis_id = a.id) AS posts_with_findings,
    a.made_from_id, (SELECT o.created_at FROM analyses o WHERE o.id = a.made_from_id) AS made_from_created_at
  FROM analyses a
  JOIN selections s ON s.id = a.selection_id
  JOIN collections c ON c.id = s.collection_id
  JOIN projects p ON p.id = c.project_id
  WHERE a.kind = 'question'`;

interface PostsOfPart {
  ids: number[];
  /** How many comments each entry asks about. */
  comments: number[];
  pieces: Piece[];
  read: boolean;
}

/** Of an analysis that reads comments: the posts of its parts, as entries. */
const entriesOfParts = (analysisId: Id): PostsOfPart[] =>
  (getDb().prepare('SELECT posts, state, pieces, post_ids, entry_comments FROM analysis_parts WHERE analysis_id = ? ORDER BY number').all(analysisId) as Row[]).map((r) => ({
    ids: json<number[]>(r.post_ids, []),
    comments: json<number[]>(r.entry_comments, []),
    pieces: piecesOf(r.pieces, Number(r.posts)),
    read: r.state === 'read',
  }));

const readPieces = ({ ids, pieces, read }: PostsOfPart): boolean[] => ids.map((_, at) => read || pieces.some((p) => p.state === 'read' && at >= p.from && at < p.to));

/** Of an analysis that stored its parts' posts, those that were read in every entry (#162); null of one that didn't. */
export function readPostIds(analysisId: Id): Set<number> | null {
  const parts = entriesOfParts(analysisId);
  if (parts.every((p) => p.ids.length === 0)) return null;
  const read = new Set(parts.flatMap((p) => p.ids));
  for (const part of parts) readPieces(part).forEach((done, at) => done || read.delete(part.ids[at]!));
  return read;
}

/**
 * A post counts once, and as read only when every entry of it was; a comment is asked about in one entry.
 * The entries of a post take its comments in the order they were written, so their sides are a run of `sides`.
 */
function postCounts(analysisId: Id, sides?: Record<string, string>): { posts: number; postsRead: number; commentsRead: number; postsWithComments: number; readSides: Side[] } {
  /** How many comments of a post the entries before took. */
  const taken = new Map<number, number>();
  const readSides: Side[] = [];
  const all = new Set<number>();
  const unread = new Set<number>();
  const commented = new Set<number>();
  let commentsRead = 0;
  for (const part of entriesOfParts(analysisId)) {
    const read = readPieces(part);
    part.ids.forEach((id, at) => {
      all.add(id);
      const from = taken.get(id) ?? 0;
      const to = from + part.comments[at]!;
      taken.set(id, to);
      if (read[at]) readSides.push(...sidesOfLetters((sides?.[id] ?? '').slice(from, to)));
      if (!read[at]) unread.add(id);
      else if (part.comments[at]! > 0) {
        commentsRead += part.comments[at]!;
        commented.add(id);
      }
    });
  }
  return { posts: all.size, postsRead: all.size - unread.size, commentsRead, postsWithComments: commented.size, readSides };
}

/** Whether any request of the analysis was answered, so that there may be something to write from. */
export const anythingRead = (analysisId: Id): boolean =>
  getDb()
    .prepare(
      `SELECT 1 FROM analysis_parts WHERE analysis_id = ? AND (state = 'read' OR read_posts > 0)
       UNION ALL SELECT 1 FROM taken_over_posts WHERE analysis_id = ?`,
    )
    .get(analysisId, analysisId) !== undefined;

function summaryOf(row: Row): QuestionSummary {
  const snapshot = parseQuestionSnapshot(row.snapshot as string);
  const counted = snapshot.comments ? postCounts(row.id as string) : { posts: Number(row.posts), postsRead: Number(row.posts_read) };
  return {
    id: row.id as string,
    selectionId: row.selection_id as string,
    runId: (row.run_id as string | null) ?? null,
    createdAt: row.created_at as string,
    status: row.status === 'done' ? 'finished' : row.running ? 'running' : 'incomplete',
    question: valueOf(snapshot.question) ?? '',
    ...(snapshot.prompt ? { prompt: valueOf(snapshot.prompt) } : {}),
    posts: counted.posts,
    postsRead: counted.postsRead,
    findings: Number(row.findings),
    unverified: Number(row.unverified),
    corrected: Number(row.corrected),
    postsWithFindings: Number(row.posts_with_findings),
    madeFrom: row.made_from_id
      ? { id: row.made_from_id as string, createdAt: (row.made_from_created_at as string | null) ?? null, deleted: row.made_from_created_at === null }
      : null,
    ...onlyOf(snapshot),
    ...(snapshot.comments?.only ? { onlyCommented: snapshot.comments.only.of } : {}),
    ...listed(madeFromResult('analysis', row.id as string)),
  };
}

const listed = (madeFromIt: MadeFromIt[]) => (madeFromIt.length > 0 ? { madeFromIt } : {});

function onlyOf({ only }: QuestionSnapshot): { only?: OnlyView } {
  if (!only) return {};
  return { only: { ...only.madeFrom, posts: only.posts.length, deleted: !resultExists(only.madeFrom.kind, only.madeFrom.id) } };
}

/** The questions of a selection or of a project, the newest first. */
export function questionsOf(of: { selectionId: Id } | { projectId: Id }): QuestionSummary[] {
  const [column, id] = 'selectionId' in of ? ['a.selection_id', of.selectionId] : ['c.project_id', of.projectId];
  return (getDb().prepare(`${QUESTIONS} AND ${column} = ? ORDER BY a.created_at DESC, a.rowid DESC`).all(id) as Row[]).map(summaryOf);
}

function partView(row: Row): PartView {
  const entries = Number(row.posts);
  // With comments, a part is of entries: the page counts their posts.
  const ids = json<number[] | null>(row.post_ids, null);
  const postsIn = (from: number, to: number) => (ids ? { posts: new Set(ids.slice(from, to)).size, ids: [...new Set(ids.slice(from, to))] } : { posts: to - from });
  const part = { number: Number(row.number), ...postsIn(0, entries), state: row.state as ReadingState, error: row.error as string | null };
  if (part.state === 'read') return part;
  const pieces = piecesOf(row.pieces, entries);
  const cut = pieces.filter((p) => p.state === 'cut').map((p) => p.to - p.from);
  return {
    ...part,
    ...(pieces.length > 1
      ? { unread: pieces.filter((p) => p.state !== 'read').map((p) => ({ ...postsIn(p.from, p.to), error: p.error ?? null })) }
      : {}),
    ...(cut.some((n) => n > 1) ? { halves: true } : {}),
    ...(cut.includes(1) ? { single: true } : {}),
  };
}

export function analysisView(analysisId: Id): AnalysisView | null {
  const row = getDb().prepare(`${QUESTIONS} AND a.id = ?`).get(analysisId) as Row | undefined;
  if (!row) return null;
  const snapshot = parseQuestionSnapshot(row.snapshot as string);
  const parts = getDb()
    .prepare('SELECT number, posts, state, error, cause, pieces, post_ids FROM analysis_parts WHERE analysis_id = ? ORDER BY number')
    .all(analysisId) as Row[];
  const { answer, cost, excluded, excluded_since, taken_back_since } = getDb()
    .prepare(
      `SELECT answer,
         (SELECT count(*) FROM findings WHERE analysis_id = a.id AND excluded = 1) AS excluded,
         (SELECT count(*) FROM findings WHERE analysis_id = a.id AND excluded = 1 AND verified = 1
            AND excluded_at > json_extract(a.answer, '$.writtenAt')) AS excluded_since,
         -- In this order the answer is read once, and not for every finding.
         (SELECT count(*) FROM json_each(a.answer, '$.heldBack') h CROSS JOIN findings f
            WHERE f.analysis_id = a.id AND f.number = h.value AND f.excluded = 0 AND f.verified = 1) AS taken_back_since,
         (SELECT COALESCE(sum(json_extract(stats_json, '$.cost.totalUsd')), 0) FROM runs r WHERE r.analysis_id = a.id AND ${OF_ITS_OWN('r')}) AS cost
       FROM analyses a WHERE a.id = ?`,
    )
    .get(analysisId) as Row;
  const reading = getDb()
    .prepare(
      `SELECT status, error FROM runs WHERE analysis_id = ? AND json_extract(stats_json, '$.writingOnly') IS NOT 1
       ORDER BY created_at DESC, rowid DESC LIMIT 1`,
    )
    .get(analysisId) as AnalysisView['reading'] | undefined;
  const first = getDb()
    .prepare("SELECT json_extract(stats_json, '$.estimate') AS estimate FROM runs WHERE analysis_id = ? ORDER BY created_at, rowid LIMIT 1")
    .get(analysisId) as Row | undefined;
  const takenOver = takenOverSummary(analysisId);
  const summary = summaryOf(row);
  return {
    ...(takenOver.length ? { takenOver } : {}),
    ...summary,
    ...commentsView(analysisId, snapshot),
    ...originsView(analysisId, snapshot, { complete: row.status === 'done', posts: summary.posts }),
    estimate: json<AnalysisView['estimate']>(first?.estimate ?? null, null),
    projectId: row.project_id as string,
    projectName: row.project_name as string,
    collectionId: row.collection_id as string,
    selectionName: (row.selection_name as string | null) ?? null,
    columns: valueOf(snapshot.columns) ?? [],
    language: valueOf(snapshot.language) ?? '',
    reader: valueOf(snapshot.models.reader) ?? '',
    parts: parts.map(partView),
    readerRefused: parts.some((p) => p.cause === 'refused'),
    reconciler: valueOf(snapshot.models.reconciler) ?? '',
    answer: json<WrittenAnswer | null>(answer, null),
    excluded: Number(excluded),
    excludedSince: Number(excluded_since),
    takenBackSince: Number(taken_back_since),
    costUsd: Number(cost),
    reading: reading ? { status: reading.status, error: reading.error } : null,
  };
}

function commentsView(analysisId: Id, { comments }: QuestionSnapshot): Pick<AnalysisView, 'comments'> {
  if (!comments) return {};
  const { entryComments: _, entryCommentChars: __, partComments: ___, wording: ____, reconcilerWording: _____, only, sidesByPost, ...shown } = comments;
  const { commentsRead: read, postsWithComments, readSides } = postCounts(analysisId, sidesByPost);
  return {
    comments: {
      ...shown,
      ...(only ? { onlyOf: only.of } : {}),
      chosen: shown.read,
      read,
      postsWithComments,
      deleted: !commentSetExists(shown.setId),
      ...(sidesByPost ? { sides: countSides(readSides) } : {}),
    },
  };
}

/** Whether a question's analysis is there and no job of its own works on it: what its view would say, without making one. */
export const isAtRest = (analysisId: Id): boolean =>
  getDb()
    .prepare(`SELECT 1 FROM analyses a WHERE id = ? AND kind = 'question' AND (status = 'done' OR NOT EXISTS (SELECT 1 FROM runs r WHERE r.analysis_id = a.id AND r.status = 'running' AND ${OF_ITS_OWN('r')}))`)
    .get(analysisId) !== undefined;

/** The findings of an analysis, in their order: by part, and in it by post and place in the answer. */
export function findingsOf(analysisId: Id): FindingView[] {
  const rows = getDb()
    .prepare(
      `SELECT f.*, p.msg_id, p.date, p.text, p.channel_tg_id, c.title AS channel_title, c.username, cm.sender, cm.date AS comment_date, cm.text AS comment_text,
         answered.text AS answered_text, answered.date AS answered_date
       FROM findings f
       JOIN analyses a ON a.id = f.analysis_id
       LEFT JOIN comments cm ON cm.set_id = json_extract(a.snapshot, '$.comments.setId') AND cm.post_id = f.post_id AND cm.msg_id = f.comment_msg_id
       LEFT JOIN comments answered ON answered.set_id = cm.set_id AND answered.post_id = cm.post_id AND answered.msg_id = cm.reply_to
       LEFT JOIN collection_posts p ON p.id = f.post_id
       LEFT JOIN collection_channels c ON c.collection_id = p.collection_id AND c.tg_id = p.channel_tg_id
       WHERE f.analysis_id = ? ORDER BY f.part, f.position`,
    )
    .all(analysisId) as Row[];
  const findings = rows.map((r) => withDayMarks(sourceOfDays(r), {
    id: Number(r.id),
    number: Number(r.number),
    part: Number(r.part),
    excluded: Boolean(r.excluded),
    excludedReason: (r.excluded_reason as string | null) ?? null,
    channelId: r.post_id === null ? null : (r.channel_tg_id as string),
    postId: r.post_id === null ? null : Number(r.post_id),
    quote: r.quote as string,
    readerQuote: (r.reader_quote as string | null) ?? null,
    quoteStart: r.quote_start === null ? null : Number(r.quote_start),
    quoteEnd: r.quote_end === null ? null : Number(r.quote_end),
    translation: r.translation as string,
    verified: Boolean(r.verified),
    reason: (r.unverified_reason as FindingView['reason']) ?? null,
    values: json<FindingView['values']>(r.values_json, []),
    channel: r.post_id === null ? null : ((r.channel_title as string | null) ?? (r.channel_tg_id as string)),
    ...placeOfFinding(r),
  }));
  return rows.length > 0 ? withFindingOrigins(selectionOfAnalysis(analysisId), parseQuestionSnapshot(analysisSnapshotJson(analysisId)), findings) : findings;
}

/** What the days of a stored finding are compared with. */
function sourceOfDays(r: Row): DaysSource {
  const textOf = (text: unknown, date: unknown) => (text === null ? null : { text: text as string, date: Number(date) });
  return daysSource(
    (r.unverified_reason as FindingView['reason'] | undefined) ?? null,
    textOf(r.text, r.date),
    r.comment_msg_id === null ? undefined : textOf(r.comment_text, r.comment_date),
    textOf(r.answered_text, r.answered_date),
  );
}

/** A finding with the marks of its days, where it has any. */
export function withDayMarks(source: DaysSource, finding: FindingView): FindingView {
  const marks = dayMarks(finding.values, { source, quote: finding.quote, verified: finding.verified });
  return marks.length > 0 ? { ...finding, dayMarks: marks } : finding;
}

/** When a finding was said and where it is found: its post's, or its comment's. */
function placeOfFinding(r: Row): Pick<FindingView, 'date' | 'url' | 'comment' | 'commentSide'> {
  if (r.post_id === null) return { date: null, url: null };
  const url = postUrl(r.username as string | null, r.channel_tg_id as string, Number(r.msg_id));
  if (r.comment_msg_id === null) return { date: Number(r.date), url };
  const msgId = Number(r.comment_msg_id);
  return {
    date: r.comment_date === null ? null : Number(r.comment_date),
    url: commentUrl(url, msgId),
    comment: { msgId, by: (r.sender as CommentAuthor | null) ?? null },
    ...(r.comment_side === null ? {} : { commentSide: r.comment_side as Side }),
  };
}

/** The numbers of the verified findings that are excluded now, so that an answer written now leaves them out. */
export const heldBackOf = (analysisId: Id): number[] =>
  (getDb().prepare('SELECT number FROM findings WHERE analysis_id = ? AND verified = 1 AND excluded = 1 ORDER BY number').all(analysisId) as Row[]).map((r) => Number(r.number));

/** The findings an answer may rest on: verified and not excluded, with what counting and comparing them needs. */
export function evidenceOf(analysisId: Id): Evidence[] {
  const rows = getDb()
    .prepare(
      `SELECT f.number, f.post_id, f.quote, f.reader_quote, f.translation, f.values_json, p.channel_tg_id, p.date, p.text, p.is_forward, c.title,
         f.comment_msg_id, f.comment_side, cm.sender, cm.date AS comment_date, cm.text AS comment_text,
         answered.text AS answered_text, answered.date AS answered_date, m.number AS commenter, json_extract(a.snapshot, '$.comments.setId') AS set_id
       FROM findings f
       JOIN analyses a ON a.id = f.analysis_id
       LEFT JOIN comments cm ON cm.set_id = json_extract(a.snapshot, '$.comments.setId') AND cm.post_id = f.post_id AND cm.msg_id = f.comment_msg_id
       LEFT JOIN comments answered ON answered.set_id = cm.set_id AND answered.post_id = cm.post_id AND answered.msg_id = cm.reply_to
       LEFT JOIN commenters m ON m.id = cm.commenter_id
       JOIN collection_posts p ON p.id = f.post_id
       LEFT JOIN collection_channels c ON c.collection_id = p.collection_id AND c.tg_id = p.channel_tg_id
       WHERE f.analysis_id = ? AND f.verified = 1 AND f.excluded = 0 ORDER BY f.number`,
    )
    .all(analysisId) as Row[];
  const voices = new Map<number, Map<number, number>>();
  /** The numbers within a post, as the reader of it had them. */
  const voice = (setId: Id, postId: number, commenter: number): number | undefined => {
    let known = voices.get(postId);
    if (!known) voices.set(postId, (known = numbersInPost(setComments(setId, postId).get(postId) ?? [])));
    return known.get(commenter);
  };
  return rows.map((r) => ({
    number: Number(r.number),
    postId: Number(r.post_id),
    channelId: r.channel_tg_id as string,
    channel: (r.title as string | null) ?? (r.channel_tg_id as string),
    date: Number(r.date),
    quote: r.quote as string,
    // A day that doesn't fit its post never reaches the written answer (#150).
    ...checkedForRequest(
      json<Evidence['values']>(r.values_json, []),
      // The translation of a corrected quote is of what the reader wrote; the post's own words stand for themselves.
      r.reader_quote === null ? (r.translation as string) : '',
      { quote: r.quote as string, verified: true, source: sourceOfDays(r) },
    ),
    text: r.text as string,
    isForward: Boolean(r.is_forward),
    ...(r.comment_msg_id === null
      ? {}
      : {
          comment: {
            msgId: Number(r.comment_msg_id),
            by: (r.sender as CommentAuthor | null) ?? null,
            commenter: r.commenter === null ? null : Number(r.commenter),
            ...(r.comment_side === null ? {} : { side: r.comment_side as Side }),
            ...(r.commenter === null ? {} : { voice: voice(r.set_id as Id, Number(r.post_id), Number(r.commenter)) }),
          },
          date: Number(r.comment_date ?? r.date),
        }),
  }));
}

/** Whether the comments that the analysis read were deleted since. */
export const commentsDeleted = (analysisId: Id): boolean => {
  const setId = parseQuestionSnapshot(analysisSnapshotJson(analysisId)).comments?.setId;
  return setId !== undefined && !commentSetExists(setId);
};

/** Why no answer can be written any more, for an analysis with findings of comments that are gone; otherwise null. */
export function cannotCount(analysisId: Id): string | null {
  const found = getDb().prepare('SELECT 1 FROM findings WHERE analysis_id = ? AND comment_msg_id IS NOT NULL LIMIT 1').get(analysisId);
  return found !== undefined && commentsDeleted(analysisId) ? NOT_COUNTABLE : null;
}
