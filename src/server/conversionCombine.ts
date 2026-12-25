import type { DatabaseSync } from 'node:sqlite';
import type { Conversion } from './conversions.js';

/**
 * The conversion of spec #70, combining collections and selections and refreshing them. Its number is
 * its place in the list of `conversions.ts`.
 *
 * **Open until the release that has it is out, frozen afterwards.** Until then a later ticket of the
 * spec adds to this file and makes no conversion of its own.
 *
 * It adds what a merged collection was made from (#159), what each side of a combined selection said
 * of its posts (#160), and lets a run be a merge or a combination, and it adds what a refresh needs
 * (#161), how far a walk read each channel (#163), and the written answers to what changed (#164).
 * No old row changes.
 */

const NEW_TABLES = `
  -- What a merged collection was made from, as a tree: the collections that were merged, and below
  -- one that was itself merged, its own parts, so that nothing of the first walks is lost.
  -- source_id has no foreign key, so that the source can be deleted; its name, state, snapshot and
  -- time are kept here. place: where it stands among its siblings. read_at is when its walk ended;
  -- read_from says where that time came from when nobody noted it.
  CREATE TABLE collection_parts (
    id INTEGER PRIMARY KEY,
    collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
    parent_id INTEGER REFERENCES collection_parts(id) ON DELETE CASCADE,
    place INTEGER NOT NULL,
    source_id TEXT NOT NULL,
    source_name TEXT NOT NULL,
    short_name TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('finished', 'incomplete')),
    snapshot TEXT,
    read_at TEXT NOT NULL,
    read_from TEXT,
    source_created_at TEXT NOT NULL
  );
  CREATE INDEX collection_parts_collection_idx ON collection_parts(collection_id);
  CREATE INDEX collection_parts_parent_idx ON collection_parts(parent_id);
  CREATE INDEX collection_parts_source_idx ON collection_parts(source_id);

  -- What the walk of a part without parts of its own did: its channels and its edges.
  CREATE TABLE part_channels (
    part_id INTEGER NOT NULL REFERENCES collection_parts(id) ON DELETE CASCADE,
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
    PRIMARY KEY (part_id, tg_id)
  ) WITHOUT ROWID;
  CREATE TABLE part_edges (
    part_id INTEGER NOT NULL REFERENCES collection_parts(id) ON DELETE CASCADE,
    from_tg_id TEXT NOT NULL,
    to_tg_id TEXT NOT NULL,
    PRIMARY KEY (part_id, from_tg_id, to_tg_id)
  ) WITHOUT ROWID;

  -- A post of a merged collection: the part (without parts) whose reading it holds, and whether
  -- the texts that were read of it differ.
  CREATE TABLE merged_posts (
    post_id INTEGER PRIMARY KEY REFERENCES collection_posts(id) ON DELETE CASCADE,
    version_part_id INTEGER NOT NULL REFERENCES collection_parts(id) ON DELETE CASCADE,
    edited INTEGER NOT NULL CHECK (edited IN (0, 1))
  );
  CREATE INDEX merged_posts_part_idx ON merged_posts(version_part_id);

  -- The parts (without parts) that had a post. What the pages show is the part of the merge above it.
  CREATE TABLE post_origins (
    post_id INTEGER NOT NULL REFERENCES collection_posts(id) ON DELETE CASCADE,
    part_id INTEGER NOT NULL REFERENCES collection_parts(id) ON DELETE CASCADE,
    PRIMARY KEY (post_id, part_id)
  ) WITHOUT ROWID;
  CREATE INDEX post_origins_part_idx ON post_origins(part_id);
`;

/**
 * What each side of a combined selection said of a post (#160), a copy, so that it stays when the
 * side is deleted. `path` is the side's place in the tree: '0' or '1', and '0.1' for the second side
 * of a first side that was itself combined. A post the side's collection never had has no row.
 * `other_text`: the side judged another text of the post.
 */
function addCombinedSides(d: DatabaseSync): void {
  d.exec(`
    CREATE TABLE combined_sides (
      selection_id TEXT NOT NULL REFERENCES selections(id) ON DELETE CASCADE,
      post_id INTEGER NOT NULL REFERENCES collection_posts(id) ON DELETE CASCADE,
      path TEXT NOT NULL,
      state TEXT NOT NULL CHECK (state IN ('kept', 'left_out', 'unanswered')),
      prefilter TEXT,
      prefilter_reason TEXT,
      jev_json TEXT,
      other_text INTEGER NOT NULL CHECK (other_text IN (0, 1)),
      PRIMARY KEY (selection_id, post_id, path)
    ) WITHOUT ROWID;
    CREATE INDEX combined_sides_post_idx ON combined_sides(post_id);
  `);
}

/** `runs` again with the same rows and a CHECK that also lets a run be a merge. SQLite can't change a CHECK. */
function remakeRuns(d: DatabaseSync): void {
  const of = (type: string) =>
    d.prepare("SELECT sql FROM sqlite_schema WHERE tbl_name = 'runs' AND type = ? AND sql IS NOT NULL").all(type).map((r) => r.sql as string);
  const [table] = of('table');
  const indexes = of('index');
  const made = table!.replace(/^CREATE TABLE "?runs"?/, 'CREATE TABLE runs_remade').replace(/kind IN \(([^)]*)\)/, "kind IN ($1, 'merge', 'combine')");
  if (!made.includes("'merge', 'combine')") || !made.startsWith('CREATE TABLE runs_remade')) throw new Error('the table of the runs is not as expected');
  d.exec(made);
  const columns = d.prepare("SELECT name FROM pragma_table_info('runs')").all().map((c) => c.name as string).join(', ');
  d.exec(`INSERT INTO runs_remade (rowid, ${columns}) SELECT rowid, ${columns} FROM runs`);
  const differing = (one: string, other: string) =>
    d.prepare(`SELECT 1 FROM (SELECT rowid, ${columns} FROM ${one} EXCEPT SELECT rowid, ${columns} FROM ${other}) LIMIT 1`).get();
  if (differing('runs', 'runs_remade') || differing('runs_remade', 'runs')) throw new Error('the converted data is not the data that was there (runs)');
  d.exec('DROP TABLE runs');
  d.exec('ALTER TABLE runs_remade RENAME TO runs');
  for (const index of indexes) d.exec(index);
}

/** Refreshing a collection (#161): the chain, the line of what was refreshed, and findings taken over. */
function addRefresh(d: DatabaseSync): void {
  d.exec(`
    -- A refresh and its plan. collection_id is the collection that is refreshed, without a foreign
    -- key, so that it can be deleted; \`plan\` holds what the user chose and was shown.
    CREATE TABLE refreshes (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      collection_id TEXT NOT NULL,
      plan TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX refreshes_collection_idx ON refreshes(collection_id);
    CREATE TABLE refresh_steps (
      refresh_id TEXT NOT NULL REFERENCES refreshes(id) ON DELETE CASCADE,
      number INTEGER NOT NULL,
      step TEXT NOT NULL,
      PRIMARY KEY (refresh_id, number)
    ) WITHOUT ROWID;

    -- What a collection, selection or analysis is the refresh of, as JSON with the id and name of
    -- that moment. It goes with what it describes; of_id has no foreign key, so that the original can
    -- be deleted. A table of its own, so that no old row changes.
    CREATE TABLE refresh_lines (
      collection_id TEXT UNIQUE REFERENCES collections(id) ON DELETE CASCADE,
      selection_id TEXT UNIQUE REFERENCES selections(id) ON DELETE CASCADE,
      analysis_id TEXT UNIQUE REFERENCES analyses(id) ON DELETE CASCADE,
      of_id TEXT NOT NULL,
      of_json TEXT NOT NULL,
      CHECK ((collection_id IS NOT NULL) + (selection_id IS NOT NULL) + (analysis_id IS NOT NULL) = 1)
    );
    CREATE INDEX refresh_lines_of_idx ON refresh_lines(of_id);

    -- The posts of an analysis that no reader of it read: their findings are those of an earlier
    -- analysis. from_* says where they were really read, also after several refreshes.
    CREATE TABLE taken_over_posts (
      analysis_id TEXT NOT NULL REFERENCES analyses(id) ON DELETE CASCADE,
      post_id INTEGER NOT NULL REFERENCES collection_posts(id) ON DELETE CASCADE,
      from_analysis_id TEXT NOT NULL,
      from_name TEXT NOT NULL,
      read_at TEXT NOT NULL,
      PRIMARY KEY (analysis_id, post_id)
    ) WITHOUT ROWID;
    CREATE INDEX taken_over_posts_post_idx ON taken_over_posts(post_id);
  `);
}

/**
 * How far a walk really read a channel (#163): 'whole' to the start of the window or the first post,
 * 'cut' by a limit. A walk of a part of a merged collection has its own.
 */
function addReadings(d: DatabaseSync): void {
  d.exec(`
    CREATE TABLE channel_readings (
      collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
      tg_id TEXT NOT NULL,
      read_at TEXT NOT NULL,
      reach TEXT NOT NULL CHECK (reach IN ('whole', 'cut')),
      PRIMARY KEY (collection_id, tg_id)
    ) WITHOUT ROWID;
    CREATE TABLE part_readings (
      part_id INTEGER NOT NULL REFERENCES collection_parts(id) ON DELETE CASCADE,
      tg_id TEXT NOT NULL,
      read_at TEXT NOT NULL,
      reach TEXT NOT NULL CHECK (reach IN ('whole', 'cut')),
      PRIMARY KEY (part_id, tg_id)
    ) WITHOUT ROWID;
  `);
}

/** The written answers to what changed (#164). since_id has no foreign key: the answer stays when the older analysis is deleted. */
function addChangeAnswers(d: DatabaseSync): void {
  d.exec(`
    CREATE TABLE change_answers (
      id INTEGER PRIMARY KEY,
      analysis_id TEXT NOT NULL REFERENCES analyses(id) ON DELETE CASCADE,
      since_id TEXT NOT NULL,
      answer TEXT NOT NULL,
      written_at TEXT NOT NULL
    );
    CREATE INDEX change_answers_analysis_idx ON change_answers(analysis_id);
  `);
}

export const conversionCombine: Conversion = {
  apply(d) {
    remakeRuns(d);
    d.exec(NEW_TABLES);
    addCombinedSides(d);
    addRefresh(d);
    addReadings(d);
    addChangeAnswers(d);
  },
};
