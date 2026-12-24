// Questions asked of a selection: their analyses, parts and findings.

import { getDb, json, newId, nowIso, type Row } from '../sqlite.js';
import { inTransaction, mustStillExist } from './parts.js';
import { postUrl } from './posts.js';
import { parseQuestionSnapshot } from '../snapshot.js';
import type { PartResult } from '../readers/read.js';
import type { FindingRow } from '../questions/answer.js';
import type { AnalysisView, FindingView, QuestionSummary } from '../../shared/questions.js';
import type { WrittenAnswer } from '../../shared/answers.js';
import type { Evidence } from '../reconciler/reconcile.js';
import { valueOf } from '../../shared/snapshotValue.js';
import type { Id, RunStats } from '../../shared/types.js';

/** A new run that asks a question of a selection, with its analysis and every part not yet reached. */
export function createQuestionRun(job: {
  projectId: Id;
  collectionId: Id;
  selectionId: Id;
  stats: RunStats;
  snapshot: unknown;
  /** How many posts each part has. */
  parts: number[];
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
    const part = d.prepare("INSERT INTO analysis_parts (analysis_id, number, posts, state) VALUES (?, ?, ?, 'not_reached')");
    job.parts.forEach((posts, i) => part.run(analysisId, i + 1, posts));
  });
  return { runId, analysisId };
}

/** What a part did, with its findings, in one go. A part that was read can't change any more, and so neither can a finished analysis. */
export function savePart(analysisId: Id, { number, state, error, rows }: PartResult<FindingRow>): void {
  inTransaction(() => {
    const d = getDb();
    const { changes } = d
      .prepare("UPDATE analysis_parts SET state = ?, error = ? WHERE analysis_id = ? AND number = ? AND state <> 'read'")
      .run(state, error, analysisId, number);
    if (changes !== 1) throw new Error(`Part ${number} of the analysis ${analysisId} was read already or doesn't exist.`);
    const insert = d.prepare(
      `INSERT INTO findings (analysis_id, part, position, post_id, quote, reader_quote, quote_start, quote_end, translation, verified, unverified_reason, values_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const r of rows) {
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
      );
    }
    // The table's order goes by part, so a part that is read later moves the numbers after it. An
    // answer names numbers, and was written without that part: it goes.
    d.prepare(
      `UPDATE findings SET number = n.number
       FROM (SELECT id, row_number() OVER (ORDER BY part, position) AS number FROM findings WHERE analysis_id = ?) AS n
       WHERE findings.id = n.id AND findings.number <> n.number`,
    ).run(analysisId);
    d.prepare('UPDATE analyses SET answer = NULL WHERE id = ?').run(analysisId);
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
 * A new run that writes the answer of a question that lacks it, with the snapshot of what shapes the
 * requests now. Null when a job is working on the analysis, or it has its answer.
 */
export function createAnswerRun(analysisId: Id, stats: RunStats, snapshot: unknown): Id | null {
  return inTransaction(() => {
    const d = getDb();
    const job = d
      .prepare(
        `SELECT a.selection_id, s.collection_id, c.project_id FROM analyses a
         JOIN selections s ON s.id = a.selection_id JOIN collections c ON c.id = s.collection_id
         WHERE a.id = ? AND a.status <> 'done' AND a.answer IS NULL
           AND NOT EXISTS (SELECT 1 FROM runs r WHERE r.analysis_id = a.id AND r.status = 'running')`,
      )
      .get(analysisId) as Row | undefined;
    if (!job) return null;
    const runId = newId('run');
    const ts = nowIso();
    d.prepare('UPDATE analyses SET snapshot = ? WHERE id = ?').run(JSON.stringify(snapshot), analysisId);
    d.prepare(
      `INSERT INTO runs (id, project_id, status, phase, stats_json, created_at, updated_at, collection_id, selection_id, analysis_id, kind)
       VALUES (?, ?, 'running', 'queued', ?, ?, ?, ?, ?, ?, 'question')`,
    ).run(runId, job.project_id as string, JSON.stringify(stats), ts, ts, job.collection_id as string, job.selection_id as string, analysisId);
    return runId;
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

/** A question's analysis with its counts. `running` is what only its run knows. */
const QUESTIONS = `
  SELECT a.id, a.selection_id, a.status, a.snapshot, a.created_at, s.collection_id, s.name AS selection_name, c.project_id,
    p.name AS project_name,
    (SELECT r.id FROM runs r WHERE r.analysis_id = a.id ORDER BY r.created_at DESC, r.rowid DESC LIMIT 1) AS run_id,
    EXISTS (SELECT 1 FROM runs r WHERE r.analysis_id = a.id AND r.status = 'running') AS running,
    (SELECT COALESCE(sum(posts), 0) FROM analysis_parts WHERE analysis_id = a.id) AS posts,
    (SELECT COALESCE(sum(posts), 0) FROM analysis_parts WHERE analysis_id = a.id AND state = 'read') AS posts_read,
    (SELECT count(*) FROM findings WHERE analysis_id = a.id) AS findings,
    (SELECT count(*) FROM findings WHERE analysis_id = a.id AND verified = 0) AS unverified,
    (SELECT count(*) FROM findings WHERE analysis_id = a.id AND reader_quote IS NOT NULL) AS corrected,
    (SELECT count(DISTINCT post_id) FROM findings WHERE analysis_id = a.id) AS posts_with_findings,
    a.origin_id, (SELECT o.created_at FROM analyses o WHERE o.id = a.origin_id) AS origin_created_at
  FROM analyses a
  JOIN selections s ON s.id = a.selection_id
  JOIN collections c ON c.id = s.collection_id
  JOIN projects p ON p.id = c.project_id
  WHERE a.kind = 'question'`;

function summaryOf(row: Row): QuestionSummary {
  const snapshot = parseQuestionSnapshot(row.snapshot as string);
  return {
    id: row.id as string,
    selectionId: row.selection_id as string,
    runId: (row.run_id as string | null) ?? null,
    createdAt: row.created_at as string,
    status: row.status === 'done' ? 'finished' : row.running ? 'running' : 'incomplete',
    question: valueOf(snapshot.question) ?? '',
    posts: Number(row.posts),
    postsRead: Number(row.posts_read),
    findings: Number(row.findings),
    unverified: Number(row.unverified),
    corrected: Number(row.corrected),
    postsWithFindings: Number(row.posts_with_findings),
    origin: row.origin_id
      ? { id: row.origin_id as string, createdAt: (row.origin_created_at as string | null) ?? null, deleted: row.origin_created_at === null }
      : null,
  };
}

/** The questions of a selection or of a project, the newest first. */
export function questionsOf(of: { selectionId: Id } | { projectId: Id }): QuestionSummary[] {
  const [column, id] = 'selectionId' in of ? ['a.selection_id', of.selectionId] : ['c.project_id', of.projectId];
  return (getDb().prepare(`${QUESTIONS} AND ${column} = ? ORDER BY a.created_at DESC, a.rowid DESC`).all(id) as Row[]).map(summaryOf);
}

export function analysisView(analysisId: Id): AnalysisView | null {
  const row = getDb().prepare(`${QUESTIONS} AND a.id = ?`).get(analysisId) as Row | undefined;
  if (!row) return null;
  const snapshot = parseQuestionSnapshot(row.snapshot as string);
  const parts = getDb()
    .prepare('SELECT number, posts, state, error FROM analysis_parts WHERE analysis_id = ? ORDER BY number')
    .all(analysisId) as unknown as AnalysisView['parts'];
  const { answer, cost, excluded, excluded_since } = getDb()
    .prepare(
      `SELECT answer,
         (SELECT count(*) FROM findings WHERE analysis_id = a.id AND excluded = 1) AS excluded,
         (SELECT count(*) FROM findings WHERE analysis_id = a.id AND excluded = 1
            AND excluded_at > json_extract(a.answer, '$.writtenAt')) AS excluded_since,
         (SELECT COALESCE(sum(json_extract(stats_json, '$.cost.totalUsd')), 0) FROM runs WHERE analysis_id = a.id) AS cost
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
  return {
    ...summaryOf(row),
    estimate: json<AnalysisView['estimate']>(first?.estimate ?? null, null),
    projectId: row.project_id as string,
    projectName: row.project_name as string,
    collectionId: row.collection_id as string,
    selectionName: (row.selection_name as string | null) ?? null,
    columns: valueOf(snapshot.columns) ?? [],
    language: valueOf(snapshot.language) ?? '',
    reader: valueOf(snapshot.models.reader) ?? '',
    parts: parts.map((p) => ({ number: Number(p.number), posts: Number(p.posts), state: p.state, error: p.error })),
    reconciler: valueOf(snapshot.models.reconciler) ?? '',
    answer: json<WrittenAnswer | null>(answer, null),
    excluded: Number(excluded),
    excludedSince: Number(excluded_since),
    costUsd: Number(cost),
    reading: reading ? { status: reading.status, error: reading.error } : null,
  };
}

/** The findings of an analysis, in their order: by part, and in it by post and place in the answer. */
export function findingsOf(analysisId: Id): FindingView[] {
  const rows = getDb()
    .prepare(
      `SELECT f.*, p.msg_id, p.date, p.channel_tg_id, c.title AS channel_title, c.username
       FROM findings f
       LEFT JOIN collection_posts p ON p.id = f.post_id
       LEFT JOIN collection_channels c ON c.collection_id = p.collection_id AND c.tg_id = p.channel_tg_id
       WHERE f.analysis_id = ? ORDER BY f.part, f.position`,
    )
    .all(analysisId) as Row[];
  return rows.map((r) => ({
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
    date: r.post_id === null ? null : Number(r.date),
    url: r.post_id === null ? null : postUrl(r.username as string | null, r.channel_tg_id as string, Number(r.msg_id)),
  }));
}

/** The findings an answer may rest on: verified and not excluded, with what counting and comparing them needs. */
export function evidenceOf(analysisId: Id): Evidence[] {
  const rows = getDb()
    .prepare(
      `SELECT f.number, f.post_id, f.quote, f.translation, f.values_json, p.channel_tg_id, p.date, p.text, p.is_forward, c.title
       FROM findings f
       JOIN collection_posts p ON p.id = f.post_id
       LEFT JOIN collection_channels c ON c.collection_id = p.collection_id AND c.tg_id = p.channel_tg_id
       WHERE f.analysis_id = ? AND f.verified = 1 AND f.excluded = 0 ORDER BY f.number`,
    )
    .all(analysisId) as Row[];
  return rows.map((r) => ({
    number: Number(r.number),
    postId: Number(r.post_id),
    channelId: r.channel_tg_id as string,
    channel: (r.title as string | null) ?? (r.channel_tg_id as string),
    date: Number(r.date),
    quote: r.quote as string,
    translation: r.translation as string,
    values: json<Evidence['values']>(r.values_json, []),
    text: r.text as string,
    isForward: Boolean(r.is_forward),
  }));
}
