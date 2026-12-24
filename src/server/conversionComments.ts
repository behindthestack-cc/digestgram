import type { DatabaseSync } from 'node:sqlite';
import type { Conversion } from './conversions.js';

/**
 * The conversion of spec #69, comments. It doesn't know its number: that is its place in the list
 * of `conversions.ts`, and another spec may reach main first.
 *
 * **Open until the release that has it is out, frozen afterwards.** Until then a later ticket of the
 * spec changes this file and makes no conversion of its own.
 *
 * It adds the comment sets with their posts, comments and the user's own questions, the commenters
 * and the key of a collection, the questions a project remembers, and lets a run be a fetch of
 * comments. For analyses that read comments (#125) it adds which comment a finding is of and which
 * posts the entries of a part are of. No old row changes.
 */

const NEW_TABLES = `
  -- The key that turns an account into a hash, one for each collection, and the number that the next
  -- commenter gets. A number is never given twice, also after commenters were removed.
  CREATE TABLE collection_keys (
    collection_id TEXT PRIMARY KEY REFERENCES collections(id) ON DELETE CASCADE,
    key BLOB NOT NULL,
    next_number INTEGER NOT NULL DEFAULT 1
  ) WITHOUT ROWID;

  -- An account that wrote comments in a collection: a keyed hash of kind and number, and nothing else.
  CREATE TABLE commenters (
    id INTEGER PRIMARY KEY,
    collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
    hash BLOB NOT NULL,
    number INTEGER NOT NULL,
    UNIQUE (collection_id, hash),
    UNIQUE (collection_id, number)
  );

  -- The comments fetched for a selection. settings: a snapshot with a version of its own.
  CREATE TABLE comment_sets (
    id TEXT PRIMARY KEY,
    selection_id TEXT NOT NULL REFERENCES selections(id) ON DELETE CASCADE,
    status TEXT NOT NULL CHECK (status IN ('being_made', 'finished', 'incomplete')),
    settings TEXT NOT NULL,
    created_at TEXT NOT NULL,
    -- The requests that were sent beyond the ones the planner named.
    extra_requests INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX comment_sets_selection_idx ON comment_sets(selection_id);

  -- A post a set was made for. state: how far it got; a post still 'reading' when its set is no
  -- longer being made was cut off where it stands. cut: less than the limit per post was asked,
  -- because the limit for the whole fetch ran out. number: what the walk stored. total: what Telegram
  -- said last. position: the order the posts are served in. pool: for "most reactions or replies", from
  -- how many of the oldest comments it was chosen. whole: every comment of the thread was read.
  CREATE TABLE comment_posts (
    set_id TEXT NOT NULL REFERENCES comment_sets(id) ON DELETE CASCADE,
    post_id INTEGER NOT NULL REFERENCES collection_posts(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    state TEXT NOT NULL CHECK (state IN
      ('not_reached', 'reading', 'read', 'left_out', 'none', 'closed', 'private', 'channel_gone', 'no_number', 'error')),
    cut INTEGER NOT NULL DEFAULT 0 CHECK (cut IN (0, 1)),
    number INTEGER,
    total INTEGER,
    pool INTEGER,
    whole INTEGER NOT NULL DEFAULT 0 CHECK (whole IN (0, 1)),
    PRIMARY KEY (set_id, post_id)
  ) WITHOUT ROWID;
  CREATE INDEX comment_posts_post_idx ON comment_posts(post_id);

  CREATE TABLE comments (
    set_id TEXT NOT NULL,
    post_id INTEGER NOT NULL,
    msg_id INTEGER NOT NULL,
    date INTEGER NOT NULL,
    text TEXT NOT NULL,
    reactions INTEGER NOT NULL,
    -- The comment it answers; NULL for the post itself.
    reply_to INTEGER,
    -- 1 is the oldest comment of the thread.
    place INTEGER NOT NULL,
    sender TEXT NOT NULL CHECK (sender IN ('commenter', 'channel', 'admin', 'bot')),
    commenter_id INTEGER REFERENCES commenters(id),
    -- The answers to it among the comments that were read, which can be more than are stored.
    replies INTEGER NOT NULL,
    -- 1: not chosen, and kept only because a chosen comment answers it. It is in no number and no list.
    context INTEGER NOT NULL CHECK (context IN (0, 1)),
    CHECK ((sender = 'commenter') = (commenter_id IS NOT NULL)),
    PRIMARY KEY (set_id, post_id, msg_id),
    FOREIGN KEY (set_id, post_id) REFERENCES comment_posts(set_id, post_id) ON DELETE CASCADE
  ) WITHOUT ROWID;
  CREATE INDEX comments_commenter_idx ON comments(commenter_id);

  -- The user's own questions of a set, in the order the user gave them. options: the values of a
  -- choice as a JSON list, without 'none of these'; [] for a yes/no one.
  CREATE TABLE comment_questions (
    set_id TEXT NOT NULL REFERENCES comment_sets(id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    position INTEGER NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('yesno', 'choice')),
    words TEXT NOT NULL,
    options TEXT NOT NULL,
    PRIMARY KEY (set_id, id)
  ) WITHOUT ROWID;

  -- What Jev said of a comment, one row for each question it was asked. question: 'stance' or
  -- 'hostile', or the id of a question of the user in comment_questions. answer: the answer as JSON; NULL: asked
  -- and none came. wording: the number of the wording of the request.
  CREATE TABLE comment_answers (
    set_id TEXT NOT NULL,
    post_id INTEGER NOT NULL,
    msg_id INTEGER NOT NULL,
    question TEXT NOT NULL,
    answer TEXT,
    model TEXT NOT NULL,
    wording INTEGER NOT NULL,
    PRIMARY KEY (set_id, post_id, msg_id, question),
    FOREIGN KEY (set_id, post_id, msg_id) REFERENCES comments(set_id, post_id, msg_id) ON DELETE CASCADE
  ) WITHOUT ROWID;
`;

/**
 * \`runs\` again, with the same rows and a CHECK that also lets a run be a fetch of comments. SQLite
 * can't change a CHECK. The kinds that are there stay, whatever an earlier conversion added.
 */
function remakeRuns(d: DatabaseSync): void {
  const of = (type: string) =>
    d.prepare("SELECT sql FROM sqlite_schema WHERE tbl_name = 'runs' AND type = ? AND sql IS NOT NULL").all(type).map((r) => r.sql as string);
  const [table] = of('table');
  const indexes = of('index');
  const made = table!.replace(/^CREATE TABLE "?runs"?/, 'CREATE TABLE runs_remade').replace(/kind IN \(([^)]*)\)/, "kind IN ($1, 'comments')");
  if (!made.includes("'comments')") || !made.startsWith('CREATE TABLE runs_remade')) throw new Error('the table of the runs is not as expected');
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

/**
 * Of a finding of a comment: the comment's side towards its post as it was when the question was asked
 * (shared/commentSide.ts). Also run on every open: a database that this open conversion had converted
 * before it had the column gets it then, and its findings say that no side was recorded.
 */
function addSideColumn(d: DatabaseSync): void {
  if (!d.prepare("SELECT 1 FROM pragma_table_info('findings') WHERE name = 'comment_side'").get()) {
    d.exec('ALTER TABLE findings ADD COLUMN comment_side TEXT');
  }
}

export const conversionComments: Conversion & { catchUp(d: DatabaseSync): void } = {
  catchUp: addSideColumn,
  apply(d) {
    remakeRuns(d);
    d.exec(NEW_TABLES);
    // The set a run of the kind 'comments' made.
    d.exec('ALTER TABLE runs ADD COLUMN comment_set_id TEXT REFERENCES comment_sets(id) ON DELETE SET NULL');
    d.exec('CREATE INDEX runs_comment_set_idx ON runs(comment_set_id)');
    // The questions of the last fetch or addition as a JSON list, offered in the next form.
    d.exec('ALTER TABLE projects ADD COLUMN comment_questions TEXT');
    // Of a finding of a comment (#125): the comment's id under its post. No date and no writer is
    // copied beside it, so that deleting the comments takes those.
    d.exec('ALTER TABLE findings ADD COLUMN comment_msg_id INTEGER');
    addSideColumn(d);
    // Of an analysis that reads comments, as JSON lists: the post of every entry of a part, so that a
    // post with several entries counts once, and how many comments the entry asks about, so that those
    // that were read can be counted. NULL where each entry is a post.
    d.exec('ALTER TABLE analysis_parts ADD COLUMN post_ids TEXT');
    d.exec('ALTER TABLE analysis_parts ADD COLUMN entry_comments TEXT');
  },
};
