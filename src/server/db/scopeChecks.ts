// The scope checks (#145) and the posts they asked. A check is no analysis: it stands beside the
// analyses of its selection and goes with it.

import { getDb, json, newId, nowIso, type Row } from '../sqlite.js';
import { inTransaction, mustStillExist } from './parts.js';
import { postUrl } from './posts.js';
import type { NotSampled, ScopeGroup, ScopeLimits, ScopeStatus } from '../../shared/scopeCheck.js';
import type { Column } from '../../shared/questions.js';
import type { CheckAbout } from '../../shared/wayOut.js';
import type { Id, JevVerdict, RunStats } from '../../shared/types.js';

/** A post of a selection's collection as a check sorts it into its groups. */
export interface GroupablePost {
  postId: number;
  channelTgId: string;
  msgId: number;
  channel: string;
  text: string;
  prefilter: 'keep' | 'drop' | null;
  prefilterReason: string | null;
  jev: JevVerdict | null;
}

export function postsOfSelection(selectionId: Id): GroupablePost[] {
  const rows = getDb()
    .prepare(
      `SELECT p.id, p.channel_tg_id, p.msg_id, p.text, COALESCE(c.title, p.channel_tg_id) AS title,
         v.prefilter, v.prefilter_reason, v.jev_json
       FROM selections s
       JOIN collection_posts p ON p.collection_id = s.collection_id
       LEFT JOIN selection_posts v ON v.selection_id = s.id AND v.post_id = p.id
       LEFT JOIN collection_channels c ON c.collection_id = p.collection_id AND c.tg_id = p.channel_tg_id
       WHERE s.id = ? ORDER BY p.id`,
    )
    .all(selectionId) as Row[];
  return rows.map((r) => ({
    postId: Number(r.id),
    channelTgId: r.channel_tg_id as string,
    msgId: Number(r.msg_id),
    channel: r.title as string,
    text: r.text as string,
    prefilter: (r.prefilter as 'keep' | 'drop' | null) ?? null,
    prefilterReason: (r.prefilter_reason as string | null) ?? null,
    jev: json<JevVerdict | null>(r.jev_json, null),
  }));
}

export interface GroupCountsStored {
  selected: number;
  leftOut: number;
  notSampled: NotSampled;
}

export interface CheckRecord {
  id: Id;
  selectionId: Id;
  runId: Id;
  status: ScopeStatus;
  question: string;
  columns: Column[];
  madeQuestion: string;
  postQuestion: string;
  seed: number;
  selectedSize: number;
  leftOutSize: number;
  smaller: boolean;
  model: string;
  wording: number;
  limits: ScopeLimits;
  groups: GroupCountsStored;
  /** The stored result, with the numbers it rests on; null until it is done. */
  result: string | null;
  /** Names the question for the posts with model and wording. */
  pairKey: string;
  /** The search words and what they found, as scopeCheck/search.ts stores them. */
  search: string | null;
  about: CheckAbout;
  auto: boolean;
  superseded: boolean;
  createdAt: string;
}

const record = (r: Row): CheckRecord => ({
  id: r.id as string,
  selectionId: r.selection_id as string,
  runId: r.run_id as string,
  status: r.status as ScopeStatus,
  question: r.question as string,
  columns: json<Column[]>(r.columns_json, []),
  madeQuestion: r.made_question as string,
  postQuestion: r.post_question as string,
  seed: Number(r.seed),
  selectedSize: Number(r.selected_size),
  leftOutSize: Number(r.left_out_size),
  smaller: r.smaller === 1,
  model: r.model as string,
  wording: Number(r.wording),
  limits: json<ScopeLimits>(r.limits_json, null as never),
  groups: json<GroupCountsStored>(r.groups_json, null as never),
  result: (r.result_json as string | null) ?? null,
  pairKey: r.pair_key as string,
  search: (r.search_json as string | null) ?? null,
  about: r.about as CheckAbout,
  auto: r.auto === 1,
  superseded: r.superseded === 1,
  createdAt: r.created_at as string,
});

export function checkRecord(id: Id): CheckRecord | null {
  const row = getDb().prepare('SELECT * FROM scope_checks WHERE id = ?').get(id) as Row | undefined;
  return row ? record(row) : null;
}

/** The checks of a selection, the newest first; only those of one pair when its key is given. */
export function checksOf(selectionId: Id, pairKey?: string): CheckRecord[] {
  const rows = getDb()
    .prepare(`SELECT * FROM scope_checks WHERE selection_id = ?${pairKey === undefined ? '' : ' AND pair_key = ?'} ORDER BY created_at DESC, rowid DESC`)
    .all(selectionId, ...(pairKey === undefined ? [] : [pairKey])) as Row[];
  return rows.map(record);
}

/** Why a post has no answer when Jev refused it; the others are lost with their request. */
export const REFUSED = 'jev_refusal';

export interface PostRow {
  postId: number;
  stratum: ScopeGroup;
  place: number | null;
  probability: number | null;
  failure: string | null;
}

export function checkPosts(checkId: Id): PostRow[] {
  const rows = getDb().prepare('SELECT * FROM scope_check_posts WHERE check_id = ? ORDER BY stratum, place, post_id').all(checkId) as Row[];
  return rows.map((r) => ({
    postId: Number(r.post_id),
    stratum: r.stratum as ScopeGroup,
    place: r.place === null ? null : Number(r.place),
    probability: r.probability === null ? null : Number(r.probability),
    failure: (r.failure as string | null) ?? null,
  }));
}

/** A new run that checks, with its check and every post it will ask; those whose answer is there already have it. */
export function createCheckRun(job: {
  projectId: Id;
  collectionId: Id;
  selectionId: Id;
  stats: RunStats;
  check: Omit<CheckRecord, 'id' | 'runId' | 'selectionId' | 'status' | 'result' | 'search' | 'about' | 'superseded' | 'createdAt'>;
  posts: PostRow[];
}): { runId: Id; checkId: Id } {
  const runId = newId('run');
  const checkId = newId('chk');
  const ts = nowIso();
  const { check } = job;
  inTransaction(() => {
    mustStillExist('selection', job.selectionId);
    const d = getDb();
    d.prepare(
      `INSERT INTO runs (id, project_id, status, phase, stats_json, created_at, updated_at, collection_id, selection_id, kind)
       VALUES (?, ?, 'running', 'queued', ?, ?, ?, ?, ?, 'scope_check')`,
    ).run(runId, job.projectId, JSON.stringify({ ...job.stats, scopeCheckId: checkId }), ts, ts, job.collectionId, job.selectionId);
    d.prepare(
      `INSERT INTO scope_checks (id, selection_id, run_id, status, question, columns_json, made_question, post_question,
         pair_key, seed, selected_size, left_out_size, smaller, model, wording, limits_json, groups_json, auto, created_at)
       VALUES (?, ?, ?, 'running', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      checkId, job.selectionId, runId, check.question, JSON.stringify(check.columns), check.madeQuestion, check.postQuestion,
      check.pairKey, check.seed, check.selectedSize, check.leftOutSize, check.smaller ? 1 : 0, check.model, check.wording,
      JSON.stringify(check.limits), JSON.stringify(check.groups), check.auto ? 1 : 0, ts,
    );
    const insert = d.prepare('INSERT INTO scope_check_posts (check_id, post_id, stratum, place, probability, failure) VALUES (?, ?, ?, ?, ?, ?)');
    for (const p of job.posts) insert.run(checkId, p.postId, p.stratum, p.place, p.probability, p.failure);
  });
  return { runId, checkId };
}

/** The left-out posts of a check beyond its sample: those the search found (#146), and what earlier checks of the pair asked. */
export function addMatchPosts(checkId: Id, posts: Pick<PostRow, 'postId' | 'probability' | 'failure'>[]): void {
  inTransaction(() => {
    if (checkRecord(checkId)?.status !== 'running') return;
    const insert = getDb().prepare("INSERT OR IGNORE INTO scope_check_posts (check_id, post_id, stratum, place, probability, failure) VALUES (?, ?, 'left_out', NULL, ?, ?)");
    for (const p of posts) insert.run(checkId, p.postId, p.probability, p.failure);
  });
}

export function saveSearch(checkId: Id, search: unknown): void {
  getDb().prepare("UPDATE scope_checks SET search_json = ? WHERE id = ? AND status = 'running'").run(JSON.stringify(search), checkId);
}

/** Stores what one request said, only while the check runs: a finished check doesn't change. */
export function saveAnswers(checkId: Id, answers: { postId: number; probability: number | null; failure: string | null }[]): void {
  inTransaction(() => {
    const check = checkRecord(checkId);
    if (check?.status !== 'running') throw new Error('The selection was deleted while it was checked.');
    const update = getDb().prepare('UPDATE scope_check_posts SET probability = ?, failure = ? WHERE check_id = ? AND post_id = ?');
    for (const a of answers) update.run(a.probability, a.failure, checkId, a.postId);
  });
}

export function saveResult(checkId: Id, result: unknown): void {
  getDb().prepare("UPDATE scope_checks SET result_json = ? WHERE id = ? AND status = 'running'").run(JSON.stringify(result), checkId);
}

/** When the run of a check ends, however it ends. */
export function checkEnded(runId: Id, status: Exclude<ScopeStatus, 'running'>): void {
  getDb().prepare("UPDATE scope_checks SET status = ? WHERE run_id = ? AND status = 'running'").run(status, runId);
}

/** The answers that earlier checks of this pair have, by post. */
export function answersOfPair(selectionId: Id, pairKey: string): Map<number, number> {
  const rows = getDb()
    .prepare(
      `SELECT v.post_id, v.probability FROM scope_check_posts v JOIN scope_checks c ON c.id = v.check_id
       WHERE c.selection_id = ? AND c.pair_key = ? AND v.probability IS NOT NULL ORDER BY c.created_at, c.rowid`,
    )
    .all(selectionId, pairKey) as Row[];
  return new Map(rows.map((r) => [Number(r.post_id), Number(r.probability)]));
}

export interface AskedPostRow {
  postId: number;
  stratum: ScopeGroup;
  probability: number | null;
  failure: string | null;
  channel: string;
  date: number;
  text: string;
  url: string | null;
}

/** The posts of a check, most probable first and those without an answer last. */
export function askedPosts(
  checkId: Id,
  filter: { group?: ScopeGroup; match?: 'yes' | 'no' | 'none' },
  matchesFrom: number,
  limit: number,
  offset: number,
): { total: number; posts: AskedPostRow[] } {
  const where = ['v.check_id = ?'];
  const params: (string | number)[] = [checkId];
  if (filter.group) {
    where.push('v.stratum = ?');
    params.push(filter.group);
  }
  if (filter.match === 'yes') (where.push('v.probability >= ?'), params.push(matchesFrom));
  if (filter.match === 'no') (where.push('v.probability < ?'), params.push(matchesFrom));
  if (filter.match === 'none') where.push('v.probability IS NULL');
  const from = `FROM scope_check_posts v JOIN collection_posts p ON p.id = v.post_id
    LEFT JOIN collection_channels c ON c.collection_id = p.collection_id AND c.tg_id = p.channel_tg_id
    WHERE ${where.join(' AND ')}`;
  const total = Number((getDb().prepare(`SELECT count(*) AS n ${from}`).get(...params) as Row).n);
  const rows = getDb()
    .prepare(
      `SELECT v.post_id, v.stratum, v.probability, v.failure, p.date, p.text, p.msg_id, p.channel_tg_id, c.title, c.username
       ${from} ORDER BY v.probability DESC NULLS LAST, v.post_id LIMIT ? OFFSET ?`,
    )
    .all(...params, limit, offset) as Row[];
  return {
    total,
    posts: rows.map((r) => ({
      postId: Number(r.post_id),
      stratum: r.stratum as ScopeGroup,
      probability: r.probability === null ? null : Number(r.probability),
      failure: (r.failure as string | null) ?? null,
      channel: (r.title as string | null) ?? (r.channel_tg_id as string),
      date: Number(r.date),
      text: r.text as string,
      url: postUrl(r.username as string | null, r.channel_tg_id as string, Number(r.msg_id)),
    })),
  };
}

/** The running checks of a selection that started by themselves and that no question or digest uses. */
export function unusedAutomatic(selectionId: Id): CheckRecord[] {
  const rows = getDb()
    .prepare(
      `SELECT * FROM scope_checks c WHERE c.selection_id = ? AND c.status = 'running' AND c.auto = 1 AND c.superseded = 0
         AND NOT EXISTS (SELECT 1 FROM checks_of_runs r WHERE r.check_id = c.id)`,
    )
    .all(selectionId) as Row[];
  return rows.map(record);
}

/** A newer question took its place. */
export function markSuperseded(checkId: Id): void {
  getDb().prepare('UPDATE scope_checks SET superseded = 1 WHERE id = ?').run(checkId);
}
