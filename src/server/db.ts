import type {
  ChannelRecord,
  ChannelStats,
  Digest,
  DigestDoc,
  DigestMeta,
  DigestSummary,
  Id,
  JevVerdict,
  LlmVerdict,
  PostRecord,
  RunEvent,
  RunPhase,
  RunStats,
  RunSummary,
} from '../shared/types.js';
import {
  parseCollectionSnapshot,
  parseSelectionSnapshot,
  type CollectionSnapshot,
  type SelectionSnapshot,
} from './snapshot.js';

import { getDb, json, newId, nowIso, type Row } from './sqlite.js';
import { withSoleUse } from './upgrade.js';

export { getDb, newId, nowIso };
export { openDbForScript, openReadOnlyDb } from './sqlite.js';
export { DatabaseRefusal } from './upgrade.js';
export { createProject, deleteProject, getProject, listProjects } from './projects.js';

// ------------------------------------------------------------------ settings

export function getSetting(key: string): string | null {
  const row = getDb().prepare('SELECT value FROM settings WHERE key = ?').get(key) as Row | undefined;
  return row ? (row.value as string) : null;
}

export function setSetting(key: string, value: string | null): void {
  if (value === null) {
    getDb().prepare('DELETE FROM settings WHERE key = ?').run(key);
    return;
  }
  getDb()
    .prepare(
      `INSERT INTO settings (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    )
    .run(key, value);
}

// ------------------------------------------------------------------ finished and unfinished

/**
 * What a collection or a selection can be. `being_made` while it is written; `finished` once
 * everything it was made for is in it; `incomplete` when the making ended before that. Only one
 * that is being made can be written to, and nothing turns it back into one.
 */
export const PART_STATUSES = ['being_made', 'finished', 'incomplete'] as const;
export type PartStatus = (typeof PART_STATUSES)[number];

const TABLE_OF_PART = { collection: 'collections', selection: 'selections' } as const;
type Part = keyof typeof TABLE_OF_PART;

function partStatus(part: Part, id: Id): PartStatus | null {
  const row = getDb().prepare(`SELECT status FROM ${TABLE_OF_PART[part]} WHERE id = ?`).get(id) as Row | undefined;
  return (row?.status as PartStatus | undefined) ?? null;
}

/** The state of a collection; null when there is none. */
export function collectionStatus(collectionId: Id): PartStatus | null {
  return partStatus('collection', collectionId);
}

/** The state of a selection; null when there is none. */
export function selectionStatus(selectionId: Id): PartStatus | null {
  return partStatus('selection', selectionId);
}

/**
 * Every function that writes into a collection or a selection asks here first, which reads the
 * stored state: a finished or incomplete one can't change, whoever asks.
 */
function mustBeBeingMade(part: Part, id: Id): void {
  const status = partStatus(part, id);
  if (status === 'being_made') return;
  if (status === null) throw new Error(`There is no ${part} ${id}.`);
  throw new Error(`The ${part} ${id} is ${status} and can't change.`);
}

function close(part: Part, id: Id, status: Exclude<PartStatus, 'being_made'>): void {
  getDb().prepare(`UPDATE ${TABLE_OF_PART[part]} SET status = ? WHERE id = ? AND status = 'being_made'`).run(status, id);
}

/** Whether every post of the selection's collection has a prefilter verdict, and Jev's answer if the prefilter kept it. */
function allJudged(selectionId: Id): boolean {
  return (
    getDb()
      .prepare(
        `SELECT 1 FROM selections s
         JOIN collection_posts p ON p.collection_id = s.collection_id
         LEFT JOIN selection_posts v ON v.selection_id = s.id AND v.post_id = p.id
         WHERE s.id = ? AND (v.post_id IS NULL OR v.prefilter = 'keep'
           AND (v.jev_json IS NULL OR json_extract(v.jev_json, '$.reason') IS 'jev_error'))`,
      )
      .get(selectionId) === undefined
  );
}

/**
 * The run's walk is done: its collection is finished, and so is its selection when all posts were
 * judged. A walk that ends in another way is not reported here; ending the run closes what is left.
 */
export function finishWalk(runId: Id): void {
  inTransaction(() => {
    const selectionId = selectionOfRun(runId);
    close('selection', selectionId, allJudged(selectionId) ? 'finished' : 'incomplete');
    close('collection', collectionOfRun(runId), 'finished');
  });
}

// ------------------------------------------------------------------ runs

/** What shapes the collection and the selection of a new run. */
export interface RunSnapshots {
  collection: CollectionSnapshot;
  selection: SelectionSnapshot;
}

/** A new run, with the collection its walk will write into and the selection of it that holds its verdicts. */
export function createRun(projectId: Id, stats: RunStats, snapshots?: RunSnapshots): Id {
  const id = newId('run');
  const collectionId = newId('col');
  const ts = nowIso();
  inTransaction(() => {
    getDb()
      .prepare('INSERT INTO collections (id, project_id, status, snapshot, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(collectionId, projectId, 'being_made' satisfies PartStatus, snapshots ? JSON.stringify(snapshots.collection) : null, ts);
    const selectionId = createSelection(collectionId, snapshots?.selection);
    getDb()
      .prepare(
        `INSERT INTO runs (id, project_id, status, phase, stats_json, created_at, updated_at, collection_id, selection_id)
         VALUES (?, ?, 'running', 'queued', ?, ?, ?, ?, ?)`,
      )
      .run(id, projectId, JSON.stringify(stats), ts, ts, collectionId, selectionId);
  });
  return id;
}

/** The collection a run wrote into. A run that does not exist has none: '', which holds nothing. */
export function collectionOfRun(runId: Id): Id {
  const row = getDb().prepare('SELECT collection_id FROM runs WHERE id = ?').get(runId) as Row | undefined;
  return (row?.collection_id as string | undefined) ?? '';
}

/** The selection that holds a run's verdicts. A run that does not exist has none: '', which holds nothing. */
export function selectionOfRun(runId: Id): Id {
  const row = getDb().prepare('SELECT selection_id FROM runs WHERE id = ?').get(runId) as Row | undefined;
  return (row?.selection_id as string | undefined) ?? '';
}

/** A new selection of a collection, with no verdicts yet. A collection can have any number of them. */
export function createSelection(collectionId: Id, snapshot?: SelectionSnapshot): Id {
  const id = newId('sel');
  getDb()
    .prepare('INSERT INTO selections (id, collection_id, status, snapshot, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(id, collectionId, 'being_made' satisfies PartStatus, snapshot ? JSON.stringify(snapshot) : null, nowIso());
  return id;
}

/** What shaped a collection; null when there is none or it was made without a snapshot. */
export function collectionSnapshot(collectionId: Id): CollectionSnapshot | null {
  const row = getDb().prepare('SELECT snapshot FROM collections WHERE id = ?').get(collectionId) as Row | undefined;
  return row?.snapshot ? parseCollectionSnapshot(row.snapshot as string) : null;
}

/** What shaped a selection; null when there is none or it was made without a snapshot. */
export function selectionSnapshot(selectionId: Id): SelectionSnapshot | null {
  const row = getDb().prepare('SELECT snapshot FROM selections WHERE id = ?').get(selectionId) as Row | undefined;
  return row?.snapshot ? parseSelectionSnapshot(row.snapshot as string) : null;
}

// ------------------------------------------------------------------ analyses

/** What an analysis can be. */
export type AnalysisKind = 'digest';
/**
 * `unfinished` while it is made, and for good when its digest was never written; `done` once the
 * digest is stored; `digest_deleted` when the digest was deleted again and only the verdicts are left.
 */
export type AnalysisStatus = 'unfinished' | 'done' | 'digest_deleted';

/** A new, unfinished analysis of a selection. A selection can have any number of them. */
export function createAnalysis(selectionId: Id, kind: AnalysisKind = 'digest'): Id {
  const id = newId('ana');
  getDb()
    .prepare('INSERT INTO analyses (id, selection_id, kind, status, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(id, selectionId, kind, 'unfinished' satisfies AnalysisStatus, nowIso());
  return id;
}

/** A new analysis of the run's selection. It becomes the run's own when the run has none yet. */
export function createRunAnalysis(runId: Id): Id {
  let id = '';
  inTransaction(() => {
    id = newRunAnalysis(runId);
  });
  return id;
}

function newRunAnalysis(runId: Id): Id {
  const id = createAnalysis(selectionOfRun(runId));
  getDb().prepare('UPDATE runs SET analysis_id = ? WHERE id = ? AND analysis_id IS NULL').run(id, runId);
  return id;
}

/** The analysis that holds a run's filter verdicts. A run without one has '', which holds nothing. */
export function analysisOfRun(runId: Id): Id {
  const row = getDb().prepare('SELECT analysis_id FROM runs WHERE id = ?').get(runId) as Row | undefined;
  return (row?.analysis_id as string | null | undefined) ?? '';
}

/**
 * All of `work` or nothing of it; inside another transaction it is part of that one. IMMEDIATE,
 * because SQLite waits for another program's write only here: one that comes between the first read
 * and the first write of `work` would make it fail at once.
 */
function inTransaction(work: () => void): void {
  if (getDb().isTransaction) return work();
  getDb().exec('BEGIN IMMEDIATE');
  try {
    work();
    getDb().exec('COMMIT');
  } catch (err) {
    getDb().exec('ROLLBACK');
    throw err;
  }
}

/**
 * Run `work` if no other program has the database open, and say whether it ran. Nobody else can
 * read or write meanwhile.
 */
export function withDatabaseToItself(work: () => void): boolean {
  return withSoleUse(getDb(), work);
}

/** The runs that are stored as running, oldest first. */
export function runningRunIds(): Id[] {
  const rows = getDb().prepare("SELECT id FROM runs WHERE status = 'running' ORDER BY created_at, id").all() as Row[];
  return rows.map((r) => r.id as string);
}

export function updateRun(
  id: Id,
  patch: { status?: RunSummary['status']; phase?: RunPhase; stats?: RunStats; error?: string | null; digestId?: Id | null },
): void {
  const sets: string[] = ['updated_at = ?'];
  const params: (string | null)[] = [nowIso()];
  if (patch.status) {
    sets.push('status = ?');
    params.push(patch.status);
  }
  if (patch.phase) {
    sets.push('phase = ?');
    params.push(patch.phase);
  }
  if (patch.stats) {
    sets.push('stats_json = ?');
    params.push(JSON.stringify(patch.stats));
  }
  if (patch.error !== undefined) {
    sets.push('error = ?');
    params.push(patch.error);
  }
  if (patch.digestId !== undefined) {
    sets.push('digest_id = ?');
    params.push(patch.digestId);
  }
  params.push(id);
  inTransaction(() => {
    getDb().prepare(`UPDATE runs SET ${sets.join(', ')} WHERE id = ?`).run(...params);
    // A run that has ended writes no more: what it was still making stays as far as it got.
    if (patch.status && patch.status !== 'running') {
      close('collection', collectionOfRun(id), 'incomplete');
      close('selection', selectionOfRun(id), 'incomplete');
    }
  });
}

function rowToRunSummary(row: Row): RunSummary {
  return {
    id: row.id as string,
    projectId: row.project_id as string,
    projectName: (row.project_name as string) ?? '',
    status: row.status as RunSummary['status'],
    phase: row.phase as RunPhase,
    stats: json<RunStats>(row.stats_json, emptyStats()),
    error: (row.error as string) ?? null,
    digestId: (row.digest_id as string) ?? null,
    createdAt: row.created_at as string,
  };
}

export function getRun(id: Id): RunSummary | null {
  const row = getDb()
    .prepare('SELECT r.*, p.name AS project_name FROM runs r LEFT JOIN projects p ON p.id = r.project_id WHERE r.id = ?')
    .get(id) as Row | undefined;
  return row ? rowToRunSummary(row) : null;
}

export function listRuns(projectId?: Id): RunSummary[] {
  const rows = (
    projectId
      ? getDb()
          .prepare(
            'SELECT r.*, p.name AS project_name FROM runs r LEFT JOIN projects p ON p.id = r.project_id WHERE r.project_id = ? ORDER BY r.created_at DESC',
          )
          .all(projectId)
      : getDb()
          .prepare('SELECT r.*, p.name AS project_name FROM runs r LEFT JOIN projects p ON p.id = r.project_id ORDER BY r.created_at DESC LIMIT 100')
          .all()
  ) as Row[];
  return rows.map(rowToRunSummary);
}

export function emptyChannelStats(): ChannelStats {
  return {
    postsFetched: 0,
    postsAfterPrefilter: 0,
    postsAfterJev: 0,
    meanRelevance: 0,
    meanSignal: 0,
    keptRatio: 0,
  };
}

export function emptyStats(): RunStats {
  return {
    funnel: {
      channelsDiscovered: 0,
      channelsFetched: 0,
      channelsExpanded: 0,
      channelsGatedOut: 0,
      postsFetched: 0,
      postsAfterPrefilter: 0,
      postsAfterJev: 0,
      postsAfterLlm: 0,
      postsInDigest: 0,
    },
    cost: {
      jevCalls: 0,
      jevInputTokens: 0,
      jevCostUsd: 0,
      chatCalls: 0,
      chatInputTokens: 0,
      chatOutputTokens: 0,
      chatCostUsd: 0,
      totalUsd: 0,
    },
    depthReached: 0,
    startedAt: nowIso(),
    finishedAt: null,
    durationMs: null,
    llmFilterUsed: false,
    models: { planner: '', filter: '', writer: '', jev: '' },
  };
}

// ------------------------------------------------------------------ channels / edges / posts

export function upsertChannel(collectionId: Id, ch: ChannelRecord): void {
  mustBeBeingMade('collection', collectionId);
  getDb()
    .prepare(
      `INSERT INTO collection_channels
        (collection_id, tg_id, username, title, about, participants, depth, discovered_via, status, score, reason, stats_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(collection_id, tg_id) DO UPDATE SET
        username = excluded.username,
        title = excluded.title,
        about = COALESCE(excluded.about, collection_channels.about),
        participants = COALESCE(excluded.participants, collection_channels.participants),
        status = excluded.status,
        score = COALESCE(excluded.score, collection_channels.score),
        reason = COALESCE(excluded.reason, collection_channels.reason),
        stats_json = excluded.stats_json`,
    )
    .run(
      collectionId,
      ch.tgId,
      ch.username,
      ch.title,
      ch.about,
      ch.participants,
      ch.depth,
      ch.discoveredVia,
      ch.status,
      ch.score,
      ch.reason,
      JSON.stringify(ch.stats),
    );
}

export function listChannels(collectionId: Id): ChannelRecord[] {
  const rows = getDb()
    .prepare('SELECT * FROM collection_channels WHERE collection_id = ? ORDER BY depth ASC, COALESCE(score, 0) DESC, tg_id ASC')
    .all(collectionId) as Row[];
  return rows.map((r) => ({
    tgId: r.tg_id as string,
    username: (r.username as string) ?? null,
    title: r.title as string,
    about: (r.about as string) ?? null,
    participants: (r.participants as number) ?? null,
    depth: r.depth as number,
    discoveredVia: (r.discovered_via as string) ?? null,
    status: r.status as ChannelRecord['status'],
    score: (r.score as number) ?? null,
    reason: (r.reason as string) ?? null,
    stats: json<ChannelStats>(r.stats_json, emptyChannelStats()),
  }));
}

export function addEdge(collectionId: Id, from: string, to: string): void {
  mustBeBeingMade('collection', collectionId);
  getDb()
    .prepare('INSERT OR IGNORE INTO collection_edges (collection_id, from_tg_id, to_tg_id) VALUES (?, ?, ?)')
    .run(collectionId, from, to);
}

export function listEdges(collectionId: Id): { from: string; to: string }[] {
  const rows = getDb()
    .prepare('SELECT from_tg_id, to_tg_id FROM collection_edges WHERE collection_id = ? ORDER BY from_tg_id, to_tg_id')
    .all(collectionId) as Row[];
  return rows.map((r) => ({ from: r.from_tg_id as string, to: r.to_tg_id as string }));
}

export interface NewPost {
  channelTgId: string;
  msgId: number;
  date: number;
  text: string;
  views: number;
  forwards: number;
  isForward: boolean;
  hasMedia: boolean;
  links: string[];
}

export function insertPosts(collectionId: Id, posts: NewPost[]): void {
  mustBeBeingMade('collection', collectionId);
  if (posts.length === 0) return;
  const stmt = getDb().prepare(
    `INSERT INTO collection_posts
      (collection_id, channel_tg_id, msg_id, date, text, views, forwards, is_forward, has_media, links_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(collection_id, channel_tg_id, msg_id) DO NOTHING`,
  );
  inTransaction(() => {
    for (const p of posts) {
      stmt.run(
        collectionId,
        p.channelTgId,
        p.msgId,
        p.date,
        p.text,
        p.views,
        p.forwards,
        p.isForward ? 1 : 0,
        p.hasMedia ? 1 : 0,
        JSON.stringify(p.links),
      );
    }
  });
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

function rowToPost(r: Row): PostRecord {
  const username = (r.channel_username as string) ?? null;
  const msgId = r.msg_id as number;
  return {
    id: Number(r.id),
    channelTgId: r.channel_tg_id as string,
    channelTitle: (r.channel_title as string) ?? undefined,
    channelUsername: username,
    msgId,
    date: r.date as number,
    text: r.text as string,
    views: r.views as number,
    forwards: r.forwards as number,
    isForward: Boolean(r.is_forward),
    hasMedia: Boolean(r.has_media),
    links: json<string[]>(r.links_json, []),
    url: username ? `https://t.me/${username}/${msgId}` : `https://t.me/c/${String(r.channel_tg_id).replace(/^-100/, '')}/${msgId}`,
    prefilter: r.prefilter as 'keep' | 'drop',
    prefilterReason: (r.prefilter_reason as string) ?? null,
    jev: json<JevVerdict | null>(r.jev_json, null),
    llm: json<LlmVerdict | null>(r.llm_json, null),
  };
}

/**
 * The posts of a selection's collection with the verdicts of that selection, newest first: all of
 * them unless `limit` is given. A limit drops the oldest posts silently. A post the selection has
 * not judged counts as kept by the prefilter, with no reason and no Jev verdict. The filter verdicts
 * are those of `analysisId`; without it no post has one.
 */
export function listPosts(
  selectionId: Id,
  opts: { stage?: 'all' | 'prefilter' | 'jev' | 'llm'; channelTgId?: string; limit?: number; analysisId?: Id } = {},
): PostRecord[] {
  const prefilter = "COALESCE(v.prefilter, 'keep')";
  const where: string[] = ['s.id = ?'];
  const params: (string | number)[] = [opts.analysisId ?? '', selectionId];
  if (opts.stage === 'prefilter') where.push(`${prefilter} = 'keep'`);
  if (opts.stage === 'jev') where.push(`${prefilter} = 'keep' AND v.jev_json IS NOT NULL AND json_extract(v.jev_json, '$.keep') = 1`);
  if (opts.stage === 'llm') where.push("f.llm_json IS NOT NULL AND json_extract(f.llm_json, '$.keep') = 1");
  if (opts.channelTgId) {
    where.push('p.channel_tg_id = ?');
    params.push(opts.channelTgId);
  }
  if (opts.limit !== undefined) params.push(opts.limit);
  // Posts of one date: in one channel's list by message number, except at the stages 'prefilter' and
  // 'jev'. There and in a whole collection the prefilter's drops come first, then the order in which
  // the posts were read. The indexes of earlier releases gave this order.
  const byMessage = opts.channelTgId && opts.stage !== 'prefilter' && opts.stage !== 'jev';
  const tieBreak = byMessage ? 'p.msg_id' : `${prefilter}, p.id`;
  const rows = getDb()
    .prepare(
      `SELECT p.*, ${prefilter} AS prefilter, v.prefilter_reason, v.jev_json, f.llm_json,
         c.title AS channel_title, c.username AS channel_username
       FROM selections s
       JOIN collection_posts p ON p.collection_id = s.collection_id
       LEFT JOIN selection_posts v ON v.selection_id = s.id AND v.post_id = p.id
       LEFT JOIN filter_verdicts f ON f.analysis_id = ? AND f.post_id = p.id
       LEFT JOIN collection_channels c ON c.collection_id = p.collection_id AND c.tg_id = p.channel_tg_id
       WHERE ${where.join(' AND ')}
       ORDER BY p.date DESC, ${tieBreak}
       ${opts.limit === undefined ? '' : 'LIMIT ?'}`,
    )
    .all(...params) as Row[];
  return rows.map(rowToPost);
}

// ------------------------------------------------------------------ events

export function appendEvent(runId: Id, ev: Omit<RunEvent, 'id' | 'ts'>): RunEvent {
  const ts = Date.now();
  const res = getDb()
    .prepare('INSERT INTO run_events (run_id, ts, type, level, message, data_json) VALUES (?, ?, ?, ?, ?, ?)')
    .run(runId, ts, ev.type, ev.level, ev.message, ev.data ? JSON.stringify(ev.data) : null);
  return { id: Number(res.lastInsertRowid), ts, ...ev };
}

export function listEvents(runId: Id, afterId = 0): RunEvent[] {
  const rows = getDb()
    .prepare('SELECT * FROM run_events WHERE run_id = ? AND id > ? ORDER BY id ASC LIMIT 2000')
    .all(runId, afterId) as Row[];
  return rows.map((r) => ({
    id: Number(r.id),
    ts: r.ts as number,
    type: r.type as RunEvent['type'],
    level: r.level as RunEvent['level'],
    message: r.message as string,
    data: json<Record<string, unknown> | undefined>(r.data_json, undefined),
  }));
}

// ------------------------------------------------------------------ digests

/**
 * Store a finished digest, and with it finish the analysis it is: `analysisId`, or else the run's
 * unfinished one, or else a new one of the run's selection. A digest of no stored run is of no
 * selection. It is all stored or nothing is.
 */
export function createDigest(d: {
  projectId: Id;
  runId: Id | null;
  analysisId?: Id;
  title: string;
  subtitle: string;
  summary: string;
  html: string;
  doc: DigestDoc;
  meta: DigestMeta;
}): DigestSummary {
  const id = newId('dig');
  const ts = nowIso();
  inTransaction(() => {
    const status = d.runId === null ? undefined : getRun(d.runId)?.status;
    if (status === 'failed' || status === 'cancelled') {
      throw new Error(`The run ${d.runId} is ${status} and can't get a digest.`);
    }
    const analysisId = d.analysisId ?? (d.runId === null ? null : unfinishedAnalysisOfRun(d.runId));
    if (analysisId !== null) {
      const { changes } = getDb()
        .prepare("UPDATE analyses SET status = 'done' WHERE id = ? AND status = 'unfinished'")
        .run(analysisId);
      if (changes === 0) throw new Error(`Analysis ${analysisId} is not waiting for a digest.`);
    }
    getDb()
      .prepare(
        `INSERT INTO digests (id, project_id, run_id, title, subtitle, summary, html, doc_json, meta_json, created_at, analysis_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        d.projectId,
        d.runId,
        d.title,
        d.subtitle,
        d.summary,
        d.html,
        JSON.stringify(d.doc),
        JSON.stringify(d.meta),
        ts,
        analysisId,
      );
  });
  return { id, projectId: d.projectId, projectName: '', runId: d.runId ?? '', title: d.title, subtitle: d.subtitle, summary: d.summary, meta: d.meta, createdAt: ts };
}

/** The analysis that a digest of this run finishes; none when the run does not exist. */
function unfinishedAnalysisOfRun(runId: Id): Id | null {
  if (selectionOfRun(runId) === '') return null;
  const own = analysisOfRun(runId);
  const waiting = getDb().prepare("SELECT 1 FROM analyses WHERE id = ? AND status = 'unfinished'").get(own);
  return waiting ? own : newRunAnalysis(runId);
}

function rowToDigestSummary(r: Row): DigestSummary {
  return {
    id: r.id as string,
    projectId: r.project_id as string,
    projectName: (r.project_name as string) ?? '',
    runId: (r.run_id as string) ?? '',
    title: r.title as string,
    subtitle: r.subtitle as string,
    summary: r.summary as string,
    meta: json<DigestMeta>(r.meta_json, {} as DigestMeta),
    createdAt: r.created_at as string,
  };
}

export function getDigest(id: Id): Digest | null {
  const row = getDb()
    .prepare('SELECT d.*, p.name AS project_name FROM digests d LEFT JOIN projects p ON p.id = d.project_id WHERE d.id = ?')
    .get(id) as Row | undefined;
  if (!row) return null;
  return {
    ...rowToDigestSummary(row),
    html: row.html as string,
    doc: json<DigestDoc>(row.doc_json, { title: '', subtitle: '', summary: '', themes: [], sections: [], notable: [] }),
  };
}

export function listDigests(projectId?: Id): DigestSummary[] {
  const rows = (
    projectId
      ? getDb()
          .prepare('SELECT d.*, p.name AS project_name FROM digests d LEFT JOIN projects p ON p.id = d.project_id WHERE d.project_id = ? ORDER BY d.created_at DESC')
          .all(projectId)
      : getDb()
          .prepare('SELECT d.*, p.name AS project_name FROM digests d LEFT JOIN projects p ON p.id = d.project_id ORDER BY d.created_at DESC')
          .all()
  ) as Row[];
  return rows.map(rowToDigestSummary);
}

/** The digest goes. Its analysis stays with the filter verdicts, and says that the digest was deleted. */
export function deleteDigest(id: Id): void {
  inTransaction(() => {
    getDb().prepare("UPDATE analyses SET status = 'digest_deleted' WHERE id = (SELECT analysis_id FROM digests WHERE id = ?)").run(id);
    getDb().prepare('DELETE FROM digests WHERE id = ?').run(id);
  });
}
