import type { DatabaseSync } from 'node:sqlite';
import type { Conversion } from './db/conversions.js';

/**
 * The conversion of spec #68, the scope check. Its number is its place in the list of
 * `db/conversions.ts`.
 *
 * **Open until the release that has it is out, frozen afterwards.** Until then a later ticket of the
 * spec changes this file and makes no conversion of its own.
 *
 * It adds the scope checks with the posts they asked and what a selection was made for, and lets a
 * run be a scope check. No old row changes.
 */

const NEW_TABLES = `
  -- A scope check of a selection. post_question was asked about every post; made_question is the one
  -- code made of question and columns (the user can change the sentence). pair_key names the
  -- selection's question for the posts with model and wording: a finished check of it is given back.
  -- groups_json: the posts of each group when it started. result_json: the result with the numbers it
  -- rests on, written when it is done; a finished check doesn't change.
  CREATE TABLE scope_checks (
    id TEXT PRIMARY KEY,
    selection_id TEXT NOT NULL REFERENCES selections(id) ON DELETE CASCADE,
    run_id TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('running', 'done', 'failed', 'cancelled')),
    question TEXT NOT NULL,
    columns_json TEXT NOT NULL,
    made_question TEXT NOT NULL,
    post_question TEXT NOT NULL,
    pair_key TEXT NOT NULL,
    seed INTEGER NOT NULL,
    selected_size INTEGER NOT NULL,
    left_out_size INTEGER NOT NULL,
    smaller INTEGER NOT NULL CHECK (smaller IN (0, 1)),
    model TEXT NOT NULL,
    wording INTEGER NOT NULL,
    limits_json TEXT NOT NULL,
    groups_json TEXT NOT NULL,
    result_json TEXT,
    -- The search words of the check and what they found (#146); NULL before there are any.
    search_json TEXT,
    -- What the question is: the user's own, or the selection's criteria asked as a question (#149).
    about TEXT NOT NULL DEFAULT 'question' CHECK (about IN ('question', 'criteria')),
    -- Started without a press on its button (#148): by the form after a pause, or beside a run.
    auto INTEGER NOT NULL DEFAULT 0 CHECK (auto IN (0, 1)),
    -- Cancelled because a newer question took its place; such a pair is asked again by itself.
    superseded INTEGER NOT NULL DEFAULT 0 CHECK (superseded IN (0, 1)),
    -- The stronger model of the check (#147), '' when none reads, and what it was to read
    -- (scopeCheck/reading.ts); NULL until the reading starts.
    reader_model TEXT NOT NULL DEFAULT '',
    reading_json TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX scope_checks_selection_idx ON scope_checks(selection_id, created_at);
  -- Two starts at once for the same pair give one check. One that a newer question ended may still
  -- wait for its last answer when its pair is asked again.
  CREATE UNIQUE INDEX scope_checks_running_idx ON scope_checks(selection_id, pair_key) WHERE status = 'running' AND superseded = 0;

  -- A post a check asked. place: where it stands in the draw of its group, from 0; NULL for a post
  -- that was asked for another reason than the sample. probability: Jev's "yes", NULL while it isn't
  -- there; failure then says why none came.
  CREATE TABLE scope_check_posts (
    check_id TEXT NOT NULL REFERENCES scope_checks(id) ON DELETE CASCADE,
    post_id INTEGER NOT NULL REFERENCES collection_posts(id) ON DELETE CASCADE,
    stratum TEXT NOT NULL CHECK (stratum IN ('selected', 'left_out', 'not_sampled')),
    place INTEGER,
    probability REAL,
    -- What the stronger model says of the post (#147): 1 matching, 0 not; NULL when it didn't read it.
    reader INTEGER CHECK (reader IN (0, 1)),
    failure TEXT,
    -- What a person says of a left-out post (#167): 1 it matters, 0 it doesn't; NULL when they haven't.
    judged INTEGER CHECK (judged IN (0, 1)),
    PRIMARY KEY (check_id, post_id)
  ) WITHOUT ROWID;
  CREATE INDEX scope_check_posts_post_idx ON scope_check_posts(post_id);

  -- The check of a question or a digest (#148), by the run that asked it: written beside the
  -- snapshot, never into it. check_id: the check of the pair, NULL where none was made; why says why
  -- not. note_json: what the method note needs of the check, kept here once the check has ended, so
  -- that it survives the check.
  CREATE TABLE checks_of_runs (
    run_id TEXT PRIMARY KEY REFERENCES runs(id) ON DELETE CASCADE,
    check_id TEXT,
    why TEXT,
    note_json TEXT
  ) WITHOUT ROWID;
  CREATE INDEX checks_of_runs_check_idx ON checks_of_runs(check_id);

  -- What a selection made from a way out of a check was made for, so that the same question can be
  -- asked of it (#149). The check may go with its selection; this stays with the new one.
  CREATE TABLE selection_made_for (
    selection_id TEXT PRIMARY KEY REFERENCES selections(id) ON DELETE CASCADE,
    source_selection_id TEXT NOT NULL,
    question TEXT NOT NULL,
    columns_json TEXT NOT NULL,
    post_question TEXT,
    language TEXT,
    models_json TEXT,
    -- 'criteria' where a digest's check of the criteria found it (#148): then the question column is no question.
    about TEXT NOT NULL DEFAULT 'question' CHECK (about IN ('question', 'criteria'))
  ) WITHOUT ROWID;
`;

/** `runs` again with the same rows and a CHECK that also lets a run be a scope check. SQLite can't change a CHECK. */
function remakeRuns(d: DatabaseSync): void {
  const of = (type: string) =>
    d.prepare("SELECT sql FROM sqlite_schema WHERE tbl_name = 'runs' AND type = ? AND sql IS NOT NULL").all(type).map((r) => r.sql as string);
  const [table] = of('table');
  const indexes = of('index');
  const made = table!.replace(/^CREATE TABLE "?runs"?/, 'CREATE TABLE runs_remade').replace(/kind IN \(([^)]*)\)/, "kind IN ($1, 'scope_check')");
  if (!made.includes("'scope_check')") || !made.startsWith('CREATE TABLE runs_remade')) throw new Error('the table of the runs is not as expected');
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

export const conversionScopeCheck: Conversion = {
  apply(d) {
    remakeRuns(d);
    d.exec(NEW_TABLES);
  },
};
