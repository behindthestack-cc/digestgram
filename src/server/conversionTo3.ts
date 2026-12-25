import type { DatabaseSync } from 'node:sqlite';
import type { Conversion } from './db/conversions.js';

/**
 * The conversion to version 3, the database of release 0.6.0 (spec #67).
 *
 * **Open until 0.6.0 is released, frozen afterwards.** Until then a later ticket of the spec changes
 * this file and makes no version 4: add the columns and tables it needs here. After the release the
 * list is what 0.6.0 shipped, and what comes later is a new conversion.
 *
 * It adds what a question of a selection stores, `analysis_parts`, `findings` and an analysis's written
 * answer, the saved `prompts`, the trials of a question, and gives a run the kinds `question` and
 * `trial`. No old row changes.
 */

/** The kinds a run can have. SQLite can't change a CHECK, so `runs` is made again when they change. */
const RUN_KINDS = ['walk', 'selection', 'digest', 'question', 'trial'];

const NEW_TABLES = `
  -- What each part of a question's analysis did: written when the analysis starts, as not reached,
  -- and then with each answer, in the same transaction as its findings. A read part never changes.
  CREATE TABLE analysis_parts (
    analysis_id TEXT NOT NULL REFERENCES analyses(id) ON DELETE CASCADE,
    number INTEGER NOT NULL,
    posts INTEGER NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('read', 'failed', 'not_reached')),
    error TEXT,
    -- How many of its posts were read. All of them, or those of the pieces that were.
    read_posts INTEGER NOT NULL DEFAULT 0,
    -- Which posts of the part (from, to) are asked about together, whether they were read, and why not
    -- (#109). Null until a request about it has ended: then it is asked as a whole.
    pieces TEXT,
    -- What the page needs to know about why it failed: 'refused' when the reader model is gone or won't
    -- take the request.
    cause TEXT CHECK (cause IN ('refused')),
    PRIMARY KEY (analysis_id, number)
  ) WITHOUT ROWID;

  -- One row of a result table. \`position\` orders the findings of a part by post and then by their
  -- place in the answer, so that the order doesn't depend on which reader was quicker.
  CREATE TABLE findings (
    id INTEGER PRIMARY KEY,
    analysis_id TEXT NOT NULL REFERENCES analyses(id) ON DELETE CASCADE,
    part INTEGER NOT NULL,
    position INTEGER NOT NULL,
    post_id INTEGER REFERENCES collection_posts(id) ON DELETE CASCADE,
    quote TEXT NOT NULL,
    -- What the reader wrote, when \`quote\` is the passage of the post that is close to it (#117).
    reader_quote TEXT,
    quote_start INTEGER,
    quote_end INTEGER,
    translation TEXT NOT NULL,
    verified INTEGER NOT NULL CHECK (verified IN (0, 1)),
    unverified_reason TEXT,
    values_json TEXT NOT NULL,
    -- What the page shows and the answer names: 1 to N in the table's order, given by code.
    number INTEGER NOT NULL DEFAULT 0,
    -- Left out of what is written from now on (#108). It keeps its number.
    excluded INTEGER NOT NULL DEFAULT 0 CHECK (excluded IN (0, 1)),
    -- When it was excluded, and why if the user said.
    excluded_at TEXT,
    excluded_reason TEXT,
    CHECK (verified = 0 OR post_id IS NOT NULL AND quote_start IS NOT NULL AND quote_end IS NOT NULL)
  );
  CREATE INDEX findings_analysis_idx ON findings(analysis_id, part, position);
  CREATE INDEX findings_post_idx ON findings(post_id);

  -- A question saved for reuse (#111), of the app and not of a project. \`values_json\` holds its
  -- question, columns and whatever was set besides; a value left at the default isn't in it. The
  -- supplied prompts are code and aren't here.
  CREATE TABLE prompts (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    -- The name as two prompts may not share it: capitals and the number of spaces don't count.
    name_key TEXT NOT NULL UNIQUE,
    values_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    -- The supplied prompt and wording it was copied from.
    copied_from TEXT,
    copied_wording INTEGER
  );

  -- A trial of a question on a few posts (#110). It isn't an analysis, so that no list, count or
  -- comparison of analyses can take it for one. Its drawn posts, what each part did and its findings
  -- are small and only read together, so they are JSON. Only the last ones of a selection are kept.
  CREATE TABLE trials (
    id TEXT PRIMARY KEY,
    selection_id TEXT NOT NULL REFERENCES selections(id) ON DELETE CASCADE,
    run_id TEXT NOT NULL,
    draw INTEGER NOT NULL,
    selection_posts INTEGER NOT NULL,
    snapshot TEXT NOT NULL,
    parts_json TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX trials_selection_idx ON trials(selection_id, created_at);

  -- A question's written answer with who wrote it, when and at what cost, as JSON.
  ALTER TABLE analyses ADD COLUMN answer TEXT;
  -- The analysis whose findings this one took over to write its answer again. Not a reference: the
  -- analysis it was made from can be deleted, and this one stays and says so.
  ALTER TABLE analyses ADD COLUMN made_from_id TEXT;
`;

/** `runs` again, with the same columns and rows and a CHECK of today's kinds. */
function remakeRuns(d: DatabaseSync): void {
  const of = (type: string) =>
    d.prepare("SELECT sql FROM sqlite_schema WHERE tbl_name = 'runs' AND type = ? AND sql IS NOT NULL").all(type).map((r) => r.sql as string);
  const [table] = of('table');
  const indexes = of('index');
  const kinds = RUN_KINDS.map((kind) => `'${kind}'`).join(', ');
  const made = table!.replace(/^CREATE TABLE "?runs"?/, 'CREATE TABLE runs_remade').replace(/kind IN \([^)]*\)/, `kind IN (${kinds})`);
  if (!made.includes(`(${kinds})`) || !made.startsWith('CREATE TABLE runs_remade')) throw new Error('the table of the runs is not as expected');
  d.exec(made);
  const columns = d.prepare("SELECT name FROM pragma_table_info('runs')").all().map((c) => c.name as string).join(', ');
  d.exec(`INSERT INTO runs_remade (rowid, ${columns}) SELECT rowid, ${columns} FROM runs`);
  const differing = (one: string, other: string) => d.prepare(`SELECT 1 FROM (SELECT rowid, * FROM ${one} EXCEPT SELECT rowid, * FROM ${other}) LIMIT 1`).get();
  if (differing('runs', 'runs_remade') || differing('runs_remade', 'runs')) throw new Error('the converted data is not the data that was there (runs)');
  d.exec('DROP TABLE runs');
  d.exec('ALTER TABLE runs_remade RENAME TO runs');
  for (const index of indexes) d.exec(index);
}

export const conversionTo3: Conversion = {
  apply(d) {
    remakeRuns(d);
    d.exec(NEW_TABLES);
  },
};
