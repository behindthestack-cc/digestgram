import type { DatabaseSync } from 'node:sqlite';
import { conversionTo2 } from './conversionTo2.js';
import { conversionTo3 } from './conversionTo3.js';
import { conversionComments } from './conversionComments.js';
import { conversionScopeCheck } from './conversionScopeCheck.js';
import { conversionCombine } from './conversionCombine.js';
import { snapshots } from './convertedSnapshots.js';

/**
 * How the stored data gets from one version of the database to the next. The version is SQLite's
 * `user_version`; a database without one is version 0, which covers every release up to 0.3.x.
 *
 * `conversions[n]` turns version n into version n + 1, so the version of this app is the length of
 * the list. Nothing here opens, backs up or commits: `upgrade.ts` does that, and runs every missing
 * conversion in one transaction, with foreign keys off.
 *
 * A new install runs the whole list on the empty tables of version 0, so it cannot differ in shape
 * from a converted database. An entry that a release has shipped stays as it is; what comes later is
 * a new entry.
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
];

/**
 * What a run's walk read becomes a collection of its project, one for every run, and the run
 * points at it. A post keeps its number. The last two parts fill `status` and `snapshot`.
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
    // A post's verdicts are read through its run's selection and analysis, as the app reads them.
    const storedWithVerdicts = `SELECT r.id AS run_id, t.*, COALESCE(v.prefilter, 'keep') AS prefilter, v.prefilter_reason, v.jev_json, f.llm_json
      FROM collection_posts t LEFT JOIN runs r ON r.collection_id = t.collection_id
      LEFT JOIN selection_posts v ON v.selection_id = r.selection_id AND v.post_id = t.id
      LEFT JOIN filter_verdicts f ON f.analysis_id = r.analysis_id AND f.post_id = t.id`;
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
        after: storedWithVerdicts,
        // Never the text of a post: this goes to the console.
        example: `'post ' || id || ' of run ' || coalesce(run_id, 'none')`,
      }),
    ].flat();
  },

  oldTables: ['run_channels', 'run_edges', 'run_posts'],
};

// ------------------------------------------------------------------ selections

/**
 * Which posts of a run the prefilter is known to have judged: the ones it dropped, the ones with a
 * reason or a Jev verdict, and every post of a channel that the walk recorded as read, which every
 * release did after judging the channel's posts. A process that stopped in between left posts that
 * look kept but may never have been judged, and they get no row. The comparison uses this rule too,
 * so it finds a row that differs from the rule but not a mistake in the rule: the tests have to.
 */
const JUDGED = `(o.prefilter <> 'keep' OR o.prefilter_reason IS NOT NULL OR o.jev_json IS NOT NULL OR EXISTS
  (SELECT 1 FROM run_channels c WHERE c.run_id = o.run_id AND c.tg_id = o.channel_tg_id AND c.status IN ('fetched', 'gated_out', 'expanded')))`;

/**
 * The prefilter's and Jev's verdicts of a run become a selection of its collection, one for every
 * run, and the run points at it. The last two parts fill `status` and `snapshot`. It needs the
 * collections and their posts, so it comes after them.
 */
const selections: Part = {
  apply(d) {
    d.exec(`
      CREATE TABLE selections (
        id TEXT PRIMARY KEY,
        collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
        status TEXT,
        snapshot TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX selections_collection_idx ON selections(collection_id);

      CREATE TABLE selection_posts (
        selection_id TEXT NOT NULL REFERENCES selections(id) ON DELETE CASCADE,
        post_id INTEGER NOT NULL REFERENCES collection_posts(id) ON DELETE CASCADE,
        prefilter TEXT NOT NULL,
        prefilter_reason TEXT,
        jev_json TEXT,
        PRIMARY KEY (selection_id, post_id)
      ) WITHOUT ROWID;
      -- For deleting posts: each one looks up its verdicts.
      CREATE INDEX selection_posts_post_idx ON selection_posts(post_id);

      ALTER TABLE runs ADD COLUMN selection_id TEXT REFERENCES selections(id);
      CREATE INDEX runs_selection_idx ON runs(selection_id);

      INSERT INTO selections (id, collection_id, created_at) SELECT 'sel_' || id, collection_id, created_at FROM runs;
      UPDATE runs SET selection_id = 'sel_' || id;

      INSERT INTO selection_posts (selection_id, post_id, prefilter, prefilter_reason, jev_json)
      SELECT r.selection_id, o.rowid, o.prefilter, o.prefilter_reason, o.jev_json
      FROM run_posts o JOIN runs r ON r.id = o.run_id WHERE ${JUDGED};
    `);
  },

  compare(d) {
    return [
      differences(d, {
        name: 'selections',
        columns: ['run_id', 'selection_id', 'collection_id', 'created_at'],
        before: `SELECT id AS run_id, 'sel_' || id AS selection_id, 'col_' || id AS collection_id, created_at FROM runs`,
        after: `SELECT r.id AS run_id, s.id AS selection_id, s.collection_id, s.created_at
                FROM selections s LEFT JOIN runs r ON r.selection_id = s.id`,
        example: `'run ' || coalesce(run_id, selection_id)`,
      }),
      // The posts compare every verdict; this one that exactly the judged posts have a row.
      differences(d, {
        name: 'verdicts',
        columns: ['post_id', 'run_id', 'prefilter', 'prefilter_reason', 'jev_json'],
        before: `SELECT o.rowid AS post_id, o.run_id, o.prefilter, o.prefilter_reason, o.jev_json FROM run_posts o WHERE ${JUDGED}`,
        after: `SELECT v.post_id, r.id AS run_id, v.prefilter, v.prefilter_reason, v.jev_json
                FROM selection_posts v LEFT JOIN runs r ON r.selection_id = v.selection_id`,
        example: `'post ' || post_id || ' of run ' || coalesce(run_id, 'none')`,
      }),
    ].flat();
  },

  oldTables: [],
};

// ------------------------------------------------------------------ analyses

/** A run that points at a digest that is not there: the digest was deleted. */
const DIGEST_DELETED = 'r.digest_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM digests_before g WHERE g.id = r.digest_id)';

/**
 * The analyses that stored runs have: one for each digest whose run is still there, one for a run that
 * had its digest deleted, and one for a run that has no digest although its filter model ran. A digest
 * whose run is gone belongs to no selection and gets none, rather than an invented one. An analysis is
 * as old as its digest, or else as its run. The comparison of analyses uses these rules too, so it finds
 * a row that differs from them but not a mistake in them: the tests have to. Digests and filter verdicts
 * are compared without them.
 */
const ANALYSES = `
  SELECT 'ana_' || g.id AS analysis_id, r.id AS run_id, 'done' AS status, g.id AS digest_id, g.created_at
  FROM digests_before g JOIN runs r ON r.id = g.run_id
  UNION ALL
  SELECT 'ana_' || r.id, r.id, CASE WHEN ${DIGEST_DELETED} THEN 'digest_deleted' ELSE 'unfinished' END, r.digest_id, r.created_at
  FROM runs r
  WHERE (${DIGEST_DELETED}) OR NOT EXISTS (SELECT 1 FROM digests_before g WHERE g.run_id = r.id) AND (
    EXISTS (SELECT 1 FROM run_posts o WHERE o.run_id = r.id AND o.llm_json IS NOT NULL)
    OR CASE WHEN json_valid(r.stats_json) THEN json_extract(r.stats_json, '$.llmFilterUsed') END = 1)`;

/** A run's own analysis: of the digest it points at, deleted or not, or else of its newest one. */
const ANALYSIS_OF_RUN = `SELECT e.analysis_id FROM (${ANALYSES}) e WHERE e.run_id = runs.id
  ORDER BY e.digest_id IS runs.digest_id DESC, e.created_at DESC, e.analysis_id DESC LIMIT 1`;

/**
 * The filter model's verdicts move from the posts to an analysis of the run's selection, and a digest
 * points at the analysis it is the result of. A digest stays the row it was. It needs the selections.
 */
const analyses: Part = {
  apply(d) {
    d.exec(`
      -- What the digests were, for the rules above and the comparison. Each run looks its digests up.
      CREATE TEMP TABLE digests_before AS SELECT * FROM digests;
      CREATE INDEX temp.digests_before_id_idx ON digests_before(id);
      CREATE INDEX temp.digests_before_run_idx ON digests_before(run_id);

      CREATE TABLE analyses (
        id TEXT PRIMARY KEY,
        selection_id TEXT NOT NULL REFERENCES selections(id) ON DELETE CASCADE,
        kind TEXT NOT NULL,
        status TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX analyses_selection_idx ON analyses(selection_id);

      CREATE TABLE filter_verdicts (
        analysis_id TEXT NOT NULL REFERENCES analyses(id) ON DELETE CASCADE,
        post_id INTEGER NOT NULL REFERENCES collection_posts(id) ON DELETE CASCADE,
        llm_json TEXT NOT NULL,
        PRIMARY KEY (analysis_id, post_id)
      ) WITHOUT ROWID;
      CREATE INDEX filter_verdicts_post_idx ON filter_verdicts(post_id);

      ALTER TABLE runs ADD COLUMN analysis_id TEXT REFERENCES analyses(id);
      CREATE INDEX runs_analysis_idx ON runs(analysis_id);
      -- A digest goes with its own project, not with the one its run was in.
      ALTER TABLE digests ADD COLUMN analysis_id TEXT REFERENCES analyses(id) ON DELETE SET NULL;
      CREATE UNIQUE INDEX digests_analysis_idx ON digests(analysis_id);

      INSERT INTO analyses (id, selection_id, kind, status, created_at)
      SELECT e.analysis_id, r.selection_id, 'digest', e.status, e.created_at FROM (${ANALYSES}) e JOIN runs r ON r.id = e.run_id;
      UPDATE runs SET analysis_id = (${ANALYSIS_OF_RUN});
      UPDATE digests SET analysis_id = (SELECT a.id FROM analyses a WHERE a.id = 'ana_' || digests.id);

      INSERT INTO filter_verdicts (analysis_id, post_id, llm_json)
      SELECT r.analysis_id, o.rowid, o.llm_json FROM run_posts o JOIN runs r ON r.id = o.run_id WHERE o.llm_json IS NOT NULL;
    `);
  },

  compare(d) {
    return [
      differences(d, {
        name: 'analyses',
        columns: ['analysis_id', 'run_id', 'selection_id', 'kind', 'status', 'created_at'],
        before: `SELECT e.analysis_id, r.id AS run_id, 'sel_' || r.id AS selection_id, 'digest' AS kind, e.status, e.created_at
                 FROM (${ANALYSES}) e JOIN runs r ON r.id = e.run_id`,
        after: `SELECT a.id AS analysis_id, r.id AS run_id, a.selection_id, a.kind, a.status, a.created_at
                FROM analyses a LEFT JOIN runs r ON r.selection_id = a.selection_id`,
        example: `analysis_id || ' of run ' || coalesce(run_id, 'none')`,
      }),
      differences(d, {
        name: 'analyses of runs',
        columns: ['run_id', 'analysis_id'],
        before: `SELECT runs.id AS run_id, (${ANALYSIS_OF_RUN}) AS analysis_id FROM runs`,
        after: 'SELECT id AS run_id, analysis_id FROM runs',
        example: `'run ' || run_id`,
      }),
      // The posts compare every verdict; this one that no analysis holds another.
      differences(d, {
        name: 'filter verdicts',
        columns: ['post_id', 'run_id', 'llm_json'],
        before: 'SELECT rowid AS post_id, run_id, llm_json FROM run_posts WHERE llm_json IS NOT NULL',
        after: `SELECT v.post_id, r.id AS run_id, v.llm_json
                FROM filter_verdicts v LEFT JOIN runs r ON r.analysis_id = v.analysis_id`,
        example: `'post ' || post_id || ' of run ' || coalesce(run_id, 'none')`,
      }),
      // Ids only in the examples: a digest's words do not go to the console.
      differences(d, {
        name: 'digests',
        columns: columnsOf(d, 'digests_before'),
        before: 'SELECT * FROM digests_before',
        after: 'SELECT * FROM digests',
        example: `'digest ' || id`,
      }),
      differences(d, {
        name: 'analyses of digests',
        columns: ['id', 'analysis_id'],
        before: `SELECT g.id, CASE WHEN r.id IS NOT NULL THEN 'ana_' || g.id END AS analysis_id
                 FROM digests_before g LEFT JOIN runs r ON r.id = g.run_id`,
        after: 'SELECT id, analysis_id FROM digests',
        example: `'digest ' || id`,
      }),
    ].flat();
  },

  oldTables: ['digests_before'],
};

// ------------------------------------------------------------------ states

/** The phases that a run is in only after its walk. */
const AFTER_WALK = "('llm_filter', 'write', 'proofread', 'render', 'done')";

/**
 * Whether something stored shows that the run's walk ran to its end. A cancel request was only ever
 * honoured during the walk, so a cancelled run never did. Otherwise: the run is done, it is or was
 * in a phase after the walk, its filter model ran, it failed because no post survived, or it has a
 * digest. Without any of these nobody knows, and the walk counts as not ended.
 */
const WALK_ENDED = `r.status <> 'cancelled' AND (r.status = 'done'
  OR r.phase IN ${AFTER_WALK}
  OR EXISTS (SELECT 1 FROM run_events e WHERE e.run_id = r.id AND e.type = 'phase'
    AND CASE WHEN json_valid(e.data_json) THEN json_extract(e.data_json, '$.phase') IN ${AFTER_WALK} END)
  OR CASE WHEN json_valid(r.stats_json) THEN json_extract(r.stats_json, '$.llmFilterUsed') END IS 1
  OR r.error LIKE 'No posts survived filtering%'
  OR EXISTS (SELECT 1 FROM run_posts o WHERE o.run_id = r.id AND o.llm_json IS NOT NULL)
  OR EXISTS (SELECT 1 FROM digests_before g WHERE g.run_id = r.id))`;

/**
 * Whether every post of the run has a prefilter verdict, and Jev's answer if the prefilter kept it.
 * A post for which Jev's request failed has no answer, only the note of the failure.
 */
const ALL_JUDGED = `NOT EXISTS (SELECT 1 FROM collection_posts p
  LEFT JOIN selection_posts v ON v.selection_id = r.selection_id AND v.post_id = p.id
  WHERE p.collection_id = r.collection_id AND (v.post_id IS NULL OR v.prefilter = 'keep' AND
    CASE WHEN json_valid(v.jev_json) THEN json_extract(v.jev_json, '$.reason') IS 'jev_error' ELSE 1 END))`;

const COLLECTION_STATE = `CASE WHEN ${WALK_ENDED} THEN 'finished' ELSE 'incomplete' END`;
const SELECTION_STATE = `CASE WHEN ${WALK_ENDED} AND ${ALL_JUDGED} THEN 'finished' ELSE 'incomplete' END`;

/**
 * Each collection and selection becomes finished or incomplete, never more than the stored data
 * shows. No run can still be writing one: the conversion has the database to itself. It needs the
 * other parts, and their old tables.
 */
const states: Part = {
  apply(d) {
    d.exec(`
      UPDATE collections SET status = (SELECT ${COLLECTION_STATE} FROM runs r WHERE r.collection_id = collections.id);
      UPDATE selections SET status = (SELECT ${SELECTION_STATE} FROM runs r WHERE r.selection_id = selections.id);
    `);
  },

  compare(d) {
    return [
      differences(d, {
        name: 'states of collections',
        columns: ['id', 'status'],
        before: `SELECT r.collection_id AS id, ${COLLECTION_STATE} AS status FROM runs r`,
        after: 'SELECT id, status FROM collections',
        example: 'id',
      }),
      differences(d, {
        name: 'states of selections',
        columns: ['id', 'status'],
        before: `SELECT r.selection_id AS id, ${SELECTION_STATE} AS status FROM runs r`,
        after: 'SELECT id, status FROM selections',
        example: 'id',
      }),
    ].flat();
  },

  oldTables: [],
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

const NOT_OF_A_PROJECT = 'project_id NOT IN (SELECT id FROM projects)';
const NOT_OF_A_RUN = 'run_id NOT IN (SELECT id FROM runs WHERE project_id IN (SELECT id FROM projects))';

/**
 * The rows that would have no collection or no project to go to, in the order in which they can be
 * deleted. The app cannot make them, only a change by hand can. Events and digests stay with the
 * run id they have, so an event is in the way only when its run is, and a digest only when its
 * project is.
 */
const ROWS_OF_NOTHING = [
  { table: 'run_posts', example: "'of run ' || run_id", where: NOT_OF_A_RUN },
  { table: 'run_channels', example: "'of run ' || run_id", where: NOT_OF_A_RUN },
  { table: 'run_edges', example: "'of run ' || run_id", where: NOT_OF_A_RUN },
  { table: 'run_events', example: "'of run ' || run_id", where: `run_id IN (SELECT id FROM runs WHERE ${NOT_OF_A_PROJECT})` },
  { table: 'runs', example: "'of run ' || id", where: NOT_OF_A_PROJECT },
  { table: 'digests', example: "'digest ' || id", where: NOT_OF_A_PROJECT },
];

/** Dropping such rows silently is not for the app to decide, so it says how to remove them. */
function refuseRowsOfNothing(d: DatabaseSync): void {
  const found = ROWS_OF_NOTHING.map(({ table, example, where }) => ({
    table,
    where,
    ...(d.prepare(`SELECT count(*) AS n, min(${example}) AS example FROM ${table} WHERE ${where}`).get() as { n: number; example: string }),
  })).filter(({ n }) => n > 0);
  if (found.length === 0) return;
  // Unlike the rest, such a digest was in the list of all digests.
  const listed = found.some(({ table }) => table === 'digests')
    ? 'Only digests among them were ever listed, so copy what you want to keep of those first; none has a place'
    : 'No page ever listed them, and they have no place';
  throw new Error(
    `some rows belong to a run or a project that does not exist: ${found.map(({ n, table }) => `${n} in ${table}`).join(', ')} ` +
      `(for example ${found[0]!.example}). ${listed} in the new version. To remove them, open the ` +
      `database in an SQLite tool, run "${found.map(({ table, where }) => `DELETE FROM ${table} WHERE ${where};`).join(' ')}" and start again`,
  );
}

// ------------------------------------------------------------------ versions up to 0.3.x

const OLD_VERSION_MESSAGE =
  'This database was made or converted by Digestgram 0.4.0 or newer. Start that version. ' +
  'To go back after a conversion, move this database into another folder, together with its -wal and -shm files, ' +
  'and copy the *.backup.sqlite file to where the database was.';

/**
 * Releases up to 0.3.x know no version numbers. At each start they create whichever of their tables
 * are missing and then an index on `run_posts(run_id, prefilter)`. Left over under the old names,
 * the three dropped tables make them create nothing, and `prefilter` makes the index fail with the
 * message: it is a virtual column that cannot be computed, so it needs a row to be computed for.
 *
 * The column has no declared type on purpose. With one, `PRAGMA integrity_check` computes it too
 * and fails. Reading every column of `run_posts` fails as well: read the stored ones only.
 */
const GUARD_FOR_OLD_VERSIONS = `
  CREATE TABLE run_channels (unused);
  CREATE TABLE run_edges (unused);
  CREATE TABLE run_posts (run_id);
  INSERT INTO run_posts VALUES (NULL);
  ALTER TABLE run_posts ADD COLUMN prefilter GENERATED ALWAYS AS (json_extract('{}', '${OLD_VERSION_MESSAGE}')) VIRTUAL;
`;

// ------------------------------------------------------------------ the list

// The states and the snapshots are made from the converted rows, so they come last.
const parts: Part[] = [collections, selections, analyses, states, snapshots];
const brokenBefore = new WeakMap<DatabaseSync, Set<string>>();

export const conversions: Conversion[] = [
  // Version 1: collections, selections and analyses.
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
      d.exec(GUARD_FOR_OLD_VERSIONS);
      const broken = brokenReferences(d).filter((reference) => !brokenBefore.get(d)!.has(reference));
      if (broken.length > 0) {
        throw new Error(`the conversion left ${broken.length} reference(s) to nothing, for example ${broken[0]}`);
      }
    },
  },
  // Version 2: what spec #66 adds.
  conversionTo2,
  // Version 3: what spec #67 adds.
  conversionTo3,
  // What spec #69 adds: the comments.
  conversionComments,
  // What spec #68 adds: the scope check.
  conversionScopeCheck,
  // Version 6: what spec #70 adds, combining and refreshing. Open until its release.
  conversionCombine,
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
