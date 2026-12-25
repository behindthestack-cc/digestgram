/**
 * The database: every table and index, as a new one is made.
 *
 * This text describes version 6. The number is not in it: creating a database sets `user_version` to
 * `currentVersion()` of `conversions.ts`. SQLite makes `sqlite_sequence` itself.
 *
 * The order of the columns counts, because some queries take all of them. So does the order of the
 * indexes of a table, the automatic ones included: of two that fit equally SQLite takes the one made
 * last, which can decide the order of rows. A JSON column is text that the app reads and writes whole.
 */
export const SCHEMA = `
  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE projects (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    brief_json TEXT NOT NULL,
    seeds_json TEXT NOT NULL,
    settings_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    -- The walk topic of the project as JSON (#92), NULL for none.
    walk_topic_json TEXT,
    -- The questions of the last fetch or addition of comments as a JSON list, offered in the next form.
    comment_questions TEXT
  );

  CREATE TABLE run_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
    ts INTEGER NOT NULL,
    type TEXT NOT NULL,
    level TEXT NOT NULL,
    message TEXT NOT NULL,
    data_json TEXT
  );
  CREATE INDEX run_events_run_idx ON run_events(run_id, id);

  CREATE TABLE digests (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    run_id TEXT,
    title TEXT NOT NULL,
    subtitle TEXT NOT NULL,
    summary TEXT NOT NULL,
    html TEXT NOT NULL,
    doc_json TEXT NOT NULL,
    meta_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    -- The analysis it is the result of. A digest goes with its own project, not with the one its run
    -- was in.
    analysis_id TEXT REFERENCES analyses(id) ON DELETE SET NULL
  );
  CREATE INDEX digests_project_idx ON digests(project_id, created_at DESC);

  -- What a run's walk read, or what a merge put together from other collections (collection_parts).
  CREATE TABLE collections (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    -- 'being_made', 'finished' or 'incomplete' (PART_STATUSES in parts.ts).
    status TEXT,
    snapshot TEXT,
    created_at TEXT NOT NULL,
    -- Its own name, NULL while it has only the made one.
    name TEXT,
    -- When the reading of the collection ended (#89): a value with its origin, as in a snapshot; NULL
    -- for unknown.
    read_ended TEXT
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
    -- How many comments a post has: a number, 'none' for a channel without comments, NULL for unknown.
    -- NULL beside known reactions: read by 0.5.0 or newer, and Telegram gave no number.
    comments INTEGER CHECK (comments = 'none' OR typeof(comments) = 'integer' AND comments >= 0),
    -- The reactions of a post as JSON, '[]' when there are none, NULL for unknown.
    reactions_json TEXT,
    UNIQUE (collection_id, channel_tg_id, msg_id)
  );

  -- The verdicts of the prefilter and of Jev on the posts of a collection.
  CREATE TABLE selections (
    id TEXT PRIMARY KEY,
    collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
    -- 'being_made', 'finished' or 'incomplete' (PART_STATUSES in parts.ts).
    status TEXT,
    snapshot TEXT,
    created_at TEXT NOT NULL,
    -- The name of the selection, NULL for one that was never given one.
    name TEXT,
    -- The name the app made for it, which an emptied name brings back; NULL where the app made none.
    made_name TEXT
  );
  CREATE INDEX selections_collection_idx ON selections(collection_id);

  -- The verdicts on each post. One that was never judged has no row.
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

  CREATE TABLE analyses (
    id TEXT PRIMARY KEY,
    selection_id TEXT NOT NULL REFERENCES selections(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    status TEXT NOT NULL,
    created_at TEXT NOT NULL,
    -- What shaped a digest (#89), written once with its analysis.
    snapshot TEXT,
    -- A question's written answer with who wrote it, when and at what cost, as JSON.
    answer TEXT,
    -- The analysis whose findings this one took over to write its answer again. Not a reference: the
    -- analysis it was made from can be deleted, and this one stays and says so.
    made_from_id TEXT
  );
  CREATE INDEX analyses_selection_idx ON analyses(selection_id);

  -- The verdicts of the filter model on the posts, of an analysis.
  CREATE TABLE filter_verdicts (
    analysis_id TEXT NOT NULL REFERENCES analyses(id) ON DELETE CASCADE,
    post_id INTEGER NOT NULL REFERENCES collection_posts(id) ON DELETE CASCADE,
    llm_json TEXT NOT NULL,
    PRIMARY KEY (analysis_id, post_id)
  ) WITHOUT ROWID;
  CREATE INDEX filter_verdicts_post_idx ON filter_verdicts(post_id);

  -- One digest for an analysis.
  CREATE UNIQUE INDEX digests_analysis_idx ON digests(analysis_id);

  -- The guard against releases up to 0.3.x, which know no version numbers. At each start they create
  -- whichever of their tables are missing and then an index on run_posts(run_id, prefilter). These
  -- three tables under their names make them create nothing, and prefilter makes the index fail with
  -- the message: it is a virtual column that cannot be computed, so it needs a row to be computed for.
  -- With the column in the CREATE statement the INSERT would fail, so it is added after it.
  -- The column has no declared type on purpose. With one, PRAGMA integrity_check computes it too
  -- and fails. Reading every column of run_posts fails as well: read the stored ones only.
  CREATE TABLE run_channels (unused);
  CREATE TABLE run_edges (unused);
  CREATE TABLE run_posts (run_id);
  INSERT INTO run_posts VALUES (NULL);
  ALTER TABLE run_posts ADD COLUMN prefilter GENERATED ALWAYS AS (json_extract('{}', 'This database was made or converted by Digestgram 0.4.0 or newer. Start that version. To go back after a conversion, move this database into another folder, together with its -wal and -shm files, and copy the *.backup.sqlite file to where the database was.')) VIRTUAL;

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
    -- Of an analysis that reads comments, as JSON lists: the post of every entry of a part, so that a
    -- post with several entries counts once, and how many comments the entry asks about, so that those
    -- that were read can be counted. NULL where each entry is a post.
    post_ids TEXT,
    entry_comments TEXT,
    PRIMARY KEY (analysis_id, number)
  ) WITHOUT ROWID;

  -- One row of a result table. position orders the findings of a part by post and then by their
  -- place in the answer, so that the order doesn't depend on which reader was quicker.
  CREATE TABLE findings (
    id INTEGER PRIMARY KEY,
    analysis_id TEXT NOT NULL REFERENCES analyses(id) ON DELETE CASCADE,
    part INTEGER NOT NULL,
    position INTEGER NOT NULL,
    post_id INTEGER REFERENCES collection_posts(id) ON DELETE CASCADE,
    quote TEXT NOT NULL,
    -- What the reader wrote, when quote is the passage of the post that is close to it (#117).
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
    -- Of a finding of a comment (#125): the comment's id under its post. No date and no writer is
    -- copied beside it, so that deleting the comments takes those.
    comment_msg_id INTEGER,
    -- The side its comment takes towards the post, as it stood when the question was asked.
    comment_side TEXT,
    CHECK (verified = 0 OR post_id IS NOT NULL AND quote_start IS NOT NULL AND quote_end IS NOT NULL)
  );
  CREATE INDEX findings_analysis_idx ON findings(analysis_id, part, position);
  CREATE INDEX findings_post_idx ON findings(post_id);

  -- A question saved for reuse (#111), of the app and not of a project. values_json holds its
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
  -- 'hostile', or the id of a question of the user in comment_questions. answer: the answer as JSON;
  -- NULL: asked and none came. wording: the number of the wording of the request.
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

  CREATE TABLE runs (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    status TEXT NOT NULL,
    phase TEXT NOT NULL,
    stats_json TEXT NOT NULL,
    error TEXT,
    digest_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    collection_id TEXT REFERENCES collections(id),
    selection_id TEXT REFERENCES selections(id),
    analysis_id TEXT REFERENCES analyses(id),
    -- What the run did (#85).
    kind TEXT NOT NULL DEFAULT 'walk' CHECK (kind IN ('walk', 'selection', 'digest', 'question', 'trial', 'comments', 'scope_check', 'merge', 'combine')),
    -- The selection a job makes a new one from, so that it can't be deleted while the job runs. No
    -- reference: the run stays when the selection goes.
    from_selection_id TEXT,
    -- The set that a run of the kind 'comments' made.
    comment_set_id TEXT REFERENCES comment_sets(id) ON DELETE SET NULL
  );
  CREATE INDEX runs_project_idx ON runs(project_id, created_at DESC);
  CREATE INDEX runs_collection_idx ON runs(collection_id);
  CREATE INDEX runs_selection_idx ON runs(selection_id);
  CREATE INDEX runs_analysis_idx ON runs(analysis_id);
  CREATE INDEX runs_comment_set_idx ON runs(comment_set_id);

  -- What a merged collection was made from, as a tree: the collections that were merged, and below
  -- one that was itself merged, its own parts, so that nothing of the first walks is lost.
  -- source_id has no foreign key, so that the source can be deleted; its name, state, snapshot and
  -- time are kept here. place: where it stands among its siblings. read_at is when its walk ended.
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

  -- What each side of a combined selection said of a post (#160), a copy, so that it stays when the
  -- side is deleted. path is the side's place in the tree: '0' or '1', and '0.1' for the second side
  -- of a first side that was itself combined. A post the side's collection never had has no row.
  -- other_text: the side judged another text of the post.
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

  -- A refresh of a collection (#161) and its plan. collection_id is the collection that is refreshed,
  -- without a foreign key, so that it can be deleted; plan holds what the user chose and was shown.
  CREATE TABLE refreshes (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    collection_id TEXT NOT NULL,
    plan TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX refreshes_collection_idx ON refreshes(collection_id);
  -- The chain of a refresh.
  CREATE TABLE refresh_steps (
    refresh_id TEXT NOT NULL REFERENCES refreshes(id) ON DELETE CASCADE,
    number INTEGER NOT NULL,
    step TEXT NOT NULL,
    PRIMARY KEY (refresh_id, number)
  ) WITHOUT ROWID;

  -- What a collection, selection or analysis is the refresh of, as JSON with the id and name of
  -- that moment. It goes with what it describes; of_id has no foreign key, so that the original can
  -- be deleted.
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

  -- How far a walk really read a channel (#163): 'whole' to the start of the window or the first post,
  -- 'cut' by a limit. A walk of a part of a merged collection has its own.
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

  -- The written answers to what changed (#164). since_id has no foreign key: the answer stays when
  -- the older analysis is deleted.
  CREATE TABLE change_answers (
    id INTEGER PRIMARY KEY,
    analysis_id TEXT NOT NULL REFERENCES analyses(id) ON DELETE CASCADE,
    since_id TEXT NOT NULL,
    answer TEXT NOT NULL
  );
  CREATE INDEX change_answers_analysis_idx ON change_answers(analysis_id);
`;
