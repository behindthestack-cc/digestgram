import type { DatabaseSync } from 'node:sqlite';

/**
 * How the stored data gets from one version of the database to the next. The version is SQLite's
 * `user_version`; a database without one is version 0, which covers every release up to 0.3.x.
 *
 * `conversions[n]` turns version n into version n + 1, so the version of this app is the length of
 * the list. Nothing here opens, backs up or commits: `upgrade.ts` does that, and runs every missing
 * conversion in one transaction, with foreign keys off.
 *
 * A new install runs the whole list on the empty tables of version 0, so it cannot differ in shape
 * from a converted database. Until version 1 is released, new work goes into the first entry.
 */
export interface Conversion {
  /** Change the shape and move the data. */
  apply(d: DatabaseSync): void;
  /** Runs after `apply`, before anything is committed. Throw to leave the database as it was. */
  check?(d: DatabaseSync): void;
}

/**
 * One subject of the conversion to version 1: it makes its new tables and copies the old rows,
 * then says what of them did not arrive. Its old tables are dropped once every part has compared.
 */
interface Part {
  apply(d: DatabaseSync): void;
  /** One sentence for each kind of row that is missing or too many. */
  compare(d: DatabaseSync): string[];
  oldTables: string[];
}

// ------------------------------------------------------------------ collections

const CHANNEL_COLUMNS = [
  'tg_id', 'username', 'title', 'about', 'participants', 'depth', 'discovered_via', 'status', 'score', 'reason', 'stats_json',
];
const EDGE_COLUMNS = ['from_tg_id', 'to_tg_id'];
const POST_COLUMNS = [
  'channel_tg_id', 'msg_id', 'date', 'text', 'views', 'forwards', 'is_forward', 'has_media', 'links_json',
  'prefilter', 'prefilter_reason', 'jev_json', 'llm_json',
];

/**
 * What a run's walk read becomes a collection of its project, one for every run, and the run
 * points at it. A post keeps its number. `status` and `snapshot` are not filled yet.
 */
const collections: Part = {
  apply(d) {
    d.exec(`
      CREATE TABLE collections (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        status TEXT,
        snapshot TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX collections_project_idx ON collections(project_id);

      CREATE TABLE collection_channels (
        collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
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
        PRIMARY KEY (collection_id, tg_id)
      );

      CREATE TABLE collection_edges (
        collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
        from_tg_id TEXT NOT NULL,
        to_tg_id TEXT NOT NULL,
        PRIMARY KEY (collection_id, from_tg_id, to_tg_id)
      );

      -- Without AUTOINCREMENT a new post counts on from the highest number.
      CREATE TABLE collection_posts (
        id INTEGER PRIMARY KEY,
        collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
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
        UNIQUE (collection_id, channel_tg_id, msg_id)
      );

      ALTER TABLE runs ADD COLUMN collection_id TEXT REFERENCES collections(id);
      CREATE INDEX runs_collection_idx ON runs(collection_id);

      INSERT INTO collections (id, project_id, created_at) SELECT 'col_' || id, project_id, created_at FROM runs;
      UPDATE runs SET collection_id = 'col_' || id;
    `);
    const copy = (to: string, from: string, columns: string[], ids: [string, string][] = []) => {
      const list = (prefix: string) => columns.map((c) => prefix + c).join(', ');
      d.exec(
        `INSERT INTO ${to} (${ids.map(([name]) => `${name}, `).join('')}collection_id, ${list('')})
         SELECT ${ids.map(([, value]) => `${value}, `).join('')}r.collection_id, ${list('o.')}
         FROM ${from} o JOIN runs r ON r.id = o.run_id ORDER BY o.rowid`,
      );
    };
    copy('collection_channels', 'run_channels', CHANNEL_COLUMNS);
    copy('collection_edges', 'run_edges', EDGE_COLUMNS);
    copy('collection_posts', 'run_posts', POST_COLUMNS, [['id', 'o.rowid']]);
  },

  compare(d) {
    const stored = (table: string) => `SELECT r.id AS run_id, t.* FROM ${table} t LEFT JOIN runs r ON r.collection_id = t.collection_id`;
    return [
      differences(d, {
        name: 'runs',
        columns: ['run_id', 'collection_id', 'project_id', 'created_at'],
        before: `SELECT id AS run_id, 'col_' || id AS collection_id, project_id, created_at FROM runs`,
        after: `SELECT r.id AS run_id, c.id AS collection_id, c.project_id, c.created_at
                FROM collections c LEFT JOIN runs r ON r.collection_id = c.id`,
        example: `'run ' || coalesce(run_id, collection_id)`,
      }),
      differences(d, {
        name: 'channels',
        columns: columnsOf(d, 'run_channels'),
        before: 'SELECT * FROM run_channels',
        after: stored('collection_channels'),
        example: `tg_id || ' of run ' || coalesce(run_id, 'none')`,
      }),
      differences(d, {
        name: 'edges',
        columns: columnsOf(d, 'run_edges'),
        before: 'SELECT * FROM run_edges',
        after: stored('collection_edges'),
        example: `from_tg_id || ' to ' || to_tg_id || ' of run ' || coalesce(run_id, 'none')`,
      }),
      differences(d, {
        name: 'posts',
        columns: ['id', ...columnsOf(d, 'run_posts')],
        before: 'SELECT rowid AS id, * FROM run_posts',
        after: stored('collection_posts'),
        // Never the text of a post: this goes to the console.
        example: `'post ' || id || ' of run ' || coalesce(run_id, 'none')`,
      }),
    ].flat();
  },

  oldTables: ['run_channels', 'run_edges', 'run_posts'],
};

// ------------------------------------------------------------------ comparing

interface Compared {
  name: string;
  columns: string[];
  /** A query for the old rows and one for the new, both with these columns. Each row has a key of its own. */
  before: string;
  after: string;
  /** An expression that names one row by its ids. */
  example: string;
}

/**
 * The columns that an old table really has. The comparison asks the table and not the lists that the
 * copy works from, so a column missing from those does not go unnoticed.
 */
function columnsOf(d: DatabaseSync, table: string): string[] {
  return d.prepare('SELECT name FROM pragma_table_info(?)').all(table).map((column) => column.name as string);
}

/**
 * Every column of every row, both ways. The type is compared beside the value, so that a number
 * does not pass for text; NULL and empty text differ anyway.
 */
function differences(d: DatabaseSync, { name, columns, before, after, example }: Compared): string[] {
  const typed = columns.map((c) => `typeof(${c}), ${c}`).join(', ');
  return [
    ['missing', before, after],
    ['too many', after, before],
  ].flatMap(([kind, rows, others]) => {
    const found = d
      .prepare(
        `SELECT count(*) AS n, min(${example}) AS example FROM
         (SELECT ${typed} FROM (${rows}) EXCEPT SELECT ${typed} FROM (${others}))`,
      )
      .get() as { n: number; example: string | null };
    return found.n === 0 ? [] : [`${name}: ${found.n} ${kind}, for example ${found.example}`];
  });
}

/** The references to rows that do not exist, each by the row that holds it. */
function brokenReferences(d: DatabaseSync): string[] {
  return (d.prepare('PRAGMA foreign_key_check').all() as { table: string; rowid: number; parent: string }[]).map(
    (v) => `${v.table} row ${v.rowid} to ${v.parent}`,
  );
}

// ------------------------------------------------------------------ rows that belong to nothing

const LOST_RUN = 'project_id NOT IN (SELECT id FROM projects)';
const NOT_OF_A_RUN = 'run_id NOT IN (SELECT id FROM runs WHERE project_id IN (SELECT id FROM projects))';

/**
 * The rows that would have no collection or no project to go to, in the order in which they can be
 * deleted. The app cannot make them, only a change by hand can. Events and digests stay with the
 * run id they have, so an event is in the way only when its run is.
 */
const ROWS_OF_NOTHING = [
  { table: 'run_posts', run: 'run_id', where: NOT_OF_A_RUN },
  { table: 'run_channels', run: 'run_id', where: NOT_OF_A_RUN },
  { table: 'run_edges', run: 'run_id', where: NOT_OF_A_RUN },
  { table: 'run_events', run: 'run_id', where: `run_id IN (SELECT id FROM runs WHERE ${LOST_RUN})` },
  { table: 'runs', run: 'id', where: LOST_RUN },
];

/** Dropping such rows silently is not for the app to decide, so it says how to remove them. */
function refuseRowsOfNothing(d: DatabaseSync): void {
  const found = ROWS_OF_NOTHING.map(({ table, run, where }) => ({
    table,
    where,
    ...(d.prepare(`SELECT count(*) AS n, min(${run}) AS example FROM ${table} WHERE ${where}`).get() as { n: number; example: string }),
  })).filter(({ n }) => n > 0);
  if (found.length === 0) return;
  throw new Error(
    `some rows belong to a run or a project that does not exist: ${found.map(({ n, table }) => `${n} in ${table}`).join(', ')} ` +
      `(for example of run ${found[0]!.example}). No page ever listed them, and they have no place in the new version. To remove them, open the ` +
      `database in an SQLite tool, run "${found.map(({ table, where }) => `DELETE FROM ${table} WHERE ${where};`).join(' ')}" and start again`,
  );
}

// ------------------------------------------------------------------ the list

const parts: Part[] = [collections];
const brokenBefore = new WeakMap<DatabaseSync, Set<string>>();

export const conversions: Conversion[] = [
  // Version 1: collections.
  {
    apply(d) {
      refuseRowsOfNothing(d);
      brokenBefore.set(d, new Set(brokenReferences(d)));
      for (const part of parts) part.apply(d);
    },
    check(d) {
      const differing = parts.flatMap((part) => part.compare(d));
      if (differing.length > 0) throw new Error(`the converted data is not the data that was there (${differing.join('; ')})`);
      for (const table of parts.flatMap((part) => part.oldTables)) d.exec(`DROP TABLE ${table}`);
      const broken = brokenReferences(d).filter((reference) => !brokenBefore.get(d)!.has(reference));
      if (broken.length > 0) {
        throw new Error(`the conversion left ${broken.length} reference(s) to nothing, for example ${broken[0]}`);
      }
    },
  },
];

/** The tables of version 0. Frozen: later shapes are made by conversions. */
export const VERSION_0_SCHEMA = `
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
