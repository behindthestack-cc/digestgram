import { DatabaseSync } from 'node:sqlite';
import { spawnSync } from 'node:child_process';

/** The tables as release 0.3.1 created them, copied from it so the tests do not read them from the code. */
export const SCHEMA_0_3_1 = `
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
`;

/** A version-0 database in WAL mode with one stored run of two posts, checkpointed and closed. */
export function makeV0Database(file: string): void {
  const d = new DatabaseSync(file);
  d.exec('PRAGMA journal_mode = WAL');
  d.exec(SCHEMA_0_3_1);
  d.exec(`
    INSERT INTO projects VALUES ('prj_a', 'Gardening', '{}', '[]', '{}', '2026-01-01', '2026-01-01');
    INSERT INTO runs VALUES ('run_a', 'prj_a', 'done', 'done', '{}', NULL, NULL, '2026-01-02', '2026-01-02');
    INSERT INTO run_posts (run_id, channel_tg_id, msg_id, date, text) VALUES ('run_a', '-1001', 1, 100, 'deleted below');
    INSERT INTO run_posts (run_id, channel_tg_id, msg_id, date, text) VALUES ('run_a', '-1001', 2, 200, 'tomatoes');
    INSERT INTO run_events (run_id, ts, type, level, message) VALUES ('run_a', 1, 'log', 'info', 'walked');
    DELETE FROM run_posts WHERE msg_id = 1;
  `);
  d.close();
}

/**
 * Add one post in a process that is killed afterwards, so the change is committed but still only in
 * the write-ahead log.
 */
export function leaveChangeInWal(file: string): void {
  const code = `
    const { DatabaseSync } = require('node:sqlite');
    const d = new DatabaseSync(${JSON.stringify(file)});
    d.exec("INSERT INTO run_posts (run_id, channel_tg_id, msg_id, date, text) VALUES ('run_a', '-1001', 3, 300, 'still in the log')");
    process.kill(process.pid, 'SIGKILL');
  `;
  spawnSync(process.execPath, ['-e', code]);
}
