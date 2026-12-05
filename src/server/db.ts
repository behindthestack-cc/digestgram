import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { absolutePath, getConfig } from './config.js';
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
  ProjectBrief,
  ProjectSettings,
  RunEvent,
  RunPhase,
  RunStats,
  RunSummary,
} from '../shared/types.js';

let db: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (db) return db;
  const file = absolutePath(getConfig().storage.dbPath);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA busy_timeout = 5000');
  migrate(db);
  return db;
}

function migrate(d: DatabaseSync): void {
  d.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      brief_json TEXT NOT NULL,
      seeds_json TEXT NOT NULL,
      settings_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS runs (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      status TEXT NOT NULL,
      phase TEXT NOT NULL,
      stats_json TEXT NOT NULL,
      error TEXT,
      digest_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS runs_project_idx ON runs(project_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS run_channels (
      run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
      tg_id TEXT NOT NULL,
      username TEXT,
      title TEXT NOT NULL,
      about TEXT,
      participants INTEGER,
      depth INTEGER NOT NULL,
      discovered_via TEXT,
      status TEXT NOT NULL,
      score REAL,
      reason TEXT,
      stats_json TEXT NOT NULL,
      PRIMARY KEY (run_id, tg_id)
    );

    CREATE TABLE IF NOT EXISTS run_edges (
      run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
      from_tg_id TEXT NOT NULL,
      to_tg_id TEXT NOT NULL,
      PRIMARY KEY (run_id, from_tg_id, to_tg_id)
    );

    CREATE TABLE IF NOT EXISTS run_posts (
      run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
      channel_tg_id TEXT NOT NULL,
      msg_id INTEGER NOT NULL,
      date INTEGER NOT NULL,
      text TEXT NOT NULL,
      views INTEGER NOT NULL DEFAULT 0,
      forwards INTEGER NOT NULL DEFAULT 0,
      is_forward INTEGER NOT NULL DEFAULT 0,
      has_media INTEGER NOT NULL DEFAULT 0,
      links_json TEXT NOT NULL DEFAULT '[]',
      prefilter TEXT NOT NULL DEFAULT 'keep',
      prefilter_reason TEXT,
      jev_json TEXT,
      llm_json TEXT,
      PRIMARY KEY (run_id, channel_tg_id, msg_id)
    );
    CREATE INDEX IF NOT EXISTS run_posts_run_idx ON run_posts(run_id, prefilter);

    CREATE TABLE IF NOT EXISTS run_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
      ts INTEGER NOT NULL,
      type TEXT NOT NULL,
      level TEXT NOT NULL,
      message TEXT NOT NULL,
      data_json TEXT
    );
    CREATE INDEX IF NOT EXISTS run_events_run_idx ON run_events(run_id, id);

    CREATE TABLE IF NOT EXISTS digests (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      run_id TEXT,
      title TEXT NOT NULL,
      subtitle TEXT NOT NULL,
      summary TEXT NOT NULL,
      html TEXT NOT NULL,
      doc_json TEXT NOT NULL,
      meta_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS digests_project_idx ON digests(project_id, created_at DESC);
  `);
}

// ------------------------------------------------------------------ helpers

type Row = Record<string, unknown>;

function json<T>(value: unknown, fallback: T): T {
  if (typeof value !== 'string' || value === '') return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

export function newId(prefix: string): Id {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}${rand}`;
}

export function nowIso(): string {
  return new Date().toISOString();
}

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

// ------------------------------------------------------------------ projects

export interface Project {
  id: Id;
  name: string;
  brief: ProjectBrief;
  seeds: { tgId: string; username: string | null; title: string; participants: number | null }[];
  settings: ProjectSettings;
  createdAt: string;
  updatedAt: string;
}

function rowToProject(row: Row): Project {
  return {
    id: row.id as string,
    name: row.name as string,
    brief: json<ProjectBrief>(row.brief_json, {
      description: '',
      answers: [],
      keywords: [],
      topicStatement: '',
      exclusions: [],
    }),
    seeds: json(row.seeds_json, []),
    settings: json<ProjectSettings>(row.settings_json, {
      depth: 1,
      lookbackHours: 72,
      postsPerChannel: 100,
      maxChannelsTotal: 60,
      maxSimilarPerChannel: 12,
      language: 'auto',
    }),
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

export function createProject(p: Omit<Project, 'id' | 'createdAt' | 'updatedAt'>): Project {
  const id = newId('prj');
  const ts = nowIso();
  getDb()
    .prepare(
      `INSERT INTO projects (id, name, brief_json, seeds_json, settings_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(id, p.name, JSON.stringify(p.brief), JSON.stringify(p.seeds), JSON.stringify(p.settings), ts, ts);
  return getProject(id)!;
}

export function getProject(id: Id): Project | null {
  const row = getDb().prepare('SELECT * FROM projects WHERE id = ?').get(id) as Row | undefined;
  return row ? rowToProject(row) : null;
}

export function listProjects(): (Project & { runCount: number; digestCount: number })[] {
  const rows = getDb()
    .prepare(
      `SELECT p.*,
              (SELECT COUNT(*) FROM runs r WHERE r.project_id = p.id) AS run_count,
              (SELECT COUNT(*) FROM digests d WHERE d.project_id = p.id) AS digest_count
       FROM projects p ORDER BY p.created_at DESC`,
    )
    .all() as Row[];
  return rows.map((r) => ({ ...rowToProject(r), runCount: Number(r.run_count ?? 0), digestCount: Number(r.digest_count ?? 0) }));
}

export function updateProject(id: Id, patch: Partial<Pick<Project, 'name' | 'brief' | 'seeds' | 'settings'>>): Project | null {
  const current = getProject(id);
  if (!current) return null;
  const next = { ...current, ...patch };
  getDb()
    .prepare(
      `UPDATE projects SET name = ?, brief_json = ?, seeds_json = ?, settings_json = ?, updated_at = ?
       WHERE id = ?`,
    )
    .run(
      next.name,
      JSON.stringify(next.brief),
      JSON.stringify(next.seeds),
      JSON.stringify(next.settings),
      nowIso(),
      id,
    );
  return getProject(id);
}

export function deleteProject(id: Id): void {
  getDb().prepare('DELETE FROM projects WHERE id = ?').run(id);
}

// ------------------------------------------------------------------ runs

export function createRun(projectId: Id, stats: RunStats): Id {
  const id = newId('run');
  const ts = nowIso();
  getDb()
    .prepare(
      `INSERT INTO runs (id, project_id, status, phase, stats_json, created_at, updated_at)
       VALUES (?, ?, 'running', 'queued', ?, ?, ?)`,
    )
    .run(id, projectId, JSON.stringify(stats), ts, ts);
  return id;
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
  getDb().prepare(`UPDATE runs SET ${sets.join(', ')} WHERE id = ?`).run(...params);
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

export function upsertChannel(runId: Id, ch: ChannelRecord): void {
  getDb()
    .prepare(
      `INSERT INTO run_channels
        (run_id, tg_id, username, title, about, participants, depth, discovered_via, status, score, reason, stats_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(run_id, tg_id) DO UPDATE SET
        username = excluded.username,
        title = excluded.title,
        about = COALESCE(excluded.about, run_channels.about),
        participants = COALESCE(excluded.participants, run_channels.participants),
        status = excluded.status,
        score = COALESCE(excluded.score, run_channels.score),
        reason = COALESCE(excluded.reason, run_channels.reason),
        stats_json = excluded.stats_json`,
    )
    .run(
      runId,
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

export function listChannels(runId: Id): ChannelRecord[] {
  const rows = getDb()
    .prepare('SELECT * FROM run_channels WHERE run_id = ? ORDER BY depth ASC, COALESCE(score, 0) DESC')
    .all(runId) as Row[];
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

export function addEdge(runId: Id, from: string, to: string): void {
  getDb()
    .prepare('INSERT OR IGNORE INTO run_edges (run_id, from_tg_id, to_tg_id) VALUES (?, ?, ?)')
    .run(runId, from, to);
}

export function listEdges(runId: Id): { from: string; to: string }[] {
  const rows = getDb().prepare('SELECT from_tg_id, to_tg_id FROM run_edges WHERE run_id = ?').all(runId) as Row[];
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

export function insertPosts(runId: Id, posts: NewPost[]): void {
  if (posts.length === 0) return;
  const stmt = getDb().prepare(
    `INSERT INTO run_posts
      (run_id, channel_tg_id, msg_id, date, text, views, forwards, is_forward, has_media, links_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(run_id, channel_tg_id, msg_id) DO NOTHING`,
  );
  getDb().exec('BEGIN');
  try {
    for (const p of posts) {
      stmt.run(
        runId,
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
    getDb().exec('COMMIT');
  } catch (err) {
    getDb().exec('ROLLBACK');
    throw err;
  }
}

export function setPrefilterVerdict(
  runId: Id,
  channelTgId: string,
  msgId: number,
  verdict: 'keep' | 'drop',
  reason: string | null,
): void {
  getDb()
    .prepare(
      'UPDATE run_posts SET prefilter = ?, prefilter_reason = ? WHERE run_id = ? AND channel_tg_id = ? AND msg_id = ?',
    )
    .run(verdict, reason, runId, channelTgId, msgId);
}

export function setJevVerdict(runId: Id, channelTgId: string, msgId: number, verdict: JevVerdict): void {
  getDb()
    .prepare(
      'UPDATE run_posts SET jev_json = ? WHERE run_id = ? AND channel_tg_id = ? AND msg_id = ?',
    )
    .run(JSON.stringify(verdict), runId, channelTgId, msgId);
}

export function setLlmVerdict(runId: Id, channelTgId: string, msgId: number, verdict: LlmVerdict): void {
  getDb()
    .prepare(
      'UPDATE run_posts SET llm_json = ? WHERE run_id = ? AND channel_tg_id = ? AND msg_id = ?',
    )
    .run(JSON.stringify(verdict), runId, channelTgId, msgId);
}

function rowToPost(r: Row): PostRecord {
  const username = (r.channel_username as string) ?? null;
  const msgId = r.msg_id as number;
  return {
    id: Number(r.rowid ?? 0),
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
    prefilter: (r.prefilter as 'keep' | 'drop') ?? 'keep',
    prefilterReason: (r.prefilter_reason as string) ?? null,
    jev: json<JevVerdict | null>(r.jev_json, null),
    llm: json<LlmVerdict | null>(r.llm_json, null),
  };
}

export function listPosts(
  runId: Id,
  opts: { stage?: 'all' | 'prefilter' | 'jev' | 'llm'; channelTgId?: string; limit?: number } = {},
): PostRecord[] {
  const where: string[] = ['p.run_id = ?'];
  const params: (string | number)[] = [runId];
  if (opts.stage === 'prefilter') where.push("p.prefilter = 'keep'");
  if (opts.stage === 'jev') where.push("p.prefilter = 'keep' AND p.jev_json IS NOT NULL AND json_extract(p.jev_json, '$.keep') = 1");
  if (opts.stage === 'llm') where.push("p.llm_json IS NOT NULL AND json_extract(p.llm_json, '$.keep') = 1");
  if (opts.channelTgId) {
    where.push('p.channel_tg_id = ?');
    params.push(opts.channelTgId);
  }
  const limit = opts.limit ?? 500;
  params.push(limit);
  const rows = getDb()
    .prepare(
      `SELECT p.rowid AS rowid, p.*, c.title AS channel_title, c.username AS channel_username
       FROM run_posts p LEFT JOIN run_channels c ON c.run_id = p.run_id AND c.tg_id = p.channel_tg_id
       WHERE ${where.join(' AND ')}
       ORDER BY p.date DESC
       LIMIT ?`,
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

export function createDigest(d: {
  projectId: Id;
  runId: Id | null;
  title: string;
  subtitle: string;
  summary: string;
  html: string;
  doc: DigestDoc;
  meta: DigestMeta;
}): DigestSummary {
  const id = newId('dig');
  const ts = nowIso();
  getDb()
    .prepare(
      `INSERT INTO digests (id, project_id, run_id, title, subtitle, summary, html, doc_json, meta_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
    );
  return { id, projectId: d.projectId, projectName: '', runId: d.runId ?? '', title: d.title, subtitle: d.subtitle, summary: d.summary, meta: d.meta, createdAt: ts };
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

export function deleteDigest(id: Id): void {
  getDb().prepare('DELETE FROM digests WHERE id = ?').run(id);
}
