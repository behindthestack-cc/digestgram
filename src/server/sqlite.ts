import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { absolutePath, getConfig } from './config.js';
import type { Id } from '../shared/types.js';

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

/**
 * Open this database file read-only and make it the one `getDb` returns, with no pragma and no
 * migration that writes. For diagnostic scripts that read a stored run (the writer A/B script).
 */
export function openReadOnlyDb(file: string): DatabaseSync {
  db?.close();
  db = new DatabaseSync(file, { readOnly: true });
  db.exec('PRAGMA busy_timeout = 5000');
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

export type Row = Record<string, unknown>;

export function json<T>(value: unknown, fallback: T): T {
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
