-- Invented data only. Frozen. Made with the code of v0.4.0 (scripts/make-frozen-db-0.4.0.ts in tag v0.9.0) and converted to version 6 by 0.9.0 (#186).
PRAGMA foreign_keys = OFF;
BEGIN;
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
      updated_at TEXT NOT NULL
    , walk_topic_json TEXT, comment_questions TEXT);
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
      created_at TEXT NOT NULL
    , analysis_id TEXT REFERENCES analyses(id) ON DELETE SET NULL);
CREATE INDEX digests_project_idx ON digests(project_id, created_at DESC);
CREATE TABLE collections (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        status TEXT,
        snapshot TEXT,
        created_at TEXT NOT NULL
      , name TEXT, read_ended TEXT);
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
        links_json TEXT NOT NULL DEFAULT '[]', comments INTEGER CHECK (comments = 'none' OR typeof(comments) = 'integer' AND comments >= 0), reactions_json TEXT,
        UNIQUE (collection_id, channel_tg_id, msg_id)
      );
CREATE TABLE selections (
        id TEXT PRIMARY KEY,
        collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
        status TEXT,
        snapshot TEXT,
        created_at TEXT NOT NULL
      , name TEXT, made_name TEXT);
CREATE INDEX selections_collection_idx ON selections(collection_id);
CREATE TABLE selection_posts (
        selection_id TEXT NOT NULL REFERENCES selections(id) ON DELETE CASCADE,
        post_id INTEGER NOT NULL REFERENCES collection_posts(id) ON DELETE CASCADE,
        prefilter TEXT NOT NULL,
        prefilter_reason TEXT,
        jev_json TEXT,
        PRIMARY KEY (selection_id, post_id)
      ) WITHOUT ROWID;
CREATE INDEX selection_posts_post_idx ON selection_posts(post_id);
CREATE TABLE analyses (
        id TEXT PRIMARY KEY,
        selection_id TEXT NOT NULL REFERENCES selections(id) ON DELETE CASCADE,
        kind TEXT NOT NULL,
        status TEXT NOT NULL,
        created_at TEXT NOT NULL
      , snapshot TEXT, answer TEXT, made_from_id TEXT);
CREATE INDEX analyses_selection_idx ON analyses(selection_id);
CREATE TABLE filter_verdicts (
        analysis_id TEXT NOT NULL REFERENCES analyses(id) ON DELETE CASCADE,
        post_id INTEGER NOT NULL REFERENCES collection_posts(id) ON DELETE CASCADE,
        llm_json TEXT NOT NULL,
        PRIMARY KEY (analysis_id, post_id)
      ) WITHOUT ROWID;
CREATE INDEX filter_verdicts_post_idx ON filter_verdicts(post_id);
CREATE UNIQUE INDEX digests_analysis_idx ON digests(analysis_id);
CREATE TABLE run_channels (unused);
CREATE TABLE run_edges (unused);
CREATE TABLE run_posts (run_id);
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
    cause TEXT CHECK (cause IN ('refused')), post_ids TEXT, entry_comments TEXT,
    PRIMARY KEY (analysis_id, number)
  ) WITHOUT ROWID;
CREATE TABLE findings (
    id INTEGER PRIMARY KEY,
    analysis_id TEXT NOT NULL REFERENCES analyses(id) ON DELETE CASCADE,
    part INTEGER NOT NULL,
    position INTEGER NOT NULL,
    post_id INTEGER REFERENCES collection_posts(id) ON DELETE CASCADE,
    quote TEXT NOT NULL,
    -- What the reader wrote, when `quote` is the passage of the post that is close to it (#117).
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
    excluded_reason TEXT, comment_msg_id INTEGER, comment_side TEXT,
    CHECK (verified = 0 OR post_id IS NOT NULL AND quote_start IS NOT NULL AND quote_end IS NOT NULL)
  );
CREATE INDEX findings_analysis_idx ON findings(analysis_id, part, position);
CREATE INDEX findings_post_idx ON findings(post_id);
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
CREATE TABLE collection_keys (
    collection_id TEXT PRIMARY KEY REFERENCES collections(id) ON DELETE CASCADE,
    key BLOB NOT NULL,
    next_number INTEGER NOT NULL DEFAULT 1
  ) WITHOUT ROWID;
CREATE TABLE commenters (
    id INTEGER PRIMARY KEY,
    collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
    hash BLOB NOT NULL,
    number INTEGER NOT NULL,
    UNIQUE (collection_id, hash),
    UNIQUE (collection_id, number)
  );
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
CREATE TABLE comment_questions (
    set_id TEXT NOT NULL REFERENCES comment_sets(id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    position INTEGER NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('yesno', 'choice')),
    words TEXT NOT NULL,
    options TEXT NOT NULL,
    PRIMARY KEY (set_id, id)
  ) WITHOUT ROWID;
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
CREATE UNIQUE INDEX scope_checks_running_idx ON scope_checks(selection_id, pair_key) WHERE status = 'running' AND superseded = 0;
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
CREATE TABLE checks_of_runs (
    run_id TEXT PRIMARY KEY REFERENCES runs(id) ON DELETE CASCADE,
    check_id TEXT,
    why TEXT,
    note_json TEXT
  ) WITHOUT ROWID;
CREATE INDEX checks_of_runs_check_idx ON checks_of_runs(check_id);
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
CREATE TABLE "runs" (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      status TEXT NOT NULL,
      phase TEXT NOT NULL,
      stats_json TEXT NOT NULL,
      error TEXT,
      digest_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    , collection_id TEXT REFERENCES collections(id), selection_id TEXT REFERENCES selections(id), analysis_id TEXT REFERENCES analyses(id), kind TEXT NOT NULL DEFAULT 'walk' CHECK (kind IN ('walk', 'selection', 'digest', 'question', 'trial', 'comments', 'scope_check', 'merge', 'combine')), from_selection_id TEXT, comment_set_id TEXT REFERENCES comment_sets(id) ON DELETE SET NULL);
CREATE INDEX runs_project_idx ON runs(project_id, created_at DESC);
CREATE INDEX runs_collection_idx ON runs(collection_id);
CREATE INDEX runs_selection_idx ON runs(selection_id);
CREATE INDEX runs_analysis_idx ON runs(analysis_id);
CREATE INDEX runs_comment_set_idx ON runs(comment_set_id);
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
CREATE TABLE merged_posts (
    post_id INTEGER PRIMARY KEY REFERENCES collection_posts(id) ON DELETE CASCADE,
    version_part_id INTEGER NOT NULL REFERENCES collection_parts(id) ON DELETE CASCADE,
    edited INTEGER NOT NULL CHECK (edited IN (0, 1))
  );
CREATE INDEX merged_posts_part_idx ON merged_posts(version_part_id);
CREATE TABLE post_origins (
    post_id INTEGER NOT NULL REFERENCES collection_posts(id) ON DELETE CASCADE,
    part_id INTEGER NOT NULL REFERENCES collection_parts(id) ON DELETE CASCADE,
    PRIMARY KEY (post_id, part_id)
  ) WITHOUT ROWID;
CREATE INDEX post_origins_part_idx ON post_origins(part_id);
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
CREATE TABLE refresh_lines (
      collection_id TEXT UNIQUE REFERENCES collections(id) ON DELETE CASCADE,
      selection_id TEXT UNIQUE REFERENCES selections(id) ON DELETE CASCADE,
      analysis_id TEXT UNIQUE REFERENCES analyses(id) ON DELETE CASCADE,
      of_id TEXT NOT NULL,
      of_json TEXT NOT NULL,
      CHECK ((collection_id IS NOT NULL) + (selection_id IS NOT NULL) + (analysis_id IS NOT NULL) = 1)
    );
CREATE INDEX refresh_lines_of_idx ON refresh_lines(of_id);
CREATE TABLE taken_over_posts (
      analysis_id TEXT NOT NULL REFERENCES analyses(id) ON DELETE CASCADE,
      post_id INTEGER NOT NULL REFERENCES collection_posts(id) ON DELETE CASCADE,
      from_analysis_id TEXT NOT NULL,
      from_name TEXT NOT NULL,
      read_at TEXT NOT NULL,
      PRIMARY KEY (analysis_id, post_id)
    ) WITHOUT ROWID;
CREATE INDEX taken_over_posts_post_idx ON taken_over_posts(post_id);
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
CREATE TABLE change_answers (
      id INTEGER PRIMARY KEY,
      analysis_id TEXT NOT NULL REFERENCES analyses(id) ON DELETE CASCADE,
      since_id TEXT NOT NULL,
      answer TEXT NOT NULL
    );
CREATE INDEX change_answers_analysis_idx ON change_answers(analysis_id);
INSERT INTO settings (rowid,key,value) VALUES (1,'config:llm.reasoningEffort','medium');
INSERT INTO projects (rowid,id,name,brief_json,seeds_json,settings_json,created_at,updated_at,walk_topic_json,comment_questions) VALUES (1,'prj_mtjt2ww00ty3f64o','Rock pools','{"description":"Rock pools: invented","answers":[],"keywords":["tide"],"topicStatement":"Life in rock pools at low tide","coverage":["Tides","Shore animals"],"sections":["What happened","Signals","Notable"],"filterRules":["Drop posts that sell something"],"sourceNote":"Hobby observers."}','[{"tgId":"-1008000001","username":"pool_watch","title":"pool watch","participants":411}]','{"depth":2,"lookbackHours":168,"postsPerChannel":100,"maxChannelsTotal":40,"maxSimilarPerChannel":10,"language":"en"}','2026-09-02T08:00:00.000Z','2026-09-02T08:00:00.000Z',NULL,NULL);
INSERT INTO projects (rowid,id,name,brief_json,seeds_json,settings_json,created_at,updated_at,walk_topic_json,comment_questions) VALUES (2,'prj_mtjv82o0evpld92j','Night trains','{"description":"Night trains: invented","answers":[],"keywords":[],"topicStatement":"Mussels on harbour walls","coverage":["Mussels"],"filterRules":[]}','[{"tgId":"-1008000001","username":"pool_watch","title":"pool watch","participants":411}]','{"depth":1,"lookbackHours":24,"postsPerChannel":100,"maxChannelsTotal":40,"maxSimilarPerChannel":10,"language":"de"}','2026-09-02T09:00:00.000Z','2026-09-10T09:00:00.000Z',NULL,NULL);
INSERT INTO projects (rowid,id,name,brief_json,seeds_json,settings_json,created_at,updated_at,walk_topic_json,comment_questions) VALUES (3,'prj_mtsdq0w0r069vjv7','No such seeds','{"description":"No such seeds: invented","answers":[],"keywords":["tide"],"topicStatement":"Nothing","coverage":["Tides","Shore animals"],"sections":["What happened","Signals","Notable"],"filterRules":["Drop posts that sell something"],"sourceNote":"Hobby observers."}','[{"tgId":"-1008000099","username":"nobody_here","title":"nobody here","participants":411}]','{"depth":2,"lookbackHours":168,"postsPerChannel":100,"maxChannelsTotal":40,"maxSimilarPerChannel":10,"language":"en"}','2026-09-08T08:00:00.000Z','2026-09-08T08:00:00.000Z',NULL,NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1,1,'run_mtlanxc05ye8g3ry',1788426000000,'phase','info','Resolving seed channels','{"phase":"resolve_seeds"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2,2,'run_mtlanxc05ye8g3ry',1788426001000,'channel','info','pool watch — queued','{"tgId":"-1008000001","title":"pool watch","username":"pool_watch","depth":0,"status":"queued","score":null,"reason":null,"stats":{"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (3,3,'run_mtlanxc05ye8g3ry',1788426001000,'phase','info','Walking the bubble','{"phase":"crawl"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (4,4,'run_mtlanxc05ye8g3ry',1788426001000,'log','info','Depth 0: 1 channel(s) to read.',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (5,5,'run_mtlanxc05ye8g3ry',1788426002000,'channel','info','pool watch — fetched','{"tgId":"-1008000001","title":"pool watch","username":"pool_watch","depth":0,"status":"fetched","score":null,"reason":null,"stats":{"postsFetched":13,"postsAfterPrefilter":8,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (6,6,'run_mtlanxc05ye8g3ry',1788426002000,'posts','info','pool watch: 13 posts, 8 after prefilter','{"tgId":"-1008000001","title":"pool watch","fetched":13,"kept":8}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (7,7,'run_mtlanxc05ye8g3ry',1788426002000,'phase','info','Classifying posts with Jev','{"phase":"jev"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (8,8,'run_mtlanxc05ye8g3ry',1788426004000,'jev','info','Jev batch 1/1: 8 posts classified','{"batch":1,"total":1,"posts":8}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (9,9,'run_mtlanxc05ye8g3ry',1788426004000,'jev','success','Jev kept 5 of 8 posts so far','{"kept":5,"considered":8,"costUsd":0.0002}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (10,10,'run_mtlanxc05ye8g3ry',1788426005000,'channel','info','tide notes — queued','{"tgId":"-1008000002","title":"tide notes","username":"tide_notes","depth":1,"status":"queued","score":null,"reason":null,"stats":{"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":522}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (11,11,'run_mtlanxc05ye8g3ry',1788426005000,'channel','info','quiet cove — queued','{"tgId":"-1008000004","title":"quiet cove","username":"quiet_cove","depth":1,"status":"queued","score":null,"reason":null,"stats":{"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":744}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (12,12,'run_mtlanxc05ye8g3ry',1788426005000,'channel','info','pool watch — expanded','{"tgId":"-1008000001","title":"pool watch","username":"pool_watch","depth":0,"status":"expanded","score":0.728,"reason":null,"stats":{"postsFetched":13,"postsAfterPrefilter":8,"postsAfterJev":5,"meanRelevance":0.6625,"meanSignal":0.6541666666666667,"keptRatio":0.38461538461538464},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (13,13,'run_mtlanxc05ye8g3ry',1788426005000,'expand','info','pool watch → 2 new similar channel(s)','{"tgId":"-1008000001","title":"pool watch","added":2,"suggested":2,"score":0.728}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (14,14,'run_mtlanxc05ye8g3ry',1788426005000,'phase','info','Walking the bubble','{"phase":"crawl"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (15,15,'run_mtlanxc05ye8g3ry',1788426005000,'log','info','Depth 1: 2 channel(s) to read.',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (16,16,'run_mtlanxc05ye8g3ry',1788426006000,'channel','info','tide notes — fetched','{"tgId":"-1008000002","title":"tide notes","username":"tide_notes","depth":1,"status":"fetched","score":null,"reason":null,"stats":{"postsFetched":13,"postsAfterPrefilter":11,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":522}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (17,17,'run_mtlanxc05ye8g3ry',1788426006000,'posts','info','tide notes: 13 posts, 11 after prefilter','{"tgId":"-1008000002","title":"tide notes","fetched":13,"kept":11}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (18,18,'run_mtlanxc05ye8g3ry',1788426007000,'channel','info','quiet cove — fetched','{"tgId":"-1008000004","title":"quiet cove","username":"quiet_cove","depth":1,"status":"fetched","score":null,"reason":null,"stats":{"postsFetched":3,"postsAfterPrefilter":1,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":744}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (19,19,'run_mtlanxc05ye8g3ry',1788426007000,'posts','info','quiet cove: 3 posts, 1 after prefilter','{"tgId":"-1008000004","title":"quiet cove","fetched":3,"kept":1}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (20,20,'run_mtlanxc05ye8g3ry',1788426007000,'phase','info','Classifying posts with Jev','{"phase":"jev"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (21,21,'run_mtlanxc05ye8g3ry',1788426011000,'jev','info','Jev batch 1/2: 8 posts classified','{"batch":1,"total":2,"posts":8}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (22,22,'run_mtlanxc05ye8g3ry',1788426011000,'jev','info','Jev batch 2/2: 4 posts classified','{"batch":2,"total":2,"posts":4}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (23,23,'run_mtlanxc05ye8g3ry',1788426011000,'jev','success','Jev kept 13 of 12 posts so far','{"kept":13,"considered":12,"costUsd":0.0006000000000000001}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (24,24,'run_mtlanxc05ye8g3ry',1788426012000,'channel','info','shore diary — queued','{"tgId":"7301","title":"shore diary","username":"shore_diary","depth":2,"status":"queued","score":null,"reason":null,"stats":{"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (25,25,'run_mtlanxc05ye8g3ry',1788426012000,'channel','info','tide notes — expanded','{"tgId":"-1008000002","title":"tide notes","username":"tide_notes","depth":1,"status":"expanded","score":0.705,"reason":null,"stats":{"postsFetched":13,"postsAfterPrefilter":11,"postsAfterJev":8,"meanRelevance":0.6727272727272727,"meanSignal":0.5636363636363637,"keptRatio":0.6153846153846154},"participants":522}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (26,26,'run_mtlanxc05ye8g3ry',1788426012000,'expand','info','tide notes → 1 new similar channel(s)','{"tgId":"-1008000002","title":"tide notes","added":1,"suggested":1,"score":0.705}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (27,27,'run_mtlanxc05ye8g3ry',1788426012000,'channel','info','quiet cove — gated_out','{"tgId":"-1008000004","title":"quiet cove","username":"quiet_cove","depth":1,"status":"gated_out","score":0.19,"reason":"only 0 surviving post(s), needs 2","stats":{"postsFetched":3,"postsAfterPrefilter":1,"postsAfterJev":0,"meanRelevance":0.22,"meanSignal":0.26666666666666666,"keptRatio":0},"participants":744}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (28,28,'run_mtlanxc05ye8g3ry',1788426012000,'phase','info','Walking the bubble','{"phase":"crawl"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (29,29,'run_mtlanxc05ye8g3ry',1788426012000,'log','info','Depth 2: 1 channel(s) to read.',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (30,30,'run_mtlanxc05ye8g3ry',1788426013000,'channel','info','shore diary — fetched','{"tgId":"7301","title":"shore diary","username":"shore_diary","depth":2,"status":"fetched","score":null,"reason":null,"stats":{"postsFetched":8,"postsAfterPrefilter":6,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (31,31,'run_mtlanxc05ye8g3ry',1788426013000,'posts','info','shore diary: 8 posts, 6 after prefilter','{"tgId":"7301","title":"shore diary","fetched":8,"kept":6}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (32,32,'run_mtlanxc05ye8g3ry',1788426013000,'phase','info','Classifying posts with Jev','{"phase":"jev"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (33,33,'run_mtlanxc05ye8g3ry',1788426015000,'jev','info','Jev batch 1/1: 6 posts classified','{"batch":1,"total":1,"posts":6}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (34,34,'run_mtlanxc05ye8g3ry',1788426015000,'jev','success','Jev kept 15 of 6 posts so far','{"kept":15,"considered":6,"costUsd":0.0008}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (35,35,'run_mtlanxc05ye8g3ry',1788426015000,'channel','info','shore diary — fetched','{"tgId":"7301","title":"shore diary","username":"shore_diary","depth":2,"status":"fetched","score":0.481,"reason":null,"stats":{"postsFetched":8,"postsAfterPrefilter":6,"postsAfterJev":2,"meanRelevance":0.56,"meanSignal":0.3361111111111111,"keptRatio":0.25},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (36,36,'run_mtlanxc05ye8g3ry',1788426015000,'phase','info','Filtering with a language model','{"phase":"llm_filter"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (37,37,'run_mtlanxc05ye8g3ry',1788426017000,'llm','info','Filter batch 1/1: 12 kept','{"batch":1,"total":1,"kept":12}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (38,38,'run_mtlanxc05ye8g3ry',1788426017000,'phase','info','Writing the digest','{"phase":"write"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (39,39,'run_mtlanxc05ye8g3ry',1788426019000,'llm','success','Digest written by invented/writer','{"model":"invented/writer","posts":12,"costUsd":0.0002}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (40,40,'run_mtlanxc05ye8g3ry',1788426019000,'phase','info','Proofreading the digest','{"phase":"proofread"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (41,41,'run_mtlanxc05ye8g3ry',1788426021000,'llm','success','Digest proofread by invented/filter','{"model":"invented/filter","costUsd":0.0002}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (42,42,'run_mtlanxc05ye8g3ry',1788426021000,'phase','info','Rendering the document','{"phase":"render"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (43,43,'run_mtlanxc05ye8g3ry',1788426021000,'cost','info','Total cost $0.00140','{"cost":{"jevCalls":4,"jevInputTokens":2800,"jevCostUsd":0.0008,"chatCalls":3,"chatInputTokens":2100,"chatOutputTokens":270,"chatCostUsd":0.0006000000000000001,"totalUsd":0.0014000000000000002}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (44,44,'run_mtlanxc05ye8g3ry',1788426021000,'done','success','Digest ready (12 posts from 4 channels)','{"digestId":"dig_mtlaodjc2rcpst0p","stats":{"funnel":{"channelsDiscovered":4,"channelsFetched":4,"channelsExpanded":2,"channelsGatedOut":1,"postsFetched":37,"postsAfterPrefilter":26,"postsAfterJev":15,"postsAfterLlm":12,"postsInDigest":12},"cost":{"jevCalls":4,"jevInputTokens":2800,"jevCostUsd":0.0008,"chatCalls":3,"chatInputTokens":2100,"chatOutputTokens":270,"chatCostUsd":0.0006000000000000001,"totalUsd":0.0014000000000000002},"depthReached":2,"startedAt":"2026-09-03T09:00:00.000Z","finishedAt":"2026-09-03T09:00:21.000Z","durationMs":21000,"llmFilterUsed":true,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"lookbackHours":168,"appVersion":"0.4.0"}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (45,45,'run_mtmq3s00iwad33x4',1788512400000,'phase','info','Resolving seed channels','{"phase":"resolve_seeds"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (46,46,'run_mtmq3s00iwad33x4',1788512401000,'channel','info','pool watch — queued','{"tgId":"-1008000001","title":"pool watch","username":"pool_watch","depth":0,"status":"queued","score":null,"reason":null,"stats":{"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (47,47,'run_mtmq3s00iwad33x4',1788512401000,'phase','info','Walking the bubble','{"phase":"crawl"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (48,48,'run_mtmq3s00iwad33x4',1788512401000,'log','info','Depth 0: 1 channel(s) to read.',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (49,49,'run_mtmq3s00iwad33x4',1788512402000,'channel','info','pool watch — fetched','{"tgId":"-1008000001","title":"pool watch","username":"pool_watch","depth":0,"status":"fetched","score":null,"reason":null,"stats":{"postsFetched":13,"postsAfterPrefilter":8,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (50,50,'run_mtmq3s00iwad33x4',1788512402000,'posts','info','pool watch: 13 posts, 8 after prefilter','{"tgId":"-1008000001","title":"pool watch","fetched":13,"kept":8}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (51,51,'run_mtmq3s00iwad33x4',1788512402000,'phase','info','Classifying posts with Jev','{"phase":"jev"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (52,52,'run_mtmq3s00iwad33x4',1788512404000,'jev','info','Jev batch 1/1: 8 posts classified','{"batch":1,"total":1,"posts":8}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (53,53,'run_mtmq3s00iwad33x4',1788512404000,'jev','success','Jev kept 5 of 8 posts so far','{"kept":5,"considered":8,"costUsd":0.0002}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (54,54,'run_mtmq3s00iwad33x4',1788512405000,'channel','info','tide notes — queued','{"tgId":"-1008000002","title":"tide notes","username":"tide_notes","depth":1,"status":"queued","score":null,"reason":null,"stats":{"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":522}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (55,55,'run_mtmq3s00iwad33x4',1788512405000,'channel','info','quiet cove — queued','{"tgId":"-1008000004","title":"quiet cove","username":"quiet_cove","depth":1,"status":"queued","score":null,"reason":null,"stats":{"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":744}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (56,56,'run_mtmq3s00iwad33x4',1788512405000,'channel','info','pool watch — expanded','{"tgId":"-1008000001","title":"pool watch","username":"pool_watch","depth":0,"status":"expanded","score":0.728,"reason":null,"stats":{"postsFetched":13,"postsAfterPrefilter":8,"postsAfterJev":5,"meanRelevance":0.6625,"meanSignal":0.6541666666666667,"keptRatio":0.38461538461538464},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (57,57,'run_mtmq3s00iwad33x4',1788512405000,'expand','info','pool watch → 2 new similar channel(s)','{"tgId":"-1008000001","title":"pool watch","added":2,"suggested":2,"score":0.728}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (58,58,'run_mtmq3s00iwad33x4',1788512405000,'phase','info','Walking the bubble','{"phase":"crawl"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (59,59,'run_mtmq3s00iwad33x4',1788512405000,'log','info','Depth 1: 2 channel(s) to read.',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (60,60,'run_mtmq3s00iwad33x4',1788512406000,'channel','info','tide notes — fetched','{"tgId":"-1008000002","title":"tide notes","username":"tide_notes","depth":1,"status":"fetched","score":null,"reason":null,"stats":{"postsFetched":13,"postsAfterPrefilter":11,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":522}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (61,61,'run_mtmq3s00iwad33x4',1788512406000,'posts','info','tide notes: 13 posts, 11 after prefilter','{"tgId":"-1008000002","title":"tide notes","fetched":13,"kept":11}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (62,62,'run_mtmq3s00iwad33x4',1788512407000,'channel','info','quiet cove — fetched','{"tgId":"-1008000004","title":"quiet cove","username":"quiet_cove","depth":1,"status":"fetched","score":null,"reason":null,"stats":{"postsFetched":3,"postsAfterPrefilter":1,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":744}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (63,63,'run_mtmq3s00iwad33x4',1788512407000,'posts','info','quiet cove: 3 posts, 1 after prefilter','{"tgId":"-1008000004","title":"quiet cove","fetched":3,"kept":1}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (64,64,'run_mtmq3s00iwad33x4',1788512407000,'phase','info','Classifying posts with Jev','{"phase":"jev"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (65,65,'run_mtmq3s00iwad33x4',1788512411000,'jev','warn','Jev batch 1/2 failed: the invented model is down','{"batch":1,"total":2}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (66,66,'run_mtmq3s00iwad33x4',1788512411000,'jev','info','Jev batch 2/2: 4 posts classified','{"batch":2,"total":2,"posts":4}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (67,67,'run_mtmq3s00iwad33x4',1788512411000,'jev','success','Jev kept 6 of 12 posts so far','{"kept":6,"considered":12,"costUsd":0.0004}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (68,68,'run_mtmq3s00iwad33x4',1788512411000,'channel','info','tide notes — gated_out','{"tgId":"-1008000002","title":"tide notes","username":"tide_notes","depth":1,"status":"gated_out","score":0.111,"reason":"only 1 surviving post(s), needs 2","stats":{"postsFetched":13,"postsAfterPrefilter":11,"postsAfterJev":1,"meanRelevance":0.08363636363636363,"meanSignal":0.06363636363636363,"keptRatio":0.07692307692307693},"participants":522}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (69,69,'run_mtmq3s00iwad33x4',1788512411000,'channel','info','quiet cove — gated_out','{"tgId":"-1008000004","title":"quiet cove","username":"quiet_cove","depth":1,"status":"gated_out","score":0.19,"reason":"only 0 surviving post(s), needs 2","stats":{"postsFetched":3,"postsAfterPrefilter":1,"postsAfterJev":0,"meanRelevance":0.22,"meanSignal":0.26666666666666666,"keptRatio":0},"participants":744}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (70,70,'run_mtmq3s00iwad33x4',1788512411000,'phase','info','Filtering with a language model','{"phase":"llm_filter"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (71,71,'run_mtmq3s00iwad33x4',1788512413000,'llm','info','Filter batch 1/1: 5 kept','{"batch":1,"total":1,"kept":5}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (72,72,'run_mtmq3s00iwad33x4',1788512413000,'phase','info','Writing the digest','{"phase":"write"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (73,73,'run_mtmq3s00iwad33x4',1788512415000,'llm','success','Digest written by invented/writer','{"model":"invented/writer","posts":5,"costUsd":0.0002}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (74,74,'run_mtmq3s00iwad33x4',1788512415000,'phase','info','Proofreading the digest','{"phase":"proofread"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (75,75,'run_mtmq3s00iwad33x4',1788512417000,'llm','success','Digest proofread by invented/filter','{"model":"invented/filter","costUsd":0.0002}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (76,76,'run_mtmq3s00iwad33x4',1788512417000,'phase','info','Rendering the document','{"phase":"render"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (77,77,'run_mtmq3s00iwad33x4',1788512417000,'cost','info','Total cost $0.00100','{"cost":{"jevCalls":2,"jevInputTokens":1400,"jevCostUsd":0.0004,"chatCalls":3,"chatInputTokens":2100,"chatOutputTokens":270,"chatCostUsd":0.0006000000000000001,"totalUsd":0.001}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (78,78,'run_mtmq3s00iwad33x4',1788512417000,'done','success','Digest ready (5 posts from 3 channels)','{"digestId":"dig_mtmq45483ejb8azf","stats":{"funnel":{"channelsDiscovered":3,"channelsFetched":3,"channelsExpanded":1,"channelsGatedOut":2,"postsFetched":29,"postsAfterPrefilter":20,"postsAfterJev":6,"postsAfterLlm":5,"postsInDigest":5},"cost":{"jevCalls":2,"jevInputTokens":1400,"jevCostUsd":0.0004,"chatCalls":3,"chatInputTokens":2100,"chatOutputTokens":270,"chatCostUsd":0.0006000000000000001,"totalUsd":0.001},"depthReached":1,"startedAt":"2026-09-04T09:00:00.000Z","finishedAt":"2026-09-04T09:00:17.000Z","durationMs":17000,"llmFilterUsed":true,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"lookbackHours":168,"appVersion":"0.4.0"}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (79,79,'run_mto5jmo00cnpfr95',1788598800000,'phase','info','Resolving seed channels','{"phase":"resolve_seeds"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (80,80,'run_mto5jmo00cnpfr95',1788598801000,'channel','info','pool watch — queued','{"tgId":"-1008000001","title":"pool watch","username":"pool_watch","depth":0,"status":"queued","score":null,"reason":null,"stats":{"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (81,81,'run_mto5jmo00cnpfr95',1788598801000,'phase','info','Walking the bubble','{"phase":"crawl"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (82,82,'run_mto5jmo00cnpfr95',1788598801000,'log','info','Depth 0: 1 channel(s) to read.',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (83,83,'run_mto5jmo00cnpfr95',1788598802000,'channel','info','pool watch — fetched','{"tgId":"-1008000001","title":"pool watch","username":"pool_watch","depth":0,"status":"fetched","score":null,"reason":null,"stats":{"postsFetched":13,"postsAfterPrefilter":8,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (84,84,'run_mto5jmo00cnpfr95',1788598802000,'posts','info','pool watch: 13 posts, 8 after prefilter','{"tgId":"-1008000001","title":"pool watch","fetched":13,"kept":8}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (85,85,'run_mto5jmo00cnpfr95',1788598802000,'phase','info','Classifying posts with Jev','{"phase":"jev"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (86,86,'run_mto5jmo00cnpfr95',1788598804000,'jev','info','Jev batch 1/1: 8 posts classified','{"batch":1,"total":1,"posts":8}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (87,87,'run_mto5jmo00cnpfr95',1788598804000,'jev','success','Jev kept 5 of 8 posts so far','{"kept":5,"considered":8,"costUsd":0.0002}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (88,88,'run_mto5jmo00cnpfr95',1788598805000,'channel','info','tide notes — queued','{"tgId":"-1008000002","title":"tide notes","username":"tide_notes","depth":1,"status":"queued","score":null,"reason":null,"stats":{"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":522}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (89,89,'run_mto5jmo00cnpfr95',1788598805000,'channel','info','quiet cove — queued','{"tgId":"-1008000004","title":"quiet cove","username":"quiet_cove","depth":1,"status":"queued","score":null,"reason":null,"stats":{"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":744}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (90,90,'run_mto5jmo00cnpfr95',1788598805000,'channel','info','pool watch — expanded','{"tgId":"-1008000001","title":"pool watch","username":"pool_watch","depth":0,"status":"expanded","score":0.728,"reason":null,"stats":{"postsFetched":13,"postsAfterPrefilter":8,"postsAfterJev":5,"meanRelevance":0.6625,"meanSignal":0.6541666666666667,"keptRatio":0.38461538461538464},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (91,91,'run_mto5jmo00cnpfr95',1788598805000,'expand','info','pool watch → 2 new similar channel(s)','{"tgId":"-1008000001","title":"pool watch","added":2,"suggested":2,"score":0.728}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (92,92,'run_mto5jmo00cnpfr95',1788598805000,'phase','info','Walking the bubble','{"phase":"crawl"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (93,93,'run_mto5jmo00cnpfr95',1788598805000,'log','info','Depth 1: 2 channel(s) to read.',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (94,94,'run_mto5jmo00cnpfr95',1788598806000,'channel','info','tide notes — fetched','{"tgId":"-1008000002","title":"tide notes","username":"tide_notes","depth":1,"status":"fetched","score":null,"reason":null,"stats":{"postsFetched":13,"postsAfterPrefilter":11,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":522}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (95,95,'run_mto5jmo00cnpfr95',1788598806000,'posts','info','tide notes: 13 posts, 11 after prefilter','{"tgId":"-1008000002","title":"tide notes","fetched":13,"kept":11}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (96,96,'run_mto5jmo00cnpfr95',1788598807000,'channel','info','quiet cove — fetched','{"tgId":"-1008000004","title":"quiet cove","username":"quiet_cove","depth":1,"status":"fetched","score":null,"reason":null,"stats":{"postsFetched":3,"postsAfterPrefilter":1,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":744}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (97,97,'run_mto5jmo00cnpfr95',1788598807000,'posts','info','quiet cove: 3 posts, 1 after prefilter','{"tgId":"-1008000004","title":"quiet cove","fetched":3,"kept":1}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (98,98,'run_mto5jmo00cnpfr95',1788598807000,'phase','info','Classifying posts with Jev','{"phase":"jev"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (99,99,'run_mto5jmo00cnpfr95',1788598811000,'jev','info','Jev batch 1/2: 8 posts classified','{"batch":1,"total":2,"posts":8}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (100,100,'run_mto5jmo00cnpfr95',1788598811000,'jev','info','Jev batch 2/2: 4 posts classified','{"batch":2,"total":2,"posts":4}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (101,101,'run_mto5jmo00cnpfr95',1788598811000,'jev','success','Jev kept 13 of 12 posts so far','{"kept":13,"considered":12,"costUsd":0.0006000000000000001}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (102,102,'run_mto5jmo00cnpfr95',1788598812000,'channel','info','shore diary — queued','{"tgId":"7301","title":"shore diary","username":"shore_diary","depth":2,"status":"queued","score":null,"reason":null,"stats":{"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (103,103,'run_mto5jmo00cnpfr95',1788598812000,'channel','info','tide notes — expanded','{"tgId":"-1008000002","title":"tide notes","username":"tide_notes","depth":1,"status":"expanded","score":0.705,"reason":null,"stats":{"postsFetched":13,"postsAfterPrefilter":11,"postsAfterJev":8,"meanRelevance":0.6727272727272727,"meanSignal":0.5636363636363637,"keptRatio":0.6153846153846154},"participants":522}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (104,104,'run_mto5jmo00cnpfr95',1788598812000,'expand','info','tide notes → 1 new similar channel(s)','{"tgId":"-1008000002","title":"tide notes","added":1,"suggested":1,"score":0.705}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (105,105,'run_mto5jmo00cnpfr95',1788598812000,'channel','info','quiet cove — gated_out','{"tgId":"-1008000004","title":"quiet cove","username":"quiet_cove","depth":1,"status":"gated_out","score":0.19,"reason":"only 0 surviving post(s), needs 2","stats":{"postsFetched":3,"postsAfterPrefilter":1,"postsAfterJev":0,"meanRelevance":0.22,"meanSignal":0.26666666666666666,"keptRatio":0},"participants":744}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (106,106,'run_mto5jmo00cnpfr95',1788598812000,'phase','info','Walking the bubble','{"phase":"crawl"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (107,107,'run_mto5jmo00cnpfr95',1788598812000,'log','info','Depth 2: 1 channel(s) to read.',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (108,108,'run_mto5jmo00cnpfr95',1788598813000,'channel','info','shore diary — fetched','{"tgId":"7301","title":"shore diary","username":"shore_diary","depth":2,"status":"fetched","score":null,"reason":null,"stats":{"postsFetched":8,"postsAfterPrefilter":6,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (109,109,'run_mto5jmo00cnpfr95',1788598813000,'posts','info','shore diary: 8 posts, 6 after prefilter','{"tgId":"7301","title":"shore diary","fetched":8,"kept":6}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (110,110,'run_mto5jmo00cnpfr95',1788598813000,'phase','info','Classifying posts with Jev','{"phase":"jev"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (111,111,'run_mto5jmo00cnpfr95',1788598815000,'jev','info','Jev batch 1/1: 6 posts classified','{"batch":1,"total":1,"posts":6}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (112,112,'run_mto5jmo00cnpfr95',1788598815000,'jev','success','Jev kept 15 of 6 posts so far','{"kept":15,"considered":6,"costUsd":0.0008}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (113,113,'run_mto5jmo00cnpfr95',1788598815000,'channel','info','shore diary — fetched','{"tgId":"7301","title":"shore diary","username":"shore_diary","depth":2,"status":"fetched","score":0.481,"reason":null,"stats":{"postsFetched":8,"postsAfterPrefilter":6,"postsAfterJev":2,"meanRelevance":0.56,"meanSignal":0.3361111111111111,"keptRatio":0.25},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (114,114,'run_mto5jmo00cnpfr95',1788598815000,'phase','info','Filtering with a language model','{"phase":"llm_filter"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (115,115,'run_mto5jmo00cnpfr95',1788598817000,'llm','info','Filter batch 1/1: 12 kept','{"batch":1,"total":1,"kept":12}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (116,116,'run_mto5jmo00cnpfr95',1788598817000,'phase','info','Writing the digest','{"phase":"write"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (117,117,'run_mto5jmo00cnpfr95',1788598819000,'error','error','The writer model is down.',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (118,118,'run_mto5jmo00cnpfr95',1788598819000,'error','error','The writer model is down.','{"digestId":null,"stats":{"funnel":{"channelsDiscovered":4,"channelsFetched":4,"channelsExpanded":2,"channelsGatedOut":1,"postsFetched":37,"postsAfterPrefilter":26,"postsAfterJev":15,"postsAfterLlm":12,"postsInDigest":0},"cost":{"jevCalls":4,"jevInputTokens":2800,"jevCostUsd":0.0008,"chatCalls":1,"chatInputTokens":700,"chatOutputTokens":90,"chatCostUsd":0.0002,"totalUsd":0.001},"depthReached":2,"startedAt":"2026-09-05T09:00:00.000Z","finishedAt":"2026-09-05T09:00:19.000Z","durationMs":19000,"llmFilterUsed":true,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"lookbackHours":168,"appVersion":"0.4.0"}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (119,119,'run_mtpkzhc0yfm65z7h',1788685200000,'phase','info','Resolving seed channels','{"phase":"resolve_seeds"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (120,120,'run_mtpkzhc0yfm65z7h',1788685201000,'channel','info','pool watch — queued','{"tgId":"-1008000001","title":"pool watch","username":"pool_watch","depth":0,"status":"queued","score":null,"reason":null,"stats":{"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (121,121,'run_mtpkzhc0yfm65z7h',1788685201000,'phase','info','Walking the bubble','{"phase":"crawl"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (122,122,'run_mtpkzhc0yfm65z7h',1788685201000,'log','info','Depth 0: 1 channel(s) to read.',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (123,123,'run_mtpkzhc0yfm65z7h',1788685202000,'channel','info','pool watch — fetched','{"tgId":"-1008000001","title":"pool watch","username":"pool_watch","depth":0,"status":"fetched","score":null,"reason":null,"stats":{"postsFetched":13,"postsAfterPrefilter":8,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (124,124,'run_mtpkzhc0yfm65z7h',1788685202000,'posts','info','pool watch: 13 posts, 8 after prefilter','{"tgId":"-1008000001","title":"pool watch","fetched":13,"kept":8}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (125,125,'run_mtpkzhc0yfm65z7h',1788685202000,'phase','info','Classifying posts with Jev','{"phase":"jev"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (126,126,'run_mtpkzhc0yfm65z7h',1788685204000,'jev','info','Jev batch 1/1: 8 posts classified','{"batch":1,"total":1,"posts":8}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (127,127,'run_mtpkzhc0yfm65z7h',1788685204000,'jev','success','Jev kept 5 of 8 posts so far','{"kept":5,"considered":8,"costUsd":0.0002}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (128,128,'run_mtpkzhc0yfm65z7h',1788685205000,'channel','info','tide notes — queued','{"tgId":"-1008000002","title":"tide notes","username":"tide_notes","depth":1,"status":"queued","score":null,"reason":null,"stats":{"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":522}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (129,129,'run_mtpkzhc0yfm65z7h',1788685205000,'channel','info','quiet cove — queued','{"tgId":"-1008000004","title":"quiet cove","username":"quiet_cove","depth":1,"status":"queued","score":null,"reason":null,"stats":{"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":744}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (130,130,'run_mtpkzhc0yfm65z7h',1788685205000,'channel','info','pool watch — expanded','{"tgId":"-1008000001","title":"pool watch","username":"pool_watch","depth":0,"status":"expanded","score":0.728,"reason":null,"stats":{"postsFetched":13,"postsAfterPrefilter":8,"postsAfterJev":5,"meanRelevance":0.6625,"meanSignal":0.6541666666666667,"keptRatio":0.38461538461538464},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (131,131,'run_mtpkzhc0yfm65z7h',1788685205000,'expand','info','pool watch → 2 new similar channel(s)','{"tgId":"-1008000001","title":"pool watch","added":2,"suggested":2,"score":0.728}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (132,132,'run_mtpkzhc0yfm65z7h',1788685205000,'phase','info','Walking the bubble','{"phase":"crawl"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (133,133,'run_mtpkzhc0yfm65z7h',1788685205000,'log','info','Depth 1: 2 channel(s) to read.',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (134,134,'run_mtpkzhc0yfm65z7h',1788685206000,'channel','info','tide notes — fetched','{"tgId":"-1008000002","title":"tide notes","username":"tide_notes","depth":1,"status":"fetched","score":null,"reason":null,"stats":{"postsFetched":13,"postsAfterPrefilter":11,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":522}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (135,135,'run_mtpkzhc0yfm65z7h',1788685206000,'posts','info','tide notes: 13 posts, 11 after prefilter','{"tgId":"-1008000002","title":"tide notes","fetched":13,"kept":11}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (136,136,'run_mtpkzhc0yfm65z7h',1788685207000,'channel','info','quiet cove — fetched','{"tgId":"-1008000004","title":"quiet cove","username":"quiet_cove","depth":1,"status":"fetched","score":null,"reason":null,"stats":{"postsFetched":3,"postsAfterPrefilter":1,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":744}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (137,137,'run_mtpkzhc0yfm65z7h',1788685207000,'posts','info','quiet cove: 3 posts, 1 after prefilter','{"tgId":"-1008000004","title":"quiet cove","fetched":3,"kept":1}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (138,138,'run_mtpkzhc0yfm65z7h',1788685207000,'phase','info','Classifying posts with Jev','{"phase":"jev"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (139,139,'run_mtpkzhc0yfm65z7h',1788685211000,'jev','info','Jev batch 1/2: 8 posts classified','{"batch":1,"total":2,"posts":8}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (140,140,'run_mtpkzhc0yfm65z7h',1788685211000,'jev','info','Jev batch 2/2: 4 posts classified','{"batch":2,"total":2,"posts":4}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (141,141,'run_mtpkzhc0yfm65z7h',1788685211000,'jev','success','Jev kept 13 of 12 posts so far','{"kept":13,"considered":12,"costUsd":0.0006000000000000001}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (142,142,'run_mtpkzhc0yfm65z7h',1788685212000,'channel','info','shore diary — queued','{"tgId":"7301","title":"shore diary","username":"shore_diary","depth":2,"status":"queued","score":null,"reason":null,"stats":{"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (143,143,'run_mtpkzhc0yfm65z7h',1788685212000,'channel','info','tide notes — expanded','{"tgId":"-1008000002","title":"tide notes","username":"tide_notes","depth":1,"status":"expanded","score":0.705,"reason":null,"stats":{"postsFetched":13,"postsAfterPrefilter":11,"postsAfterJev":8,"meanRelevance":0.6727272727272727,"meanSignal":0.5636363636363637,"keptRatio":0.6153846153846154},"participants":522}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (144,144,'run_mtpkzhc0yfm65z7h',1788685212000,'expand','info','tide notes → 1 new similar channel(s)','{"tgId":"-1008000002","title":"tide notes","added":1,"suggested":1,"score":0.705}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (145,145,'run_mtpkzhc0yfm65z7h',1788685212000,'channel','info','quiet cove — gated_out','{"tgId":"-1008000004","title":"quiet cove","username":"quiet_cove","depth":1,"status":"gated_out","score":0.19,"reason":"only 0 surviving post(s), needs 2","stats":{"postsFetched":3,"postsAfterPrefilter":1,"postsAfterJev":0,"meanRelevance":0.22,"meanSignal":0.26666666666666666,"keptRatio":0},"participants":744}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (146,146,'run_mtpkzhc0yfm65z7h',1788685212000,'phase','info','Walking the bubble','{"phase":"crawl"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (147,147,'run_mtpkzhc0yfm65z7h',1788685212000,'log','info','Depth 2: 1 channel(s) to read.',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (148,148,'run_mtpkzhc0yfm65z7h',1788685213000,'channel','info','shore diary — fetched','{"tgId":"7301","title":"shore diary","username":"shore_diary","depth":2,"status":"fetched","score":null,"reason":null,"stats":{"postsFetched":8,"postsAfterPrefilter":6,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (149,149,'run_mtpkzhc0yfm65z7h',1788685213000,'posts','info','shore diary: 8 posts, 6 after prefilter','{"tgId":"7301","title":"shore diary","fetched":8,"kept":6}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (150,150,'run_mtpkzhc0yfm65z7h',1788685213000,'phase','info','Classifying posts with Jev','{"phase":"jev"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (151,151,'run_mtpkzhc0yfm65z7h',1788685215000,'jev','info','Jev batch 1/1: 6 posts classified','{"batch":1,"total":1,"posts":6}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (152,152,'run_mtpkzhc0yfm65z7h',1788685215000,'jev','success','Jev kept 15 of 6 posts so far','{"kept":15,"considered":6,"costUsd":0.0008}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (153,153,'run_mtpkzhc0yfm65z7h',1788685215000,'channel','info','shore diary — fetched','{"tgId":"7301","title":"shore diary","username":"shore_diary","depth":2,"status":"fetched","score":0.481,"reason":null,"stats":{"postsFetched":8,"postsAfterPrefilter":6,"postsAfterJev":2,"meanRelevance":0.56,"meanSignal":0.3361111111111111,"keptRatio":0.25},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (154,154,'run_mtpkzhc0yfm65z7h',1788685215000,'phase','info','Filtering with a language model','{"phase":"llm_filter"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (155,155,'run_mtpkzhc0yfm65z7h',1788685217000,'llm','info','Filter batch 1/1: 12 kept','{"batch":1,"total":1,"kept":12}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (156,156,'run_mtpkzhc0yfm65z7h',1788685217000,'phase','info','Writing the digest','{"phase":"write"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (157,157,'run_mtpkzhc0yfm65z7h',1788685219000,'llm','success','Digest written by invented/writer','{"model":"invented/writer","posts":12,"costUsd":0.0002}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (158,158,'run_mtpkzhc0yfm65z7h',1788685219000,'phase','info','Proofreading the digest','{"phase":"proofread"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (159,159,'run_mtpkzhc0yfm65z7h',1788685221000,'llm','success','Digest proofread by invented/filter','{"model":"invented/filter","costUsd":0.0002}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (160,160,'run_mtpkzhc0yfm65z7h',1788685221000,'phase','info','Rendering the document','{"phase":"render"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (161,161,'run_mtpkzhc0yfm65z7h',1788685221000,'cost','info','Total cost $0.00140','{"cost":{"jevCalls":4,"jevInputTokens":2800,"jevCostUsd":0.0008,"chatCalls":3,"chatInputTokens":2100,"chatOutputTokens":270,"chatCostUsd":0.0006000000000000001,"totalUsd":0.0014000000000000002}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (162,162,'run_mtpkzhc0yfm65z7h',1788685221000,'done','success','Digest ready (12 posts from 4 channels)','{"digestId":"dig_mtpkzxjc1sf9ejgt","stats":{"funnel":{"channelsDiscovered":4,"channelsFetched":4,"channelsExpanded":2,"channelsGatedOut":1,"postsFetched":37,"postsAfterPrefilter":26,"postsAfterJev":15,"postsAfterLlm":12,"postsInDigest":12},"cost":{"jevCalls":4,"jevInputTokens":2800,"jevCostUsd":0.0008,"chatCalls":3,"chatInputTokens":2100,"chatOutputTokens":270,"chatCostUsd":0.0006000000000000001,"totalUsd":0.0014000000000000002},"depthReached":2,"startedAt":"2026-09-06T09:00:00.000Z","finishedAt":"2026-09-06T09:00:21.000Z","durationMs":21000,"llmFilterUsed":true,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"lookbackHours":168,"appVersion":"0.4.0"}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (163,163,'run_mtr0fc00jj6a96y4',1788771600000,'phase','info','Resolving seed channels','{"phase":"resolve_seeds"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (164,164,'run_mtr0fc00jj6a96y4',1788771601000,'channel','info','pool watch — queued','{"tgId":"-1008000001","title":"pool watch","username":"pool_watch","depth":0,"status":"queued","score":null,"reason":null,"stats":{"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (165,165,'run_mtr0fc00jj6a96y4',1788771601000,'phase','info','Walking the bubble','{"phase":"crawl"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (166,166,'run_mtr0fc00jj6a96y4',1788771601000,'log','info','Depth 0: 1 channel(s) to read.',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (167,167,'run_mtr0fc00jj6a96y4',1788771602000,'channel','info','pool watch — fetched','{"tgId":"-1008000001","title":"pool watch","username":"pool_watch","depth":0,"status":"fetched","score":null,"reason":null,"stats":{"postsFetched":13,"postsAfterPrefilter":8,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (168,168,'run_mtr0fc00jj6a96y4',1788771602000,'posts','info','pool watch: 13 posts, 8 after prefilter','{"tgId":"-1008000001","title":"pool watch","fetched":13,"kept":8}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (169,169,'run_mtr0fc00jj6a96y4',1788771602000,'phase','info','Classifying posts with Jev','{"phase":"jev"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (170,170,'run_mtr0fc00jj6a96y4',1788771604000,'jev','info','Jev batch 1/1: 8 posts classified','{"batch":1,"total":1,"posts":8}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (171,171,'run_mtr0fc00jj6a96y4',1788771604000,'jev','success','Jev kept 5 of 8 posts so far','{"kept":5,"considered":8,"costUsd":0.0002}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (172,172,'run_mtr0fc00jj6a96y4',1788771605000,'channel','info','tide notes — queued','{"tgId":"-1008000002","title":"tide notes","username":"tide_notes","depth":1,"status":"queued","score":null,"reason":null,"stats":{"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":522}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (173,173,'run_mtr0fc00jj6a96y4',1788771605000,'channel','info','quiet cove — queued','{"tgId":"-1008000004","title":"quiet cove","username":"quiet_cove","depth":1,"status":"queued","score":null,"reason":null,"stats":{"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":744}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (174,174,'run_mtr0fc00jj6a96y4',1788771605000,'channel','info','pool watch — expanded','{"tgId":"-1008000001","title":"pool watch","username":"pool_watch","depth":0,"status":"expanded","score":0.728,"reason":null,"stats":{"postsFetched":13,"postsAfterPrefilter":8,"postsAfterJev":5,"meanRelevance":0.6625,"meanSignal":0.6541666666666667,"keptRatio":0.38461538461538464},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (175,175,'run_mtr0fc00jj6a96y4',1788771605000,'expand','info','pool watch → 2 new similar channel(s)','{"tgId":"-1008000001","title":"pool watch","added":2,"suggested":2,"score":0.728}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (176,176,'run_mtr0fc00jj6a96y4',1788771605000,'phase','info','Walking the bubble','{"phase":"crawl"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (177,177,'run_mtr0fc00jj6a96y4',1788771605000,'log','info','Depth 1: 2 channel(s) to read.',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (178,178,'run_mtr0fc00jj6a96y4',1788771606000,'channel','info','tide notes — fetched','{"tgId":"-1008000002","title":"tide notes","username":"tide_notes","depth":1,"status":"fetched","score":null,"reason":null,"stats":{"postsFetched":13,"postsAfterPrefilter":11,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":522}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (179,179,'run_mtr0fc00jj6a96y4',1788771606000,'posts','info','tide notes: 13 posts, 11 after prefilter','{"tgId":"-1008000002","title":"tide notes","fetched":13,"kept":11}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (180,180,'run_mtr0fc00jj6a96y4',1788771606000,'error','warn','Run cancelled','{"digestId":null,"stats":{"funnel":{"channelsDiscovered":3,"channelsFetched":2,"channelsExpanded":1,"channelsGatedOut":0,"postsFetched":26,"postsAfterPrefilter":19,"postsAfterJev":5,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":1,"jevInputTokens":700,"jevCostUsd":0.0002,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0002},"depthReached":1,"startedAt":"2026-09-07T09:00:00.000Z","finishedAt":"2026-09-07T09:00:06.000Z","durationMs":6000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"lookbackHours":168,"appVersion":"0.4.0"}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (181,181,'run_mtsfv6o0qp05ceu6',1788858000000,'phase','info','Resolving seed channels','{"phase":"resolve_seeds"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (182,182,'run_mtsfv6o0qp05ceu6',1788858001000,'log','warn','Seed @nobody_here could not be resolved: No channel nobody_here',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (183,183,'run_mtsfv6o0qp05ceu6',1788858001000,'error','error','None of the seed channels could be resolved.',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (184,184,'run_mtsfv6o0qp05ceu6',1788858001000,'error','error','None of the seed channels could be resolved.','{"digestId":null,"stats":{"funnel":{"channelsDiscovered":0,"channelsFetched":0,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":0,"jevInputTokens":0,"jevCostUsd":0,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0},"depthReached":0,"startedAt":"2026-09-08T09:00:00.000Z","finishedAt":"2026-09-08T09:00:01.000Z","durationMs":1000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"lookbackHours":168,"appVersion":"0.4.0"}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (185,185,'run_mttvb1c0aaayzaro',1788944400000,'phase','info','Resolving seed channels','{"phase":"resolve_seeds"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (186,186,'run_mttvb1c0aaayzaro',1788944401000,'channel','info','pool watch — queued','{"tgId":"-1008000001","title":"pool watch","username":"pool_watch","depth":0,"status":"queued","score":null,"reason":null,"stats":{"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (187,187,'run_mttvb1c0aaayzaro',1788944401000,'phase','info','Walking the bubble','{"phase":"crawl"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (188,188,'run_mttvb1c0aaayzaro',1788944401000,'log','info','Depth 0: 1 channel(s) to read.',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (189,189,'run_mttvb1c0aaayzaro',1788944402000,'channel','info','pool watch — fetched','{"tgId":"-1008000001","title":"pool watch","username":"pool_watch","depth":0,"status":"fetched","score":null,"reason":null,"stats":{"postsFetched":13,"postsAfterPrefilter":8,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (190,190,'run_mttvb1c0aaayzaro',1788944402000,'posts','info','pool watch: 13 posts, 8 after prefilter','{"tgId":"-1008000001","title":"pool watch","fetched":13,"kept":8}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (191,191,'run_mttvb1c0aaayzaro',1788944402000,'phase','info','Classifying posts with Jev','{"phase":"jev"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (192,192,'run_mttvb1c0aaayzaro',1788944404000,'jev','info','Jev batch 1/1: 8 posts classified','{"batch":1,"total":1,"posts":8}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (193,193,'run_mttvb1c0aaayzaro',1788944404000,'jev','success','Jev kept 5 of 8 posts so far','{"kept":5,"considered":8,"costUsd":0.0002}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (194,194,'run_mttvb1c0aaayzaro',1788944405000,'channel','info','tide notes — queued','{"tgId":"-1008000002","title":"tide notes","username":"tide_notes","depth":1,"status":"queued","score":null,"reason":null,"stats":{"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":522}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (195,195,'run_mttvb1c0aaayzaro',1788944405000,'channel','info','quiet cove — queued','{"tgId":"-1008000004","title":"quiet cove","username":"quiet_cove","depth":1,"status":"queued","score":null,"reason":null,"stats":{"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":744}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (196,196,'run_mttvb1c0aaayzaro',1788944405000,'channel','info','pool watch — expanded','{"tgId":"-1008000001","title":"pool watch","username":"pool_watch","depth":0,"status":"expanded","score":0.728,"reason":null,"stats":{"postsFetched":13,"postsAfterPrefilter":8,"postsAfterJev":5,"meanRelevance":0.6625,"meanSignal":0.6541666666666667,"keptRatio":0.38461538461538464},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (197,197,'run_mttvb1c0aaayzaro',1788944405000,'expand','info','pool watch → 2 new similar channel(s)','{"tgId":"-1008000001","title":"pool watch","added":2,"suggested":2,"score":0.728}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (198,198,'run_mttvb1c0aaayzaro',1788944405000,'phase','info','Walking the bubble','{"phase":"crawl"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (199,199,'run_mttvb1c0aaayzaro',1788944405000,'log','info','Depth 1: 2 channel(s) to read.',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (200,200,'run_mttvb1c0aaayzaro',1788944406000,'channel','info','tide notes — fetched','{"tgId":"-1008000002","title":"tide notes","username":"tide_notes","depth":1,"status":"fetched","score":null,"reason":null,"stats":{"postsFetched":13,"postsAfterPrefilter":11,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":522}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (201,201,'run_mttvb1c0aaayzaro',1788944406000,'posts','info','tide notes: 13 posts, 11 after prefilter','{"tgId":"-1008000002","title":"tide notes","fetched":13,"kept":11}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (202,202,'run_mttvb1c0aaayzaro',1788944407000,'channel','info','quiet cove — fetched','{"tgId":"-1008000004","title":"quiet cove","username":"quiet_cove","depth":1,"status":"fetched","score":null,"reason":null,"stats":{"postsFetched":3,"postsAfterPrefilter":1,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":744}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (203,203,'run_mttvb1c0aaayzaro',1788944407000,'posts','info','quiet cove: 3 posts, 1 after prefilter','{"tgId":"-1008000004","title":"quiet cove","fetched":3,"kept":1}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (204,204,'run_mttvb1c0aaayzaro',1788944407000,'phase','info','Classifying posts with Jev','{"phase":"jev"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (205,205,'run_mttvb1c0aaayzaro',1788944411000,'jev','info','Jev batch 1/2: 8 posts classified','{"batch":1,"total":2,"posts":8}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (206,206,'run_mttvb1c0aaayzaro',1788944411000,'jev','info','Jev batch 2/2: 4 posts classified','{"batch":2,"total":2,"posts":4}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (207,207,'run_mttvb1c0aaayzaro',1788944411000,'jev','success','Jev kept 13 of 12 posts so far','{"kept":13,"considered":12,"costUsd":0.0006000000000000001}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (208,208,'run_mttvb1c0aaayzaro',1788944412000,'channel','info','shore diary — queued','{"tgId":"7301","title":"shore diary","username":"shore_diary","depth":2,"status":"queued","score":null,"reason":null,"stats":{"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (209,209,'run_mttvb1c0aaayzaro',1788944412000,'channel','info','tide notes — expanded','{"tgId":"-1008000002","title":"tide notes","username":"tide_notes","depth":1,"status":"expanded","score":0.705,"reason":null,"stats":{"postsFetched":13,"postsAfterPrefilter":11,"postsAfterJev":8,"meanRelevance":0.6727272727272727,"meanSignal":0.5636363636363637,"keptRatio":0.6153846153846154},"participants":522}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (210,210,'run_mttvb1c0aaayzaro',1788944412000,'expand','info','tide notes → 1 new similar channel(s)','{"tgId":"-1008000002","title":"tide notes","added":1,"suggested":1,"score":0.705}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (211,211,'run_mttvb1c0aaayzaro',1788944412000,'channel','info','quiet cove — gated_out','{"tgId":"-1008000004","title":"quiet cove","username":"quiet_cove","depth":1,"status":"gated_out","score":0.19,"reason":"only 0 surviving post(s), needs 2","stats":{"postsFetched":3,"postsAfterPrefilter":1,"postsAfterJev":0,"meanRelevance":0.22,"meanSignal":0.26666666666666666,"keptRatio":0},"participants":744}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (212,212,'run_mttvb1c0aaayzaro',1788944412000,'phase','info','Walking the bubble','{"phase":"crawl"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (213,213,'run_mttvb1c0aaayzaro',1788944412000,'log','info','Depth 2: 1 channel(s) to read.',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (214,214,'run_mttvb1c0aaayzaro',1788944413000,'channel','info','shore diary — fetched','{"tgId":"7301","title":"shore diary","username":"shore_diary","depth":2,"status":"fetched","score":null,"reason":null,"stats":{"postsFetched":8,"postsAfterPrefilter":6,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (215,215,'run_mttvb1c0aaayzaro',1788944413000,'posts','info','shore diary: 8 posts, 6 after prefilter','{"tgId":"7301","title":"shore diary","fetched":8,"kept":6}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (216,216,'run_mttvb1c0aaayzaro',1788944413000,'phase','info','Classifying posts with Jev','{"phase":"jev"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (217,217,'run_mttvb1c0aaayzaro',1788944415000,'jev','info','Jev batch 1/1: 6 posts classified','{"batch":1,"total":1,"posts":6}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (218,218,'run_mttvb1c0aaayzaro',1788944415000,'jev','success','Jev kept 15 of 6 posts so far','{"kept":15,"considered":6,"costUsd":0.0008}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (219,219,'run_mttvb1c0aaayzaro',1788944415000,'channel','info','shore diary — fetched','{"tgId":"7301","title":"shore diary","username":"shore_diary","depth":2,"status":"fetched","score":0.481,"reason":null,"stats":{"postsFetched":8,"postsAfterPrefilter":6,"postsAfterJev":2,"meanRelevance":0.56,"meanSignal":0.3361111111111111,"keptRatio":0.25},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (220,220,'run_mttvb1c0aaayzaro',1788944415000,'phase','info','Filtering with a language model','{"phase":"llm_filter"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (221,221,'run_mttvb1c0aaayzaro',1788944417000,'llm','info','Filter batch 1/1: 12 kept','{"batch":1,"total":1,"kept":12}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (222,222,'run_mttvb1c0aaayzaro',1788944417000,'phase','info','Writing the digest','{"phase":"write"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (223,223,'run_mttvb1c0aaayzaro',1788944419000,'llm','success','Digest written by invented/writer','{"model":"invented/writer","posts":12,"costUsd":0.0002}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (224,224,'run_mttvb1c0aaayzaro',1788944419000,'phase','info','Proofreading the digest','{"phase":"proofread"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (225,225,'run_mttvb1c0aaayzaro',1788944421000,'llm','success','Digest proofread by invented/filter','{"model":"invented/filter","costUsd":0.0002}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (226,226,'run_mttvb1c0aaayzaro',1788944421000,'phase','info','Rendering the document','{"phase":"render"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (227,227,'run_mttvb1c0aaayzaro',1788944421000,'cost','info','Total cost $0.00140','{"cost":{"jevCalls":4,"jevInputTokens":2800,"jevCostUsd":0.0008,"chatCalls":3,"chatInputTokens":2100,"chatOutputTokens":270,"chatCostUsd":0.0006000000000000001,"totalUsd":0.0014000000000000002}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (228,228,'run_mttvb1c0aaayzaro',1788944421000,'done','success','Digest ready (12 posts from 4 channels)','{"digestId":"dig_mttvbhjcz03ef91p","stats":{"funnel":{"channelsDiscovered":4,"channelsFetched":4,"channelsExpanded":2,"channelsGatedOut":1,"postsFetched":37,"postsAfterPrefilter":26,"postsAfterJev":15,"postsAfterLlm":12,"postsInDigest":12},"cost":{"jevCalls":4,"jevInputTokens":2800,"jevCostUsd":0.0008,"chatCalls":3,"chatInputTokens":2100,"chatOutputTokens":270,"chatCostUsd":0.0006000000000000001,"totalUsd":0.0014000000000000002},"depthReached":2,"startedAt":"2026-09-09T09:00:00.000Z","finishedAt":"2026-09-09T09:00:21.000Z","durationMs":21000,"llmFilterUsed":true,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"lookbackHours":168,"appVersion":"0.4.0"}}');
INSERT INTO digests (rowid,id,project_id,run_id,title,subtitle,summary,html,doc_json,meta_json,created_at,analysis_id) VALUES (1,'dig_mtlaodjc2rcpst0p','prj_mtjt2ww00ty3f64o','run_mtlanxc05ye8g3ry','Low tide, full pools','What the invented channels saw','Anemones, limpets and a mussel colony showed up as the water drew back.','<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Low tide, full pools</title>
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Newsreader:ital,opsz,wght@0,6..72,400;0,6..72,500;0,6..72,600;1,6..72,400&display=swap" rel="stylesheet" />
<style>
  :root {
    --paper: #fbfaf7;
    --ink: #17171a;
    --muted: #6b6b74;
    --rule: #e4e1d8;
    --accent: #b4432b;
    --accent-soft: #f6e9e4;
    --sans: ''Inter'', -apple-system, BlinkMacSystemFont, ''Segoe UI'', sans-serif;
    --serif: ''Newsreader'', ''Iowan Old Style'', Georgia, ''Times New Roman'', serif;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: var(--paper);
    color: var(--ink);
    font-family: var(--serif);
    font-size: 18px;
    line-height: 1.62;
    -webkit-font-smoothing: antialiased;
  }
  .page { max-width: 780px; margin: 0 auto; padding: 64px 28px 96px; }
  header.masthead { border-bottom: 1px solid var(--rule); padding-bottom: 28px; margin-bottom: 36px; }
  .kicker {
    font-family: var(--sans); font-size: 12px; letter-spacing: .14em; text-transform: uppercase;
    color: var(--accent); font-weight: 600; margin: 0 0 14px;
  }
  h1 { font-size: clamp(32px, 5vw, 46px); line-height: 1.12; font-weight: 600; margin: 0 0 12px; letter-spacing: -0.01em; }
  .subtitle { font-size: 20px; color: var(--muted); margin: 0 0 22px; font-style: italic; }
  .dateline { font-family: var(--sans); font-size: 13px; color: var(--muted); display: flex; flex-wrap: wrap; gap: 6px 18px; }
  .dateline span { white-space: nowrap; }
  .summary {
    background: #fff; border: 1px solid var(--rule); border-left: 3px solid var(--accent);
    padding: 20px 24px; border-radius: 4px; margin: 0 0 28px; font-size: 19px;
  }
  .summary p { margin: 0; }
  .themes { list-style: none; display: flex; flex-wrap: wrap; gap: 8px; padding: 0; margin: 0 0 32px; }
  .themes li {
    font-family: var(--sans); font-size: 12.5px; font-weight: 500; color: var(--muted);
    border: 1px solid var(--rule); border-radius: 999px; padding: 5px 12px; background: #fff;
  }
  nav.toc { font-family: var(--sans); font-size: 13.5px; border-top: 1px solid var(--rule); border-bottom: 1px solid var(--rule); padding: 16px 0; margin: 0 0 40px; }
  nav.toc ol { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 8px 22px; }
  nav.toc a { color: var(--muted); text-decoration: none; }
  nav.toc a:hover { color: var(--accent); }
  h2 { font-size: 25px; font-weight: 600; margin: 44px 0 14px; letter-spacing: -0.005em; scroll-margin-top: 24px; }
  section { scroll-margin-top: 24px; }
  p { margin: 0 0 16px; }
  ul, ol { margin: 0 0 18px; padding-left: 22px; }
  li { margin-bottom: 8px; }
  a { color: var(--accent); text-underline-offset: 2px; }
  code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: .88em; background: #f1eee6; padding: 1px 5px; border-radius: 3px; }
  figure.quote { margin: 22px 0; padding: 4px 0 4px 22px; border-left: 2px solid var(--rule); }
  figure.quote blockquote { margin: 0 0 8px; font-style: italic; font-size: 19px; }
  figure.quote cite { font-family: var(--sans); font-size: 12.5px; font-style: normal; color: var(--muted); }
  figure.quote cite a { color: var(--muted); }
  aside.callout { background: var(--accent-soft); border-radius: 4px; padding: 16px 20px; margin: 22px 0; }
  aside.callout p { margin: 0; font-size: 17px; }
  aside.callout .callout-title { font-family: var(--sans); font-size: 11.5px; letter-spacing: .12em; text-transform: uppercase; font-weight: 600; color: var(--accent); margin-bottom: 6px; }
  ol.notable, ol.sources { font-family: var(--sans); font-size: 14px; padding-left: 20px; }
  ol.notable li, ol.sources li { margin-bottom: 14px; }
  .why { display: block; color: var(--ink); font-family: var(--serif); font-size: 17px; margin: 2px 0; }
  .meta { color: var(--muted); font-size: 12.5px; }
  .excerpt { color: var(--muted); font-family: var(--serif); font-size: 15.5px; margin: 4px 0 0; }
  footer.colophon { margin-top: 64px; padding-top: 22px; border-top: 1px solid var(--rule); font-family: var(--sans); font-size: 12.5px; color: var(--muted); }
  footer.colophon dl { display: grid; grid-template-columns: max-content 1fr; gap: 6px 18px; margin: 0; }
  footer.colophon dt { font-weight: 600; color: var(--ink); }
  footer.colophon dd { margin: 0; }
  @media print {
    body { background: #fff; font-size: 11.5pt; }
    .page { padding: 0; max-width: none; }
    nav.toc { display: none; }
    a { color: inherit; text-decoration: none; }
  }
</style>
</head>
<body>
<article class="page">
  <header class="masthead">
    <p class="kicker">Rock pools · digestgram</p>
    <h1>Low tide, full pools</h1>
    <p class="subtitle">What the invented channels saw</p>
    <div class="dateline">
      <span>2026-08-27 09:00 UTC → 2026-09-03 09:00 UTC</span>
      <span>4 channels</span>
      <span>12 posts in digest</span>
      <span>depth 2</span>
    </div>
  </header>

  <div class="summary"><p>Anemones, limpets and a mussel colony showed up as the water drew back.</p></div>
  <ul class="themes"><li>tides</li><li>shore life</li></ul>
  <nav class="toc"><ol><li><a href="#what-happened">What happened</a></li></ol></nav>

  <section id="what-happened">
<h2>What happened</h2>
<p>An anemone ledge was <strong>uncovered</strong>.</p>
<figure class="quote"><blockquote>Up by a third since spring.</blockquote><cite><a href="https://t.me/pool_watch/496" target="_blank" rel="noopener noreferrer">pool watch</a> · 2026-08-31 09:00 UTC</cite></figure>
</section>
  <section id="notable">
<h2>Worth opening</h2>
<ol class="notable"><li><a href="https://t.me/pool_watch/496" target="_blank" rel="noopener noreferrer">pool watch</a>
            <span class="why">The first count.</span>
            <span class="meta">2026-08-31 09:00 UTC · 372 views</span></li></ol>
</section>
  <section id="sources">
<h2>Sources</h2>
<ol class="sources"><li><a href="https://t.me/pool_watch/496" target="_blank" rel="noopener noreferrer">pool watch</a>
            <span class="meta">2026-08-31 09:00 UTC · 372 views</span>
            <p class="excerpt">سجل مقياس المد في الميناء انخفاضاً غير معتاد هذا الصباح وظهرت الصخور المغطاة بالمحار</p></li></ol>
</section>

  <footer class="colophon">
    <dl>
      <dt>Topic</dt><dd>Life in rock pools at low tide</dd>
      <dt>Funnel</dt><dd>37 posts read → 12 in digest</dd>
      <dt>Models</dt><dd>invented/writer · invented/filter · invented/jev</dd>
      <dt>Cost</dt><dd>$0.00140</dd>
      <dt>Generated</dt><dd>2026-09-03 09:00 UTC</dd>
    </dl>
  </footer>
</article>
</body>
</html>','{"title":"Low tide, full pools","subtitle":"What the invented channels saw","summary":"Anemones, limpets and a mussel colony showed up as the water drew back.","themes":["tides","shore life"],"sections":[{"id":"what_happened","heading":"What happened","blocks":[{"type":"paragraph","text":"An anemone ledge was **uncovered**."},{"type":"quote","text":"Up by a third since spring.","postId":"-1008000001:496"}]}],"notable":[{"postId":"-1008000001:496","why":"The first count."}]}','{"projectName":"Rock pools","topicStatement":"Life in rock pools at low tide","windowFrom":"2026-08-27 09:00 UTC","windowTo":"2026-09-03 09:00 UTC","channelsCount":4,"postsConsidered":37,"postsInDigest":12,"models":{"writer":"invented/writer","filter":"invented/filter","jev":"invented/jev"},"costUsd":0.0014000000000000002,"generatedAt":"2026-09-03 09:00 UTC","depth":2,"appVersion":"0.4.0"}','2026-09-03T09:00:21.000Z','ana_mtlaoag8829dcyls');
INSERT INTO digests (rowid,id,project_id,run_id,title,subtitle,summary,html,doc_json,meta_json,created_at,analysis_id) VALUES (2,'dig_mtmq45483ejb8azf','prj_mtjt2ww00ty3f64o','run_mtmq3s00iwad33x4','Low tide, full pools','What the invented channels saw','Anemones, limpets and a mussel colony showed up as the water drew back.','<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Low tide, full pools</title>
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Newsreader:ital,opsz,wght@0,6..72,400;0,6..72,500;0,6..72,600;1,6..72,400&display=swap" rel="stylesheet" />
<style>
  :root {
    --paper: #fbfaf7;
    --ink: #17171a;
    --muted: #6b6b74;
    --rule: #e4e1d8;
    --accent: #b4432b;
    --accent-soft: #f6e9e4;
    --sans: ''Inter'', -apple-system, BlinkMacSystemFont, ''Segoe UI'', sans-serif;
    --serif: ''Newsreader'', ''Iowan Old Style'', Georgia, ''Times New Roman'', serif;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: var(--paper);
    color: var(--ink);
    font-family: var(--serif);
    font-size: 18px;
    line-height: 1.62;
    -webkit-font-smoothing: antialiased;
  }
  .page { max-width: 780px; margin: 0 auto; padding: 64px 28px 96px; }
  header.masthead { border-bottom: 1px solid var(--rule); padding-bottom: 28px; margin-bottom: 36px; }
  .kicker {
    font-family: var(--sans); font-size: 12px; letter-spacing: .14em; text-transform: uppercase;
    color: var(--accent); font-weight: 600; margin: 0 0 14px;
  }
  h1 { font-size: clamp(32px, 5vw, 46px); line-height: 1.12; font-weight: 600; margin: 0 0 12px; letter-spacing: -0.01em; }
  .subtitle { font-size: 20px; color: var(--muted); margin: 0 0 22px; font-style: italic; }
  .dateline { font-family: var(--sans); font-size: 13px; color: var(--muted); display: flex; flex-wrap: wrap; gap: 6px 18px; }
  .dateline span { white-space: nowrap; }
  .summary {
    background: #fff; border: 1px solid var(--rule); border-left: 3px solid var(--accent);
    padding: 20px 24px; border-radius: 4px; margin: 0 0 28px; font-size: 19px;
  }
  .summary p { margin: 0; }
  .themes { list-style: none; display: flex; flex-wrap: wrap; gap: 8px; padding: 0; margin: 0 0 32px; }
  .themes li {
    font-family: var(--sans); font-size: 12.5px; font-weight: 500; color: var(--muted);
    border: 1px solid var(--rule); border-radius: 999px; padding: 5px 12px; background: #fff;
  }
  nav.toc { font-family: var(--sans); font-size: 13.5px; border-top: 1px solid var(--rule); border-bottom: 1px solid var(--rule); padding: 16px 0; margin: 0 0 40px; }
  nav.toc ol { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 8px 22px; }
  nav.toc a { color: var(--muted); text-decoration: none; }
  nav.toc a:hover { color: var(--accent); }
  h2 { font-size: 25px; font-weight: 600; margin: 44px 0 14px; letter-spacing: -0.005em; scroll-margin-top: 24px; }
  section { scroll-margin-top: 24px; }
  p { margin: 0 0 16px; }
  ul, ol { margin: 0 0 18px; padding-left: 22px; }
  li { margin-bottom: 8px; }
  a { color: var(--accent); text-underline-offset: 2px; }
  code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: .88em; background: #f1eee6; padding: 1px 5px; border-radius: 3px; }
  figure.quote { margin: 22px 0; padding: 4px 0 4px 22px; border-left: 2px solid var(--rule); }
  figure.quote blockquote { margin: 0 0 8px; font-style: italic; font-size: 19px; }
  figure.quote cite { font-family: var(--sans); font-size: 12.5px; font-style: normal; color: var(--muted); }
  figure.quote cite a { color: var(--muted); }
  aside.callout { background: var(--accent-soft); border-radius: 4px; padding: 16px 20px; margin: 22px 0; }
  aside.callout p { margin: 0; font-size: 17px; }
  aside.callout .callout-title { font-family: var(--sans); font-size: 11.5px; letter-spacing: .12em; text-transform: uppercase; font-weight: 600; color: var(--accent); margin-bottom: 6px; }
  ol.notable, ol.sources { font-family: var(--sans); font-size: 14px; padding-left: 20px; }
  ol.notable li, ol.sources li { margin-bottom: 14px; }
  .why { display: block; color: var(--ink); font-family: var(--serif); font-size: 17px; margin: 2px 0; }
  .meta { color: var(--muted); font-size: 12.5px; }
  .excerpt { color: var(--muted); font-family: var(--serif); font-size: 15.5px; margin: 4px 0 0; }
  footer.colophon { margin-top: 64px; padding-top: 22px; border-top: 1px solid var(--rule); font-family: var(--sans); font-size: 12.5px; color: var(--muted); }
  footer.colophon dl { display: grid; grid-template-columns: max-content 1fr; gap: 6px 18px; margin: 0; }
  footer.colophon dt { font-weight: 600; color: var(--ink); }
  footer.colophon dd { margin: 0; }
  @media print {
    body { background: #fff; font-size: 11.5pt; }
    .page { padding: 0; max-width: none; }
    nav.toc { display: none; }
    a { color: inherit; text-decoration: none; }
  }
</style>
</head>
<body>
<article class="page">
  <header class="masthead">
    <p class="kicker">Rock pools · digestgram</p>
    <h1>Low tide, full pools</h1>
    <p class="subtitle">What the invented channels saw</p>
    <div class="dateline">
      <span>2026-08-28 09:00 UTC → 2026-09-04 09:00 UTC</span>
      <span>3 channels</span>
      <span>5 posts in digest</span>
      <span>depth 1</span>
    </div>
  </header>

  <div class="summary"><p>Anemones, limpets and a mussel colony showed up as the water drew back.</p></div>
  <ul class="themes"><li>tides</li><li>shore life</li></ul>
  <nav class="toc"><ol><li><a href="#what-happened">What happened</a></li></ol></nav>

  <section id="what-happened">
<h2>What happened</h2>
<p>An anemone ledge was <strong>uncovered</strong>.</p>
<figure class="quote"><blockquote>Up by a third since spring.</blockquote><cite><a href="https://t.me/pool_watch/498" target="_blank" rel="noopener noreferrer">pool watch</a> · 2026-09-01 11:00 UTC</cite></figure>
</section>
  <section id="notable">
<h2>Worth opening</h2>
<ol class="notable"><li><a href="https://t.me/pool_watch/498" target="_blank" rel="noopener noreferrer">pool watch</a>
            <span class="why">The first count.</span>
            <span class="meta">2026-09-01 11:00 UTC · 386 views</span></li></ol>
</section>
  <section id="sources">
<h2>Sources</h2>
<ol class="sources"><li><a href="https://t.me/pool_watch/498" target="_blank" rel="noopener noreferrer">pool watch</a>
            <span class="meta">2026-09-01 11:00 UTC · 386 views</span>
            <p class="excerpt">Во время отлива на камнях у маяка нашли колонию мидий, которой ещё весной здесь не было</p></li></ol>
</section>

  <footer class="colophon">
    <dl>
      <dt>Topic</dt><dd>Life in rock pools at low tide</dd>
      <dt>Funnel</dt><dd>29 posts read → 5 in digest</dd>
      <dt>Models</dt><dd>invented/writer · invented/filter · invented/jev</dd>
      <dt>Cost</dt><dd>$0.00100</dd>
      <dt>Generated</dt><dd>2026-09-04 09:00 UTC</dd>
    </dl>
  </footer>
</article>
</body>
</html>','{"title":"Low tide, full pools","subtitle":"What the invented channels saw","summary":"Anemones, limpets and a mussel colony showed up as the water drew back.","themes":["tides","shore life"],"sections":[{"id":"what_happened","heading":"What happened","blocks":[{"type":"paragraph","text":"An anemone ledge was **uncovered**."},{"type":"quote","text":"Up by a third since spring.","postId":"-1008000001:498"}]}],"notable":[{"postId":"-1008000001:498","why":"The first count."}]}','{"projectName":"Rock pools","topicStatement":"Life in rock pools at low tide","windowFrom":"2026-08-28 09:00 UTC","windowTo":"2026-09-04 09:00 UTC","channelsCount":3,"postsConsidered":29,"postsInDigest":5,"models":{"writer":"invented/writer","filter":"invented/filter","jev":"invented/jev"},"costUsd":0.001,"generatedAt":"2026-09-04 09:00 UTC","depth":1,"appVersion":"0.4.0"}','2026-09-04T09:00:17.000Z','ana_mtmq42146kystct7');
INSERT INTO digests (rowid,id,project_id,run_id,title,subtitle,summary,html,doc_json,meta_json,created_at,analysis_id) VALUES (3,'dig_mttvbhjcz03ef91p','prj_mtjv82o0evpld92j','run_mttvb1c0aaayzaro','Low tide, full pools','What the invented channels saw','Anemones, limpets and a mussel colony showed up as the water drew back.','<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Low tide, full pools</title>
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Newsreader:ital,opsz,wght@0,6..72,400;0,6..72,500;0,6..72,600;1,6..72,400&display=swap" rel="stylesheet" />
<style>
  :root {
    --paper: #fbfaf7;
    --ink: #17171a;
    --muted: #6b6b74;
    --rule: #e4e1d8;
    --accent: #b4432b;
    --accent-soft: #f6e9e4;
    --sans: ''Inter'', -apple-system, BlinkMacSystemFont, ''Segoe UI'', sans-serif;
    --serif: ''Newsreader'', ''Iowan Old Style'', Georgia, ''Times New Roman'', serif;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: var(--paper);
    color: var(--ink);
    font-family: var(--serif);
    font-size: 18px;
    line-height: 1.62;
    -webkit-font-smoothing: antialiased;
  }
  .page { max-width: 780px; margin: 0 auto; padding: 64px 28px 96px; }
  header.masthead { border-bottom: 1px solid var(--rule); padding-bottom: 28px; margin-bottom: 36px; }
  .kicker {
    font-family: var(--sans); font-size: 12px; letter-spacing: .14em; text-transform: uppercase;
    color: var(--accent); font-weight: 600; margin: 0 0 14px;
  }
  h1 { font-size: clamp(32px, 5vw, 46px); line-height: 1.12; font-weight: 600; margin: 0 0 12px; letter-spacing: -0.01em; }
  .subtitle { font-size: 20px; color: var(--muted); margin: 0 0 22px; font-style: italic; }
  .dateline { font-family: var(--sans); font-size: 13px; color: var(--muted); display: flex; flex-wrap: wrap; gap: 6px 18px; }
  .dateline span { white-space: nowrap; }
  .summary {
    background: #fff; border: 1px solid var(--rule); border-left: 3px solid var(--accent);
    padding: 20px 24px; border-radius: 4px; margin: 0 0 28px; font-size: 19px;
  }
  .summary p { margin: 0; }
  .themes { list-style: none; display: flex; flex-wrap: wrap; gap: 8px; padding: 0; margin: 0 0 32px; }
  .themes li {
    font-family: var(--sans); font-size: 12.5px; font-weight: 500; color: var(--muted);
    border: 1px solid var(--rule); border-radius: 999px; padding: 5px 12px; background: #fff;
  }
  nav.toc { font-family: var(--sans); font-size: 13.5px; border-top: 1px solid var(--rule); border-bottom: 1px solid var(--rule); padding: 16px 0; margin: 0 0 40px; }
  nav.toc ol { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 8px 22px; }
  nav.toc a { color: var(--muted); text-decoration: none; }
  nav.toc a:hover { color: var(--accent); }
  h2 { font-size: 25px; font-weight: 600; margin: 44px 0 14px; letter-spacing: -0.005em; scroll-margin-top: 24px; }
  section { scroll-margin-top: 24px; }
  p { margin: 0 0 16px; }
  ul, ol { margin: 0 0 18px; padding-left: 22px; }
  li { margin-bottom: 8px; }
  a { color: var(--accent); text-underline-offset: 2px; }
  code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: .88em; background: #f1eee6; padding: 1px 5px; border-radius: 3px; }
  figure.quote { margin: 22px 0; padding: 4px 0 4px 22px; border-left: 2px solid var(--rule); }
  figure.quote blockquote { margin: 0 0 8px; font-style: italic; font-size: 19px; }
  figure.quote cite { font-family: var(--sans); font-size: 12.5px; font-style: normal; color: var(--muted); }
  figure.quote cite a { color: var(--muted); }
  aside.callout { background: var(--accent-soft); border-radius: 4px; padding: 16px 20px; margin: 22px 0; }
  aside.callout p { margin: 0; font-size: 17px; }
  aside.callout .callout-title { font-family: var(--sans); font-size: 11.5px; letter-spacing: .12em; text-transform: uppercase; font-weight: 600; color: var(--accent); margin-bottom: 6px; }
  ol.notable, ol.sources { font-family: var(--sans); font-size: 14px; padding-left: 20px; }
  ol.notable li, ol.sources li { margin-bottom: 14px; }
  .why { display: block; color: var(--ink); font-family: var(--serif); font-size: 17px; margin: 2px 0; }
  .meta { color: var(--muted); font-size: 12.5px; }
  .excerpt { color: var(--muted); font-family: var(--serif); font-size: 15.5px; margin: 4px 0 0; }
  footer.colophon { margin-top: 64px; padding-top: 22px; border-top: 1px solid var(--rule); font-family: var(--sans); font-size: 12.5px; color: var(--muted); }
  footer.colophon dl { display: grid; grid-template-columns: max-content 1fr; gap: 6px 18px; margin: 0; }
  footer.colophon dt { font-weight: 600; color: var(--ink); }
  footer.colophon dd { margin: 0; }
  @media print {
    body { background: #fff; font-size: 11.5pt; }
    .page { padding: 0; max-width: none; }
    nav.toc { display: none; }
    a { color: inherit; text-decoration: none; }
  }
</style>
</head>
<body>
<article class="page">
  <header class="masthead">
    <p class="kicker">Night trains · digestgram</p>
    <h1>Low tide, full pools</h1>
    <p class="subtitle">What the invented channels saw</p>
    <div class="dateline">
      <span>2026-09-02 09:00 UTC → 2026-09-09 09:00 UTC</span>
      <span>4 channels</span>
      <span>12 posts in digest</span>
      <span>depth 2</span>
    </div>
  </header>

  <div class="summary"><p>Anemones, limpets and a mussel colony showed up as the water drew back.</p></div>
  <ul class="themes"><li>tides</li><li>shore life</li></ul>
  <nav class="toc"><ol><li><a href="#what-happened">What happened</a></li></ol></nav>

  <section id="what-happened">
<h2>What happened</h2>
<p>An anemone ledge was <strong>uncovered</strong>.</p>
<figure class="quote"><blockquote>Up by a third since spring.</blockquote><cite><a href="https://t.me/pool_watch/496" target="_blank" rel="noopener noreferrer">pool watch</a> · 2026-09-06 09:00 UTC</cite></figure>
</section>
  <section id="notable">
<h2>Worth opening</h2>
<ol class="notable"><li><a href="https://t.me/pool_watch/496" target="_blank" rel="noopener noreferrer">pool watch</a>
            <span class="why">The first count.</span>
            <span class="meta">2026-09-06 09:00 UTC · 372 views</span></li></ol>
</section>
  <section id="sources">
<h2>Sources</h2>
<ol class="sources"><li><a href="https://t.me/pool_watch/496" target="_blank" rel="noopener noreferrer">pool watch</a>
            <span class="meta">2026-09-06 09:00 UTC · 372 views</span>
            <p class="excerpt">سجل مقياس المد في الميناء انخفاضاً غير معتاد هذا الصباح وظهرت الصخور المغطاة بالمحار</p></li></ol>
</section>

  <footer class="colophon">
    <dl>
      <dt>Topic</dt><dd>Life on harbour walls</dd>
      <dt>Funnel</dt><dd>37 posts read → 12 in digest</dd>
      <dt>Models</dt><dd>invented/writer · invented/filter · invented/jev</dd>
      <dt>Cost</dt><dd>$0.00140</dd>
      <dt>Generated</dt><dd>2026-09-09 09:00 UTC</dd>
    </dl>
  </footer>
</article>
</body>
</html>','{"title":"Low tide, full pools","subtitle":"What the invented channels saw","summary":"Anemones, limpets and a mussel colony showed up as the water drew back.","themes":["tides","shore life"],"sections":[{"id":"what_happened","heading":"What happened","blocks":[{"type":"paragraph","text":"An anemone ledge was **uncovered**."},{"type":"quote","text":"Up by a third since spring.","postId":"-1008000001:496"}]}],"notable":[{"postId":"-1008000001:496","why":"The first count."}]}','{"projectName":"Night trains","topicStatement":"Life on harbour walls","windowFrom":"2026-09-02 09:00 UTC","windowTo":"2026-09-09 09:00 UTC","channelsCount":4,"postsConsidered":37,"postsInDigest":12,"models":{"writer":"invented/writer","filter":"invented/filter","jev":"invented/jev"},"costUsd":0.0014000000000000002,"generatedAt":"2026-09-09 09:00 UTC","depth":2,"appVersion":"0.4.0"}','2026-09-09T09:00:21.000Z','ana_mttvbeg84wosjuoy');
INSERT INTO collections (rowid,id,project_id,status,snapshot,created_at,name,read_ended) VALUES (1,'col_mtlanxc0egok6rb7','prj_mtjt2ww00ty3f64o','finished','{"version":1,"walkTopic":{"topicStatement":{"origin":"recorded","recorded":"Life in rock pools at low tide"},"coverage":{"origin":"recorded","recorded":["Tides","Shore animals"]},"filterRules":{"origin":"recorded","recorded":["Drop posts that sell something"]}},"seeds":{"origin":"recorded","recorded":[{"tgId":"-1008000001","username":"pool_watch","title":"pool watch","participants":411}]},"window":{"hours":{"origin":"recorded","recorded":168},"sinceUnix":{"origin":"recorded","recorded":1787821200}},"walk":{"depth":{"origin":"recorded","recorded":2},"postsPerChannel":{"origin":"recorded","recorded":100},"maxSimilarPerChannel":{"origin":"recorded","recorded":10},"maxChannelsTotal":{"origin":"recorded","recorded":40}},"joinCap":{"origin":"recorded","recorded":40},"gate":{"expandMinKeptPosts":{"origin":"recorded","recorded":2},"expandMinChannelScore":{"origin":"recorded","recorded":0.35},"gateSamplePosts":{"origin":"recorded","recorded":30}}}','2026-09-03T09:00:00.000Z',NULL,'{"origin":"reconstructed","reconstructed":"2026-09-03T09:00:15.000Z","from":"the run''s first event after its walk"}');
INSERT INTO collections (rowid,id,project_id,status,snapshot,created_at,name,read_ended) VALUES (2,'col_mtmq3s003k0frlpj','prj_mtjt2ww00ty3f64o','finished','{"version":1,"walkTopic":{"topicStatement":{"origin":"recorded","recorded":"Life in rock pools at low tide"},"coverage":{"origin":"recorded","recorded":["Tides","Shore animals"]},"filterRules":{"origin":"recorded","recorded":["Drop posts that sell something"]}},"seeds":{"origin":"recorded","recorded":[{"tgId":"-1008000001","username":"pool_watch","title":"pool watch","participants":411}]},"window":{"hours":{"origin":"recorded","recorded":168},"sinceUnix":{"origin":"recorded","recorded":1787907600}},"walk":{"depth":{"origin":"recorded","recorded":2},"postsPerChannel":{"origin":"recorded","recorded":100},"maxSimilarPerChannel":{"origin":"recorded","recorded":10},"maxChannelsTotal":{"origin":"recorded","recorded":40}},"joinCap":{"origin":"recorded","recorded":40},"gate":{"expandMinKeptPosts":{"origin":"recorded","recorded":2},"expandMinChannelScore":{"origin":"recorded","recorded":0.35},"gateSamplePosts":{"origin":"recorded","recorded":30}}}','2026-09-04T09:00:00.000Z',NULL,'{"origin":"reconstructed","reconstructed":"2026-09-04T09:00:11.000Z","from":"the run''s first event after its walk"}');
INSERT INTO collections (rowid,id,project_id,status,snapshot,created_at,name,read_ended) VALUES (3,'col_mto5jmo0hb9enlkl','prj_mtjt2ww00ty3f64o','finished','{"version":1,"walkTopic":{"topicStatement":{"origin":"recorded","recorded":"Life in rock pools at low tide"},"coverage":{"origin":"recorded","recorded":["Tides","Shore animals"]},"filterRules":{"origin":"recorded","recorded":["Drop posts that sell something"]}},"seeds":{"origin":"recorded","recorded":[{"tgId":"-1008000001","username":"pool_watch","title":"pool watch","participants":411}]},"window":{"hours":{"origin":"recorded","recorded":168},"sinceUnix":{"origin":"recorded","recorded":1787994000}},"walk":{"depth":{"origin":"recorded","recorded":2},"postsPerChannel":{"origin":"recorded","recorded":100},"maxSimilarPerChannel":{"origin":"recorded","recorded":10},"maxChannelsTotal":{"origin":"recorded","recorded":40}},"joinCap":{"origin":"recorded","recorded":40},"gate":{"expandMinKeptPosts":{"origin":"recorded","recorded":2},"expandMinChannelScore":{"origin":"recorded","recorded":0.35},"gateSamplePosts":{"origin":"recorded","recorded":30}}}','2026-09-05T09:00:00.000Z',NULL,'{"origin":"reconstructed","reconstructed":"2026-09-05T09:00:15.000Z","from":"the run''s first event after its walk"}');
INSERT INTO collections (rowid,id,project_id,status,snapshot,created_at,name,read_ended) VALUES (4,'col_mtpkzhc0wpktjyfd','prj_mtjt2ww00ty3f64o','finished','{"version":1,"walkTopic":{"topicStatement":{"origin":"recorded","recorded":"Life in rock pools at low tide"},"coverage":{"origin":"recorded","recorded":["Tides","Shore animals"]},"filterRules":{"origin":"recorded","recorded":["Drop posts that sell something"]}},"seeds":{"origin":"recorded","recorded":[{"tgId":"-1008000001","username":"pool_watch","title":"pool watch","participants":411}]},"window":{"hours":{"origin":"recorded","recorded":168},"sinceUnix":{"origin":"recorded","recorded":1788080400}},"walk":{"depth":{"origin":"recorded","recorded":2},"postsPerChannel":{"origin":"recorded","recorded":100},"maxSimilarPerChannel":{"origin":"recorded","recorded":10},"maxChannelsTotal":{"origin":"recorded","recorded":40}},"joinCap":{"origin":"recorded","recorded":40},"gate":{"expandMinKeptPosts":{"origin":"recorded","recorded":2},"expandMinChannelScore":{"origin":"recorded","recorded":0.35},"gateSamplePosts":{"origin":"recorded","recorded":30}}}','2026-09-06T09:00:00.000Z',NULL,'{"origin":"reconstructed","reconstructed":"2026-09-06T09:00:15.000Z","from":"the run''s first event after its walk"}');
INSERT INTO collections (rowid,id,project_id,status,snapshot,created_at,name,read_ended) VALUES (5,'col_mtr0fc00jg4g278k','prj_mtjv82o0evpld92j','incomplete','{"version":1,"walkTopic":{"topicStatement":{"origin":"recorded","recorded":"Life on harbour walls"},"coverage":{"origin":"recorded","recorded":["Tides","Shore animals"]},"filterRules":{"origin":"recorded","recorded":["Drop posts that sell something"]}},"seeds":{"origin":"recorded","recorded":[{"tgId":"-1008000001","username":"pool_watch","title":"pool watch","participants":411}]},"window":{"hours":{"origin":"recorded","recorded":168},"sinceUnix":{"origin":"recorded","recorded":1788166800}},"walk":{"depth":{"origin":"recorded","recorded":2},"postsPerChannel":{"origin":"recorded","recorded":100},"maxSimilarPerChannel":{"origin":"recorded","recorded":10},"maxChannelsTotal":{"origin":"recorded","recorded":40}},"joinCap":{"origin":"recorded","recorded":40},"gate":{"expandMinKeptPosts":{"origin":"recorded","recorded":2},"expandMinChannelScore":{"origin":"recorded","recorded":0.35},"gateSamplePosts":{"origin":"recorded","recorded":30}}}','2026-09-07T09:00:00.000Z',NULL,'{"origin":"reconstructed","reconstructed":"2026-09-07T09:00:06.000Z","from":"the run''s first event after its walk"}');
INSERT INTO collections (rowid,id,project_id,status,snapshot,created_at,name,read_ended) VALUES (6,'col_mtsfv6o0p21u0gc1','prj_mtsdq0w0r069vjv7','incomplete','{"version":1,"walkTopic":{"topicStatement":{"origin":"recorded","recorded":"Nothing"},"coverage":{"origin":"recorded","recorded":["Tides","Shore animals"]},"filterRules":{"origin":"recorded","recorded":["Drop posts that sell something"]}},"seeds":{"origin":"recorded","recorded":[{"tgId":"-1008000099","username":"nobody_here","title":"nobody here","participants":411}]},"window":{"hours":{"origin":"recorded","recorded":168},"sinceUnix":{"origin":"recorded","recorded":1788253200}},"walk":{"depth":{"origin":"recorded","recorded":2},"postsPerChannel":{"origin":"recorded","recorded":100},"maxSimilarPerChannel":{"origin":"recorded","recorded":10},"maxChannelsTotal":{"origin":"recorded","recorded":40}},"joinCap":{"origin":"recorded","recorded":40},"gate":{"expandMinKeptPosts":{"origin":"recorded","recorded":2},"expandMinChannelScore":{"origin":"recorded","recorded":0.35},"gateSamplePosts":{"origin":"recorded","recorded":30}}}','2026-09-08T09:00:00.000Z',NULL,'{"origin":"reconstructed","reconstructed":"2026-09-08T09:00:01.000Z","from":"the run''s first event after its walk"}');
INSERT INTO collections (rowid,id,project_id,status,snapshot,created_at,name,read_ended) VALUES (7,'col_mttvb1c0f9hqfsxf','prj_mtjv82o0evpld92j','finished','{"version":1,"walkTopic":{"topicStatement":{"origin":"recorded","recorded":"Life on harbour walls"},"coverage":{"origin":"recorded","recorded":["Tides","Shore animals"]},"filterRules":{"origin":"recorded","recorded":["Drop posts that sell something"]}},"seeds":{"origin":"recorded","recorded":[{"tgId":"-1008000001","username":"pool_watch","title":"pool watch","participants":411}]},"window":{"hours":{"origin":"recorded","recorded":168},"sinceUnix":{"origin":"recorded","recorded":1788339600}},"walk":{"depth":{"origin":"recorded","recorded":2},"postsPerChannel":{"origin":"recorded","recorded":100},"maxSimilarPerChannel":{"origin":"recorded","recorded":10},"maxChannelsTotal":{"origin":"recorded","recorded":40}},"joinCap":{"origin":"recorded","recorded":40},"gate":{"expandMinKeptPosts":{"origin":"recorded","recorded":2},"expandMinChannelScore":{"origin":"recorded","recorded":0.35},"gateSamplePosts":{"origin":"recorded","recorded":30}}}','2026-09-09T09:00:00.000Z',NULL,'{"origin":"reconstructed","reconstructed":"2026-09-09T09:00:15.000Z","from":"the run''s first event after its walk"}');
INSERT INTO collection_channels (rowid,collection_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (1,'col_mtlanxc0egok6rb7','-1008000001','pool_watch','pool watch','Invented notes of pool watch.',411,0,NULL,'expanded',0.728,NULL,'{"postsFetched":13,"postsAfterPrefilter":8,"postsAfterJev":5,"meanRelevance":0.6625,"meanSignal":0.6541666666666667,"keptRatio":0.38461538461538464}');
INSERT INTO collection_channels (rowid,collection_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (2,'col_mtlanxc0egok6rb7','-1008000002','tide_notes','tide notes','Invented notes of tide notes.',522,1,'-1008000001','expanded',0.705,NULL,'{"postsFetched":13,"postsAfterPrefilter":11,"postsAfterJev":8,"meanRelevance":0.6727272727272727,"meanSignal":0.5636363636363637,"keptRatio":0.6153846153846154}');
INSERT INTO collection_channels (rowid,collection_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (3,'col_mtlanxc0egok6rb7','-1008000004','quiet_cove','quiet cove','Invented notes of quiet cove.',744,1,'-1008000001','gated_out',0.19,'only 0 surviving post(s), needs 2','{"postsFetched":3,"postsAfterPrefilter":1,"postsAfterJev":0,"meanRelevance":0.22,"meanSignal":0.26666666666666666,"keptRatio":0}');
INSERT INTO collection_channels (rowid,collection_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (4,'col_mtlanxc0egok6rb7','7301','shore_diary','shore diary','Invented notes of shore diary.',411,2,'-1008000002','fetched',0.481,NULL,'{"postsFetched":8,"postsAfterPrefilter":6,"postsAfterJev":2,"meanRelevance":0.56,"meanSignal":0.3361111111111111,"keptRatio":0.25}');
INSERT INTO collection_channels (rowid,collection_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (5,'col_mtmq3s003k0frlpj','-1008000001','pool_watch','pool watch','Invented notes of pool watch.',411,0,NULL,'expanded',0.728,NULL,'{"postsFetched":13,"postsAfterPrefilter":8,"postsAfterJev":5,"meanRelevance":0.6625,"meanSignal":0.6541666666666667,"keptRatio":0.38461538461538464}');
INSERT INTO collection_channels (rowid,collection_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (6,'col_mtmq3s003k0frlpj','-1008000002','tide_notes','tide notes','Invented notes of tide notes.',522,1,'-1008000001','gated_out',0.111,'only 1 surviving post(s), needs 2','{"postsFetched":13,"postsAfterPrefilter":11,"postsAfterJev":1,"meanRelevance":0.08363636363636363,"meanSignal":0.06363636363636363,"keptRatio":0.07692307692307693}');
INSERT INTO collection_channels (rowid,collection_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (7,'col_mtmq3s003k0frlpj','-1008000004','quiet_cove','quiet cove','Invented notes of quiet cove.',744,1,'-1008000001','gated_out',0.19,'only 0 surviving post(s), needs 2','{"postsFetched":3,"postsAfterPrefilter":1,"postsAfterJev":0,"meanRelevance":0.22,"meanSignal":0.26666666666666666,"keptRatio":0}');
INSERT INTO collection_channels (rowid,collection_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (8,'col_mto5jmo0hb9enlkl','-1008000001','pool_watch','pool watch','Invented notes of pool watch.',411,0,NULL,'expanded',0.728,NULL,'{"postsFetched":13,"postsAfterPrefilter":8,"postsAfterJev":5,"meanRelevance":0.6625,"meanSignal":0.6541666666666667,"keptRatio":0.38461538461538464}');
INSERT INTO collection_channels (rowid,collection_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (9,'col_mto5jmo0hb9enlkl','-1008000002','tide_notes','tide notes','Invented notes of tide notes.',522,1,'-1008000001','expanded',0.705,NULL,'{"postsFetched":13,"postsAfterPrefilter":11,"postsAfterJev":8,"meanRelevance":0.6727272727272727,"meanSignal":0.5636363636363637,"keptRatio":0.6153846153846154}');
INSERT INTO collection_channels (rowid,collection_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (10,'col_mto5jmo0hb9enlkl','-1008000004','quiet_cove','quiet cove','Invented notes of quiet cove.',744,1,'-1008000001','gated_out',0.19,'only 0 surviving post(s), needs 2','{"postsFetched":3,"postsAfterPrefilter":1,"postsAfterJev":0,"meanRelevance":0.22,"meanSignal":0.26666666666666666,"keptRatio":0}');
INSERT INTO collection_channels (rowid,collection_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (11,'col_mto5jmo0hb9enlkl','7301','shore_diary','shore diary','Invented notes of shore diary.',411,2,'-1008000002','fetched',0.481,NULL,'{"postsFetched":8,"postsAfterPrefilter":6,"postsAfterJev":2,"meanRelevance":0.56,"meanSignal":0.3361111111111111,"keptRatio":0.25}');
INSERT INTO collection_channels (rowid,collection_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (12,'col_mtpkzhc0wpktjyfd','-1008000001','pool_watch','pool watch','Invented notes of pool watch.',411,0,NULL,'expanded',0.728,NULL,'{"postsFetched":13,"postsAfterPrefilter":8,"postsAfterJev":5,"meanRelevance":0.6625,"meanSignal":0.6541666666666667,"keptRatio":0.38461538461538464}');
INSERT INTO collection_channels (rowid,collection_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (13,'col_mtpkzhc0wpktjyfd','-1008000002','tide_notes','tide notes','Invented notes of tide notes.',522,1,'-1008000001','expanded',0.705,NULL,'{"postsFetched":13,"postsAfterPrefilter":11,"postsAfterJev":8,"meanRelevance":0.6727272727272727,"meanSignal":0.5636363636363637,"keptRatio":0.6153846153846154}');
INSERT INTO collection_channels (rowid,collection_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (14,'col_mtpkzhc0wpktjyfd','-1008000004','quiet_cove','quiet cove','Invented notes of quiet cove.',744,1,'-1008000001','gated_out',0.19,'only 0 surviving post(s), needs 2','{"postsFetched":3,"postsAfterPrefilter":1,"postsAfterJev":0,"meanRelevance":0.22,"meanSignal":0.26666666666666666,"keptRatio":0}');
INSERT INTO collection_channels (rowid,collection_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (15,'col_mtpkzhc0wpktjyfd','7301','shore_diary','shore diary','Invented notes of shore diary.',411,2,'-1008000002','fetched',0.481,NULL,'{"postsFetched":8,"postsAfterPrefilter":6,"postsAfterJev":2,"meanRelevance":0.56,"meanSignal":0.3361111111111111,"keptRatio":0.25}');
INSERT INTO collection_channels (rowid,collection_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (16,'col_mtr0fc00jg4g278k','-1008000001','pool_watch','pool watch','Invented notes of pool watch.',411,0,NULL,'expanded',0.728,NULL,'{"postsFetched":13,"postsAfterPrefilter":8,"postsAfterJev":5,"meanRelevance":0.6625,"meanSignal":0.6541666666666667,"keptRatio":0.38461538461538464}');
INSERT INTO collection_channels (rowid,collection_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (17,'col_mtr0fc00jg4g278k','-1008000002','tide_notes','tide notes','Invented notes of tide notes.',522,1,'-1008000001','fetched',NULL,NULL,'{"postsFetched":13,"postsAfterPrefilter":11,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0}');
INSERT INTO collection_channels (rowid,collection_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (18,'col_mtr0fc00jg4g278k','-1008000004','quiet_cove','quiet cove','Invented notes of quiet cove.',744,1,'-1008000001','queued',NULL,NULL,'{"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0}');
INSERT INTO collection_channels (rowid,collection_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (19,'col_mttvb1c0f9hqfsxf','-1008000001','pool_watch','pool watch','Invented notes of pool watch.',411,0,NULL,'expanded',0.728,NULL,'{"postsFetched":13,"postsAfterPrefilter":8,"postsAfterJev":5,"meanRelevance":0.6625,"meanSignal":0.6541666666666667,"keptRatio":0.38461538461538464}');
INSERT INTO collection_channels (rowid,collection_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (20,'col_mttvb1c0f9hqfsxf','-1008000002','tide_notes','tide notes','Invented notes of tide notes.',522,1,'-1008000001','expanded',0.705,NULL,'{"postsFetched":13,"postsAfterPrefilter":11,"postsAfterJev":8,"meanRelevance":0.6727272727272727,"meanSignal":0.5636363636363637,"keptRatio":0.6153846153846154}');
INSERT INTO collection_channels (rowid,collection_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (21,'col_mttvb1c0f9hqfsxf','-1008000004','quiet_cove','quiet cove','Invented notes of quiet cove.',744,1,'-1008000001','gated_out',0.19,'only 0 surviving post(s), needs 2','{"postsFetched":3,"postsAfterPrefilter":1,"postsAfterJev":0,"meanRelevance":0.22,"meanSignal":0.26666666666666666,"keptRatio":0}');
INSERT INTO collection_channels (rowid,collection_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (22,'col_mttvb1c0f9hqfsxf','7301','shore_diary','shore diary','Invented notes of shore diary.',411,2,'-1008000002','fetched',0.481,NULL,'{"postsFetched":8,"postsAfterPrefilter":6,"postsAfterJev":2,"meanRelevance":0.56,"meanSignal":0.3361111111111111,"keptRatio":0.25}');
INSERT INTO collection_edges (rowid,collection_id,from_tg_id,to_tg_id) VALUES (1,'col_mtlanxc0egok6rb7','-1008000001','-1008000002');
INSERT INTO collection_edges (rowid,collection_id,from_tg_id,to_tg_id) VALUES (2,'col_mtlanxc0egok6rb7','-1008000001','-1008000004');
INSERT INTO collection_edges (rowid,collection_id,from_tg_id,to_tg_id) VALUES (3,'col_mtlanxc0egok6rb7','-1008000002','7301');
INSERT INTO collection_edges (rowid,collection_id,from_tg_id,to_tg_id) VALUES (4,'col_mtmq3s003k0frlpj','-1008000001','-1008000002');
INSERT INTO collection_edges (rowid,collection_id,from_tg_id,to_tg_id) VALUES (5,'col_mtmq3s003k0frlpj','-1008000001','-1008000004');
INSERT INTO collection_edges (rowid,collection_id,from_tg_id,to_tg_id) VALUES (6,'col_mto5jmo0hb9enlkl','-1008000001','-1008000002');
INSERT INTO collection_edges (rowid,collection_id,from_tg_id,to_tg_id) VALUES (7,'col_mto5jmo0hb9enlkl','-1008000001','-1008000004');
INSERT INTO collection_edges (rowid,collection_id,from_tg_id,to_tg_id) VALUES (8,'col_mto5jmo0hb9enlkl','-1008000002','7301');
INSERT INTO collection_edges (rowid,collection_id,from_tg_id,to_tg_id) VALUES (9,'col_mtpkzhc0wpktjyfd','-1008000001','-1008000002');
INSERT INTO collection_edges (rowid,collection_id,from_tg_id,to_tg_id) VALUES (10,'col_mtpkzhc0wpktjyfd','-1008000001','-1008000004');
INSERT INTO collection_edges (rowid,collection_id,from_tg_id,to_tg_id) VALUES (11,'col_mtpkzhc0wpktjyfd','-1008000002','7301');
INSERT INTO collection_edges (rowid,collection_id,from_tg_id,to_tg_id) VALUES (12,'col_mtr0fc00jg4g278k','-1008000001','-1008000002');
INSERT INTO collection_edges (rowid,collection_id,from_tg_id,to_tg_id) VALUES (13,'col_mtr0fc00jg4g278k','-1008000001','-1008000004');
INSERT INTO collection_edges (rowid,collection_id,from_tg_id,to_tg_id) VALUES (14,'col_mttvb1c0f9hqfsxf','-1008000001','-1008000002');
INSERT INTO collection_edges (rowid,collection_id,from_tg_id,to_tg_id) VALUES (15,'col_mttvb1c0f9hqfsxf','-1008000001','-1008000004');
INSERT INTO collection_edges (rowid,collection_id,from_tg_id,to_tg_id) VALUES (16,'col_mttvb1c0f9hqfsxf','-1008000002','7301');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (1,1,'col_mtlanxc0egok6rb7','-1008000001',500,1788181200,'The lowest spring tide of the year uncovered a ledge of anemones below the harbour wall',400,0,0,1,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (2,2,'col_mtlanxc0egok6rb7','-1008000001',499,1788177600,'امروز آب دریا به پایین‌ترین اندازه رسید و حوضچه‌های سنگی کنار موج‌شکن پر از خرچنگ بود 🦀',393,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (3,3,'col_mtlanxc0egok6rb7','-1008000001',498,1788174000,'Во время отлива на камнях у маяка нашли колонию мидий, которой ещё весной здесь не было',386,2,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (4,4,'col_mtlanxc0egok6rb7','-1008000001',497,1788170400,'La marea bajó más de lo habitual y aparecieron pozas llenas de anémonas y cangrejos ermitaños',379,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (5,5,'col_mtlanxc0egok6rb7','-1008000001',496,1788166800,'سجل مقياس المد في الميناء انخفاضاً غير معتاد هذا الصباح وظهرت الصخور المغطاة بالمحار',372,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (6,6,'col_mtlanxc0egok6rb7','-1008000001',495,1788163200,'',365,2,0,1,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (7,7,'col_mtlanxc0egok6rb7','-1008000001',494,1788159600,'Morning',358,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (8,8,'col_mtlanxc0egok6rb7','-1008000001',493,1788156000,'🌊🦀🐚',351,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (9,9,'col_mtlanxc0egok6rb7','-1008000001',492,1788152400,'https://example.org/tides/monday',344,2,0,0,'["https://example.org/tides/monday"]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (10,10,'col_mtlanxc0egok6rb7','-1008000001',491,1788148800,'Giveaway! Subscribe to our channel and win a new pair of waterproof boots today',337,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (11,11,'col_mtlanxc0egok6rb7','-1008000001',490,1788145200,'Somebody posted a very odd story about the pier that the model would rather not judge',330,1,0,1,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (12,12,'col_mtlanxc0egok6rb7','-1008000001',489,1788141600,'I still think rock pools are the best thing about winter walks, whatever anybody says',323,2,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (13,13,'col_mtlanxc0egok6rb7','-1008000001',488,1788138000,'Completely unrelated: the football results of the village league from last Saturday',316,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (14,14,'col_mtlanxc0egok6rb7','-1008000002',500,1788181200,'Our count of limpets on the north ledge is up by a third since the spring survey 📈',400,0,0,1,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (15,15,'col_mtlanxc0egok6rb7','-1008000002',499,1788177600,'پژوهشگران می‌گویند شمار شقایق‌های دریایی در این ساحل نسبت به پارسال دو برابر شده است',393,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (16,16,'col_mtlanxc0egok6rb7','-1008000002',498,1788174000,'Морской еж вернулся в бухту: за неделю насчитали сорок особей у старого причала',386,2,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (17,17,'col_mtlanxc0egok6rb7','-1008000002',497,1788170400,'Un informe explica por qué las lapas crecen más despacio en la zona norte del puerto',379,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (18,18,'col_mtlanxc0egok6rb7','-1008000002',496,1788166800,'كشف الباحثون عن نوع من قنافذ البحر لم يسجل على هذا الساحل منذ سنوات 🌊',372,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (19,19,'col_mtlanxc0egok6rb7','-1008000002',495,1788163200,'Під час відпливу біля хвилеріза з’явилися заводі з крабами та морськими анемонами',365,2,0,1,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (20,20,'col_mtlanxc0egok6rb7','-1008000002',494,1788159600,'Gelgit sırasında dalgakıran yanındaki kayalıklarda yeni bir midye kümesi görüldü',358,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (21,21,'col_mtlanxc0egok6rb7','-1008000002',493,1788156000,'The lowest spring tide of the year uncovered a ledge of anemones below the old harbour wall',351,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (22,22,'col_mtlanxc0egok6rb7','-1008000002',492,1788152400,'Our count of limpets on the north ledge is up by a third since the spring survey 📈',344,2,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (23,23,'col_mtlanxc0egok6rb7','-1008000002',491,1788148800,'Buy our handmade tide tables, printed on heavy paper and shipped to your door this week',337,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (24,24,'col_mtlanxc0egok6rb7','-1008000002',490,1788145200,'Forwarded from a neighbour: two seals rested on the rocks next to the lifeboat slip',90,1,1,1,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (25,25,'col_mtlanxc0egok6rb7','-1008000002',489,1788141600,'Странная история о причале, о которой модель предпочитает ничего не говорить вообще',323,2,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (26,26,'col_mtlanxc0egok6rb7','-1008000002',488,1788138000,'Сегодня мы просто гуляли по берегу и смотрели на волны, ничего особенного не заметили',316,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (27,27,'col_mtlanxc0egok6rb7','-1008000004',500,1788181200,'Completely unrelated: the football results of the village league from last Saturday',400,0,0,1,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (28,28,'col_mtlanxc0egok6rb7','-1008000004',499,1788177600,'Сегодня мы просто гуляли по берегу и смотрели на волны, ничего особенного не заметили',393,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (29,29,'col_mtlanxc0egok6rb7','-1008000004',498,1788174000,'صور جميلة من رحلة الأمس إلى الشاطئ مع الأصدقاء والعائلة والقهوة',386,2,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (30,30,'col_mtlanxc0egok6rb7','7301',500,1788181200,'Волонтери рахують молюсків на камінні: цього місяця їх помітно побільшало 🐚',400,0,0,1,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (31,31,'col_mtlanxc0egok6rb7','7301',499,1788177600,'Bu yıl kıyıdaki deniz kestanelerinin sayısı geçen yıla göre oldukça azaldı 🐡',393,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (32,32,'col_mtlanxc0egok6rb7','7301',498,1788174000,'El sábado habrá una caminata por la orilla, traed botas y muchas ganas de mirar piedras',386,2,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (33,33,'col_mtlanxc0egok6rb7','7301',497,1788170400,'صور جميلة من رحلة الأمس إلى الشاطئ مع الأصدقاء والعائلة والقهوة',379,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (34,34,'col_mtlanxc0egok6rb7','7301',496,1788166800,'به نظر من کناره‌های سنگی بندر در زمستان زیباتر است، هوا سرد ولی دلپذیر است',372,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (35,35,'col_mtlanxc0egok6rb7','7301',495,1788163200,'A long note on how shore crabs hide in the weed while the water drains from the pool',365,2,0,1,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (36,36,'col_mtlanxc0egok6rb7','7301',494,1788159600,'The meeting room has changed for this month, please look at the door before going in',358,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (37,37,'col_mtlanxc0egok6rb7','7301',493,1788156000,'Скидка и промокод на резиновые сапоги только сегодня, не пропустите свой шанс',351,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (38,38,'col_mtmq3s003k0frlpj','-1008000001',500,1788267600,'The lowest spring tide of the year uncovered a ledge of anemones below the harbour wall',400,0,0,1,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (39,39,'col_mtmq3s003k0frlpj','-1008000001',499,1788264000,'امروز آب دریا به پایین‌ترین اندازه رسید و حوضچه‌های سنگی کنار موج‌شکن پر از خرچنگ بود 🦀',393,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (40,40,'col_mtmq3s003k0frlpj','-1008000001',498,1788260400,'Во время отлива на камнях у маяка нашли колонию мидий, которой ещё весной здесь не было',386,2,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (41,41,'col_mtmq3s003k0frlpj','-1008000001',497,1788256800,'La marea bajó más de lo habitual y aparecieron pozas llenas de anémonas y cangrejos ermitaños',379,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (42,42,'col_mtmq3s003k0frlpj','-1008000001',496,1788253200,'سجل مقياس المد في الميناء انخفاضاً غير معتاد هذا الصباح وظهرت الصخور المغطاة بالمحار',372,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (43,43,'col_mtmq3s003k0frlpj','-1008000001',495,1788249600,'',365,2,0,1,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (44,44,'col_mtmq3s003k0frlpj','-1008000001',494,1788246000,'Morning',358,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (45,45,'col_mtmq3s003k0frlpj','-1008000001',493,1788242400,'🌊🦀🐚',351,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (46,46,'col_mtmq3s003k0frlpj','-1008000001',492,1788238800,'https://example.org/tides/monday',344,2,0,0,'["https://example.org/tides/monday"]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (47,47,'col_mtmq3s003k0frlpj','-1008000001',491,1788235200,'Giveaway! Subscribe to our channel and win a new pair of waterproof boots today',337,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (48,48,'col_mtmq3s003k0frlpj','-1008000001',490,1788231600,'Somebody posted a very odd story about the pier that the model would rather not judge',330,1,0,1,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (49,49,'col_mtmq3s003k0frlpj','-1008000001',489,1788228000,'I still think rock pools are the best thing about winter walks, whatever anybody says',323,2,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (50,50,'col_mtmq3s003k0frlpj','-1008000001',488,1788224400,'Completely unrelated: the football results of the village league from last Saturday',316,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (51,51,'col_mtmq3s003k0frlpj','-1008000002',500,1788267600,'Our count of limpets on the north ledge is up by a third since the spring survey 📈',400,0,0,1,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (52,52,'col_mtmq3s003k0frlpj','-1008000002',499,1788264000,'پژوهشگران می‌گویند شمار شقایق‌های دریایی در این ساحل نسبت به پارسال دو برابر شده است',393,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (53,53,'col_mtmq3s003k0frlpj','-1008000002',498,1788260400,'Морской еж вернулся в бухту: за неделю насчитали сорок особей у старого причала',386,2,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (54,54,'col_mtmq3s003k0frlpj','-1008000002',497,1788256800,'Un informe explica por qué las lapas crecen más despacio en la zona norte del puerto',379,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (55,55,'col_mtmq3s003k0frlpj','-1008000002',496,1788253200,'كشف الباحثون عن نوع من قنافذ البحر لم يسجل على هذا الساحل منذ سنوات 🌊',372,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (56,56,'col_mtmq3s003k0frlpj','-1008000002',495,1788249600,'Під час відпливу біля хвилеріза з’явилися заводі з крабами та морськими анемонами',365,2,0,1,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (57,57,'col_mtmq3s003k0frlpj','-1008000002',494,1788246000,'Gelgit sırasında dalgakıran yanındaki kayalıklarda yeni bir midye kümesi görüldü',358,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (58,58,'col_mtmq3s003k0frlpj','-1008000002',493,1788242400,'The lowest spring tide of the year uncovered a ledge of anemones below the old harbour wall',351,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (59,59,'col_mtmq3s003k0frlpj','-1008000002',492,1788238800,'Our count of limpets on the north ledge is up by a third since the spring survey 📈',344,2,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (60,60,'col_mtmq3s003k0frlpj','-1008000002',491,1788235200,'Buy our handmade tide tables, printed on heavy paper and shipped to your door this week',337,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (61,61,'col_mtmq3s003k0frlpj','-1008000002',490,1788231600,'Forwarded from a neighbour: two seals rested on the rocks next to the lifeboat slip',90,1,1,1,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (62,62,'col_mtmq3s003k0frlpj','-1008000002',489,1788228000,'Странная история о причале, о которой модель предпочитает ничего не говорить вообще',323,2,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (63,63,'col_mtmq3s003k0frlpj','-1008000002',488,1788224400,'Сегодня мы просто гуляли по берегу и смотрели на волны, ничего особенного не заметили',316,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (64,64,'col_mtmq3s003k0frlpj','-1008000004',500,1788267600,'Completely unrelated: the football results of the village league from last Saturday',400,0,0,1,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (65,65,'col_mtmq3s003k0frlpj','-1008000004',499,1788264000,'Сегодня мы просто гуляли по берегу и смотрели на волны, ничего особенного не заметили',393,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (66,66,'col_mtmq3s003k0frlpj','-1008000004',498,1788260400,'صور جميلة من رحلة الأمس إلى الشاطئ مع الأصدقاء والعائلة والقهوة',386,2,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (67,67,'col_mto5jmo0hb9enlkl','-1008000001',500,1788354000,'The lowest spring tide of the year uncovered a ledge of anemones below the harbour wall',400,0,0,1,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (68,68,'col_mto5jmo0hb9enlkl','-1008000001',499,1788350400,'امروز آب دریا به پایین‌ترین اندازه رسید و حوضچه‌های سنگی کنار موج‌شکن پر از خرچنگ بود 🦀',393,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (69,69,'col_mto5jmo0hb9enlkl','-1008000001',498,1788346800,'Во время отлива на камнях у маяка нашли колонию мидий, которой ещё весной здесь не было',386,2,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (70,70,'col_mto5jmo0hb9enlkl','-1008000001',497,1788343200,'La marea bajó más de lo habitual y aparecieron pozas llenas de anémonas y cangrejos ermitaños',379,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (71,71,'col_mto5jmo0hb9enlkl','-1008000001',496,1788339600,'سجل مقياس المد في الميناء انخفاضاً غير معتاد هذا الصباح وظهرت الصخور المغطاة بالمحار',372,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (72,72,'col_mto5jmo0hb9enlkl','-1008000001',495,1788336000,'',365,2,0,1,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (73,73,'col_mto5jmo0hb9enlkl','-1008000001',494,1788332400,'Morning',358,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (74,74,'col_mto5jmo0hb9enlkl','-1008000001',493,1788328800,'🌊🦀🐚',351,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (75,75,'col_mto5jmo0hb9enlkl','-1008000001',492,1788325200,'https://example.org/tides/monday',344,2,0,0,'["https://example.org/tides/monday"]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (76,76,'col_mto5jmo0hb9enlkl','-1008000001',491,1788321600,'Giveaway! Subscribe to our channel and win a new pair of waterproof boots today',337,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (77,77,'col_mto5jmo0hb9enlkl','-1008000001',490,1788318000,'Somebody posted a very odd story about the pier that the model would rather not judge',330,1,0,1,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (78,78,'col_mto5jmo0hb9enlkl','-1008000001',489,1788314400,'I still think rock pools are the best thing about winter walks, whatever anybody says',323,2,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (79,79,'col_mto5jmo0hb9enlkl','-1008000001',488,1788310800,'Completely unrelated: the football results of the village league from last Saturday',316,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (80,80,'col_mto5jmo0hb9enlkl','-1008000002',500,1788354000,'Our count of limpets on the north ledge is up by a third since the spring survey 📈',400,0,0,1,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (81,81,'col_mto5jmo0hb9enlkl','-1008000002',499,1788350400,'پژوهشگران می‌گویند شمار شقایق‌های دریایی در این ساحل نسبت به پارسال دو برابر شده است',393,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (82,82,'col_mto5jmo0hb9enlkl','-1008000002',498,1788346800,'Морской еж вернулся в бухту: за неделю насчитали сорок особей у старого причала',386,2,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (83,83,'col_mto5jmo0hb9enlkl','-1008000002',497,1788343200,'Un informe explica por qué las lapas crecen más despacio en la zona norte del puerto',379,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (84,84,'col_mto5jmo0hb9enlkl','-1008000002',496,1788339600,'كشف الباحثون عن نوع من قنافذ البحر لم يسجل على هذا الساحل منذ سنوات 🌊',372,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (85,85,'col_mto5jmo0hb9enlkl','-1008000002',495,1788336000,'Під час відпливу біля хвилеріза з’явилися заводі з крабами та морськими анемонами',365,2,0,1,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (86,86,'col_mto5jmo0hb9enlkl','-1008000002',494,1788332400,'Gelgit sırasında dalgakıran yanındaki kayalıklarda yeni bir midye kümesi görüldü',358,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (87,87,'col_mto5jmo0hb9enlkl','-1008000002',493,1788328800,'The lowest spring tide of the year uncovered a ledge of anemones below the old harbour wall',351,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (88,88,'col_mto5jmo0hb9enlkl','-1008000002',492,1788325200,'Our count of limpets on the north ledge is up by a third since the spring survey 📈',344,2,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (89,89,'col_mto5jmo0hb9enlkl','-1008000002',491,1788321600,'Buy our handmade tide tables, printed on heavy paper and shipped to your door this week',337,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (90,90,'col_mto5jmo0hb9enlkl','-1008000002',490,1788318000,'Forwarded from a neighbour: two seals rested on the rocks next to the lifeboat slip',90,1,1,1,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (91,91,'col_mto5jmo0hb9enlkl','-1008000002',489,1788314400,'Странная история о причале, о которой модель предпочитает ничего не говорить вообще',323,2,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (92,92,'col_mto5jmo0hb9enlkl','-1008000002',488,1788310800,'Сегодня мы просто гуляли по берегу и смотрели на волны, ничего особенного не заметили',316,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (93,93,'col_mto5jmo0hb9enlkl','-1008000004',500,1788354000,'Completely unrelated: the football results of the village league from last Saturday',400,0,0,1,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (94,94,'col_mto5jmo0hb9enlkl','-1008000004',499,1788350400,'Сегодня мы просто гуляли по берегу и смотрели на волны, ничего особенного не заметили',393,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (95,95,'col_mto5jmo0hb9enlkl','-1008000004',498,1788346800,'صور جميلة من رحلة الأمس إلى الشاطئ مع الأصدقاء والعائلة والقهوة',386,2,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (96,96,'col_mto5jmo0hb9enlkl','7301',500,1788354000,'Волонтери рахують молюсків на камінні: цього місяця їх помітно побільшало 🐚',400,0,0,1,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (97,97,'col_mto5jmo0hb9enlkl','7301',499,1788350400,'Bu yıl kıyıdaki deniz kestanelerinin sayısı geçen yıla göre oldukça azaldı 🐡',393,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (98,98,'col_mto5jmo0hb9enlkl','7301',498,1788346800,'El sábado habrá una caminata por la orilla, traed botas y muchas ganas de mirar piedras',386,2,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (99,99,'col_mto5jmo0hb9enlkl','7301',497,1788343200,'صور جميلة من رحلة الأمس إلى الشاطئ مع الأصدقاء والعائلة والقهوة',379,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (100,100,'col_mto5jmo0hb9enlkl','7301',496,1788339600,'به نظر من کناره‌های سنگی بندر در زمستان زیباتر است، هوا سرد ولی دلپذیر است',372,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (101,101,'col_mto5jmo0hb9enlkl','7301',495,1788336000,'A long note on how shore crabs hide in the weed while the water drains from the pool',365,2,0,1,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (102,102,'col_mto5jmo0hb9enlkl','7301',494,1788332400,'The meeting room has changed for this month, please look at the door before going in',358,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (103,103,'col_mto5jmo0hb9enlkl','7301',493,1788328800,'Скидка и промокод на резиновые сапоги только сегодня, не пропустите свой шанс',351,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (104,104,'col_mtpkzhc0wpktjyfd','-1008000001',500,1788440400,'The lowest spring tide of the year uncovered a ledge of anemones below the harbour wall',400,0,0,1,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (105,105,'col_mtpkzhc0wpktjyfd','-1008000001',499,1788436800,'امروز آب دریا به پایین‌ترین اندازه رسید و حوضچه‌های سنگی کنار موج‌شکن پر از خرچنگ بود 🦀',393,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (106,106,'col_mtpkzhc0wpktjyfd','-1008000001',498,1788433200,'Во время отлива на камнях у маяка нашли колонию мидий, которой ещё весной здесь не было',386,2,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (107,107,'col_mtpkzhc0wpktjyfd','-1008000001',497,1788429600,'La marea bajó más de lo habitual y aparecieron pozas llenas de anémonas y cangrejos ermitaños',379,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (108,108,'col_mtpkzhc0wpktjyfd','-1008000001',496,1788426000,'سجل مقياس المد في الميناء انخفاضاً غير معتاد هذا الصباح وظهرت الصخور المغطاة بالمحار',372,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (109,109,'col_mtpkzhc0wpktjyfd','-1008000001',495,1788422400,'',365,2,0,1,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (110,110,'col_mtpkzhc0wpktjyfd','-1008000001',494,1788418800,'Morning',358,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (111,111,'col_mtpkzhc0wpktjyfd','-1008000001',493,1788415200,'🌊🦀🐚',351,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (112,112,'col_mtpkzhc0wpktjyfd','-1008000001',492,1788411600,'https://example.org/tides/monday',344,2,0,0,'["https://example.org/tides/monday"]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (113,113,'col_mtpkzhc0wpktjyfd','-1008000001',491,1788408000,'Giveaway! Subscribe to our channel and win a new pair of waterproof boots today',337,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (114,114,'col_mtpkzhc0wpktjyfd','-1008000001',490,1788404400,'Somebody posted a very odd story about the pier that the model would rather not judge',330,1,0,1,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (115,115,'col_mtpkzhc0wpktjyfd','-1008000001',489,1788400800,'I still think rock pools are the best thing about winter walks, whatever anybody says',323,2,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (116,116,'col_mtpkzhc0wpktjyfd','-1008000001',488,1788397200,'Completely unrelated: the football results of the village league from last Saturday',316,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (117,117,'col_mtpkzhc0wpktjyfd','-1008000002',500,1788440400,'Our count of limpets on the north ledge is up by a third since the spring survey 📈',400,0,0,1,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (118,118,'col_mtpkzhc0wpktjyfd','-1008000002',499,1788436800,'پژوهشگران می‌گویند شمار شقایق‌های دریایی در این ساحل نسبت به پارسال دو برابر شده است',393,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (119,119,'col_mtpkzhc0wpktjyfd','-1008000002',498,1788433200,'Морской еж вернулся в бухту: за неделю насчитали сорок особей у старого причала',386,2,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (120,120,'col_mtpkzhc0wpktjyfd','-1008000002',497,1788429600,'Un informe explica por qué las lapas crecen más despacio en la zona norte del puerto',379,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (121,121,'col_mtpkzhc0wpktjyfd','-1008000002',496,1788426000,'كشف الباحثون عن نوع من قنافذ البحر لم يسجل على هذا الساحل منذ سنوات 🌊',372,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (122,122,'col_mtpkzhc0wpktjyfd','-1008000002',495,1788422400,'Під час відпливу біля хвилеріза з’явилися заводі з крабами та морськими анемонами',365,2,0,1,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (123,123,'col_mtpkzhc0wpktjyfd','-1008000002',494,1788418800,'Gelgit sırasında dalgakıran yanındaki kayalıklarda yeni bir midye kümesi görüldü',358,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (124,124,'col_mtpkzhc0wpktjyfd','-1008000002',493,1788415200,'The lowest spring tide of the year uncovered a ledge of anemones below the old harbour wall',351,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (125,125,'col_mtpkzhc0wpktjyfd','-1008000002',492,1788411600,'Our count of limpets on the north ledge is up by a third since the spring survey 📈',344,2,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (126,126,'col_mtpkzhc0wpktjyfd','-1008000002',491,1788408000,'Buy our handmade tide tables, printed on heavy paper and shipped to your door this week',337,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (127,127,'col_mtpkzhc0wpktjyfd','-1008000002',490,1788404400,'Forwarded from a neighbour: two seals rested on the rocks next to the lifeboat slip',90,1,1,1,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (128,128,'col_mtpkzhc0wpktjyfd','-1008000002',489,1788400800,'Странная история о причале, о которой модель предпочитает ничего не говорить вообще',323,2,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (129,129,'col_mtpkzhc0wpktjyfd','-1008000002',488,1788397200,'Сегодня мы просто гуляли по берегу и смотрели на волны, ничего особенного не заметили',316,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (130,130,'col_mtpkzhc0wpktjyfd','-1008000004',500,1788440400,'Completely unrelated: the football results of the village league from last Saturday',400,0,0,1,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (131,131,'col_mtpkzhc0wpktjyfd','-1008000004',499,1788436800,'Сегодня мы просто гуляли по берегу и смотрели на волны, ничего особенного не заметили',393,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (132,132,'col_mtpkzhc0wpktjyfd','-1008000004',498,1788433200,'صور جميلة من رحلة الأمس إلى الشاطئ مع الأصدقاء والعائلة والقهوة',386,2,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (133,133,'col_mtpkzhc0wpktjyfd','7301',500,1788440400,'Волонтери рахують молюсків на камінні: цього місяця їх помітно побільшало 🐚',400,0,0,1,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (134,134,'col_mtpkzhc0wpktjyfd','7301',499,1788436800,'Bu yıl kıyıdaki deniz kestanelerinin sayısı geçen yıla göre oldukça azaldı 🐡',393,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (135,135,'col_mtpkzhc0wpktjyfd','7301',498,1788433200,'El sábado habrá una caminata por la orilla, traed botas y muchas ganas de mirar piedras',386,2,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (136,136,'col_mtpkzhc0wpktjyfd','7301',497,1788429600,'صور جميلة من رحلة الأمس إلى الشاطئ مع الأصدقاء والعائلة والقهوة',379,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (137,137,'col_mtpkzhc0wpktjyfd','7301',496,1788426000,'به نظر من کناره‌های سنگی بندر در زمستان زیباتر است، هوا سرد ولی دلپذیر است',372,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (138,138,'col_mtpkzhc0wpktjyfd','7301',495,1788422400,'A long note on how shore crabs hide in the weed while the water drains from the pool',365,2,0,1,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (139,139,'col_mtpkzhc0wpktjyfd','7301',494,1788418800,'The meeting room has changed for this month, please look at the door before going in',358,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (140,140,'col_mtpkzhc0wpktjyfd','7301',493,1788415200,'Скидка и промокод на резиновые сапоги только сегодня, не пропустите свой шанс',351,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (141,141,'col_mtr0fc00jg4g278k','-1008000001',500,1788526800,'The lowest spring tide of the year uncovered a ledge of anemones below the harbour wall',400,0,0,1,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (142,142,'col_mtr0fc00jg4g278k','-1008000001',499,1788523200,'امروز آب دریا به پایین‌ترین اندازه رسید و حوضچه‌های سنگی کنار موج‌شکن پر از خرچنگ بود 🦀',393,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (143,143,'col_mtr0fc00jg4g278k','-1008000001',498,1788519600,'Во время отлива на камнях у маяка нашли колонию мидий, которой ещё весной здесь не было',386,2,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (144,144,'col_mtr0fc00jg4g278k','-1008000001',497,1788516000,'La marea bajó más de lo habitual y aparecieron pozas llenas de anémonas y cangrejos ermitaños',379,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (145,145,'col_mtr0fc00jg4g278k','-1008000001',496,1788512400,'سجل مقياس المد في الميناء انخفاضاً غير معتاد هذا الصباح وظهرت الصخور المغطاة بالمحار',372,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (146,146,'col_mtr0fc00jg4g278k','-1008000001',495,1788508800,'',365,2,0,1,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (147,147,'col_mtr0fc00jg4g278k','-1008000001',494,1788505200,'Morning',358,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (148,148,'col_mtr0fc00jg4g278k','-1008000001',493,1788501600,'🌊🦀🐚',351,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (149,149,'col_mtr0fc00jg4g278k','-1008000001',492,1788498000,'https://example.org/tides/monday',344,2,0,0,'["https://example.org/tides/monday"]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (150,150,'col_mtr0fc00jg4g278k','-1008000001',491,1788494400,'Giveaway! Subscribe to our channel and win a new pair of waterproof boots today',337,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (151,151,'col_mtr0fc00jg4g278k','-1008000001',490,1788490800,'Somebody posted a very odd story about the pier that the model would rather not judge',330,1,0,1,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (152,152,'col_mtr0fc00jg4g278k','-1008000001',489,1788487200,'I still think rock pools are the best thing about winter walks, whatever anybody says',323,2,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (153,153,'col_mtr0fc00jg4g278k','-1008000001',488,1788483600,'Completely unrelated: the football results of the village league from last Saturday',316,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (154,154,'col_mtr0fc00jg4g278k','-1008000002',500,1788526800,'Our count of limpets on the north ledge is up by a third since the spring survey 📈',400,0,0,1,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (155,155,'col_mtr0fc00jg4g278k','-1008000002',499,1788523200,'پژوهشگران می‌گویند شمار شقایق‌های دریایی در این ساحل نسبت به پارسال دو برابر شده است',393,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (156,156,'col_mtr0fc00jg4g278k','-1008000002',498,1788519600,'Морской еж вернулся в бухту: за неделю насчитали сорок особей у старого причала',386,2,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (157,157,'col_mtr0fc00jg4g278k','-1008000002',497,1788516000,'Un informe explica por qué las lapas crecen más despacio en la zona norte del puerto',379,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (158,158,'col_mtr0fc00jg4g278k','-1008000002',496,1788512400,'كشف الباحثون عن نوع من قنافذ البحر لم يسجل على هذا الساحل منذ سنوات 🌊',372,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (159,159,'col_mtr0fc00jg4g278k','-1008000002',495,1788508800,'Під час відпливу біля хвилеріза з’явилися заводі з крабами та морськими анемонами',365,2,0,1,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (160,160,'col_mtr0fc00jg4g278k','-1008000002',494,1788505200,'Gelgit sırasında dalgakıran yanındaki kayalıklarda yeni bir midye kümesi görüldü',358,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (161,161,'col_mtr0fc00jg4g278k','-1008000002',493,1788501600,'The lowest spring tide of the year uncovered a ledge of anemones below the old harbour wall',351,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (162,162,'col_mtr0fc00jg4g278k','-1008000002',492,1788498000,'Our count of limpets on the north ledge is up by a third since the spring survey 📈',344,2,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (163,163,'col_mtr0fc00jg4g278k','-1008000002',491,1788494400,'Buy our handmade tide tables, printed on heavy paper and shipped to your door this week',337,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (164,164,'col_mtr0fc00jg4g278k','-1008000002',490,1788490800,'Forwarded from a neighbour: two seals rested on the rocks next to the lifeboat slip',90,1,1,1,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (165,165,'col_mtr0fc00jg4g278k','-1008000002',489,1788487200,'Странная история о причале, о которой модель предпочитает ничего не говорить вообще',323,2,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (166,166,'col_mtr0fc00jg4g278k','-1008000002',488,1788483600,'Сегодня мы просто гуляли по берегу и смотрели на волны, ничего особенного не заметили',316,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (167,167,'col_mttvb1c0f9hqfsxf','-1008000001',500,1788699600,'The lowest spring tide of the year uncovered a ledge of anemones below the harbour wall',400,0,0,1,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (168,168,'col_mttvb1c0f9hqfsxf','-1008000001',499,1788696000,'امروز آب دریا به پایین‌ترین اندازه رسید و حوضچه‌های سنگی کنار موج‌شکن پر از خرچنگ بود 🦀',393,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (169,169,'col_mttvb1c0f9hqfsxf','-1008000001',498,1788692400,'Во время отлива на камнях у маяка нашли колонию мидий, которой ещё весной здесь не было',386,2,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (170,170,'col_mttvb1c0f9hqfsxf','-1008000001',497,1788688800,'La marea bajó más de lo habitual y aparecieron pozas llenas de anémonas y cangrejos ermitaños',379,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (171,171,'col_mttvb1c0f9hqfsxf','-1008000001',496,1788685200,'سجل مقياس المد في الميناء انخفاضاً غير معتاد هذا الصباح وظهرت الصخور المغطاة بالمحار',372,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (172,172,'col_mttvb1c0f9hqfsxf','-1008000001',495,1788681600,'',365,2,0,1,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (173,173,'col_mttvb1c0f9hqfsxf','-1008000001',494,1788678000,'Morning',358,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (174,174,'col_mttvb1c0f9hqfsxf','-1008000001',493,1788674400,'🌊🦀🐚',351,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (175,175,'col_mttvb1c0f9hqfsxf','-1008000001',492,1788670800,'https://example.org/tides/monday',344,2,0,0,'["https://example.org/tides/monday"]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (176,176,'col_mttvb1c0f9hqfsxf','-1008000001',491,1788667200,'Giveaway! Subscribe to our channel and win a new pair of waterproof boots today',337,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (177,177,'col_mttvb1c0f9hqfsxf','-1008000001',490,1788663600,'Somebody posted a very odd story about the pier that the model would rather not judge',330,1,0,1,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (178,178,'col_mttvb1c0f9hqfsxf','-1008000001',489,1788660000,'I still think rock pools are the best thing about winter walks, whatever anybody says',323,2,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (179,179,'col_mttvb1c0f9hqfsxf','-1008000001',488,1788656400,'Completely unrelated: the football results of the village league from last Saturday',316,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (180,180,'col_mttvb1c0f9hqfsxf','-1008000002',500,1788699600,'Our count of limpets on the north ledge is up by a third since the spring survey 📈',400,0,0,1,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (181,181,'col_mttvb1c0f9hqfsxf','-1008000002',499,1788696000,'پژوهشگران می‌گویند شمار شقایق‌های دریایی در این ساحل نسبت به پارسال دو برابر شده است',393,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (182,182,'col_mttvb1c0f9hqfsxf','-1008000002',498,1788692400,'Морской еж вернулся в бухту: за неделю насчитали сорок особей у старого причала',386,2,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (183,183,'col_mttvb1c0f9hqfsxf','-1008000002',497,1788688800,'Un informe explica por qué las lapas crecen más despacio en la zona norte del puerto',379,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (184,184,'col_mttvb1c0f9hqfsxf','-1008000002',496,1788685200,'كشف الباحثون عن نوع من قنافذ البحر لم يسجل على هذا الساحل منذ سنوات 🌊',372,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (185,185,'col_mttvb1c0f9hqfsxf','-1008000002',495,1788681600,'Під час відпливу біля хвилеріза з’явилися заводі з крабами та морськими анемонами',365,2,0,1,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (186,186,'col_mttvb1c0f9hqfsxf','-1008000002',494,1788678000,'Gelgit sırasında dalgakıran yanındaki kayalıklarda yeni bir midye kümesi görüldü',358,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (187,187,'col_mttvb1c0f9hqfsxf','-1008000002',493,1788674400,'The lowest spring tide of the year uncovered a ledge of anemones below the old harbour wall',351,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (188,188,'col_mttvb1c0f9hqfsxf','-1008000002',492,1788670800,'Our count of limpets on the north ledge is up by a third since the spring survey 📈',344,2,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (189,189,'col_mttvb1c0f9hqfsxf','-1008000002',491,1788667200,'Buy our handmade tide tables, printed on heavy paper and shipped to your door this week',337,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (190,190,'col_mttvb1c0f9hqfsxf','-1008000002',490,1788663600,'Forwarded from a neighbour: two seals rested on the rocks next to the lifeboat slip',90,1,1,1,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (191,191,'col_mttvb1c0f9hqfsxf','-1008000002',489,1788660000,'Странная история о причале, о которой модель предпочитает ничего не говорить вообще',323,2,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (192,192,'col_mttvb1c0f9hqfsxf','-1008000002',488,1788656400,'Сегодня мы просто гуляли по берегу и смотрели на волны, ничего особенного не заметили',316,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (193,193,'col_mttvb1c0f9hqfsxf','-1008000004',500,1788699600,'Completely unrelated: the football results of the village league from last Saturday',400,0,0,1,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (194,194,'col_mttvb1c0f9hqfsxf','-1008000004',499,1788696000,'Сегодня мы просто гуляли по берегу и смотрели на волны, ничего особенного не заметили',393,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (195,195,'col_mttvb1c0f9hqfsxf','-1008000004',498,1788692400,'صور جميلة من رحلة الأمس إلى الشاطئ مع الأصدقاء والعائلة والقهوة',386,2,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (196,196,'col_mttvb1c0f9hqfsxf','7301',500,1788699600,'Волонтери рахують молюсків на камінні: цього місяця їх помітно побільшало 🐚',400,0,0,1,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (197,197,'col_mttvb1c0f9hqfsxf','7301',499,1788696000,'Bu yıl kıyıdaki deniz kestanelerinin sayısı geçen yıla göre oldukça azaldı 🐡',393,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (198,198,'col_mttvb1c0f9hqfsxf','7301',498,1788692400,'El sábado habrá una caminata por la orilla, traed botas y muchas ganas de mirar piedras',386,2,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (199,199,'col_mttvb1c0f9hqfsxf','7301',497,1788688800,'صور جميلة من رحلة الأمس إلى الشاطئ مع الأصدقاء والعائلة والقهوة',379,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (200,200,'col_mttvb1c0f9hqfsxf','7301',496,1788685200,'به نظر من کناره‌های سنگی بندر در زمستان زیباتر است، هوا سرد ولی دلپذیر است',372,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (201,201,'col_mttvb1c0f9hqfsxf','7301',495,1788681600,'A long note on how shore crabs hide in the weed while the water drains from the pool',365,2,0,1,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (202,202,'col_mttvb1c0f9hqfsxf','7301',494,1788678000,'The meeting room has changed for this month, please look at the door before going in',358,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (203,203,'col_mttvb1c0f9hqfsxf','7301',493,1788674400,'Скидка и промокод на резиновые сапоги только сегодня, не пропустите свой шанс',351,1,0,0,'[]',NULL,NULL);
INSERT INTO selections (rowid,id,collection_id,status,snapshot,created_at,name,made_name) VALUES (1,'sel_mtlanxc0ekkj9257','col_mtlanxc0egok6rb7','finished','{"version":1,"criteria":{"topicStatement":{"origin":"recorded","recorded":"Life in rock pools at low tide"},"coverage":{"origin":"recorded","recorded":["Tides","Shore animals"]},"filterRules":{"origin":"recorded","recorded":["Drop posts that sell something"]}},"thresholds":{"relevanceThreshold":{"origin":"recorded","recorded":0.55},"minSignal":{"origin":"recorded","recorded":0.35}},"prefilter":{"minTextLength":{"origin":"recorded","recorded":40},"minViews":{"origin":"recorded","recorded":0},"dropForwards":{"origin":"recorded","recorded":false},"dropLinkOnly":{"origin":"recorded","recorded":true},"dropAdPatterns":{"origin":"recorded","recorded":true},"adPatterns":{"origin":"recorded","recorded":["(?i)\\b(розыгрыш|giveaway|конкурс|разыгрываем)\\b","(?i)\\b(скидка|промокод|promo ?code)\\b","(?i)\\b(подпишись|подпишитесь|subscribe)\\b.{0,40}\\b(канал|channel)\\b","(?i)\\b(реклама|advert|спонсор|sponsored)\\b","(?i)\\b(заработок|инвестиц|крипт|airdrop)\\b.{0,30}\\b(доход|прибыль|profit)\\b"]},"nearDuplicateThreshold":{"origin":"recorded","recorded":0.78},"languages":{"origin":"recorded","recorded":[]},"linkOnlyMinLetters":{"origin":"recorded","recorded":12},"scriptMinLetters":{"origin":"recorded","recorded":8},"scriptMinShare":{"origin":"recorded","recorded":0.6},"simhashBits":{"origin":"recorded","recorded":64},"shingles":{"origin":"recorded","recorded":[{"minWords":6,"size":3},{"minWords":3,"size":2}]},"languageScripts":{"origin":"recorded","recorded":{"ru":"cyrillic","uk":"cyrillic","be":"cyrillic","bg":"cyrillic","sr":"cyrillic","en":"latin","de":"latin","fr":"latin","es":"latin","it":"latin","pt":"latin","pl":"latin","nl":"latin","tr":"latin"}}},"jev":{"enabled":{"origin":"recorded","recorded":true},"model":{"origin":"recorded","recorded":"invented/jev"},"maxCharsPerPost":{"origin":"recorded","recorded":900},"maxPostsPerRequest":{"origin":"recorded","recorded":8},"maxCharsPerRequest":{"origin":"recorded","recorded":18000},"askKind":{"origin":"recorded","recorded":true}}}','2026-09-03T09:00:00.000Z',NULL,NULL);
INSERT INTO selections (rowid,id,collection_id,status,snapshot,created_at,name,made_name) VALUES (2,'sel_mtmq3s00yj8x3ulb','col_mtmq3s003k0frlpj','incomplete','{"version":1,"criteria":{"topicStatement":{"origin":"recorded","recorded":"Life in rock pools at low tide"},"coverage":{"origin":"recorded","recorded":["Tides","Shore animals"]},"filterRules":{"origin":"recorded","recorded":["Drop posts that sell something"]}},"thresholds":{"relevanceThreshold":{"origin":"recorded","recorded":0.55},"minSignal":{"origin":"recorded","recorded":0.35}},"prefilter":{"minTextLength":{"origin":"recorded","recorded":40},"minViews":{"origin":"recorded","recorded":0},"dropForwards":{"origin":"recorded","recorded":false},"dropLinkOnly":{"origin":"recorded","recorded":true},"dropAdPatterns":{"origin":"recorded","recorded":true},"adPatterns":{"origin":"recorded","recorded":["(?i)\\b(розыгрыш|giveaway|конкурс|разыгрываем)\\b","(?i)\\b(скидка|промокод|promo ?code)\\b","(?i)\\b(подпишись|подпишитесь|subscribe)\\b.{0,40}\\b(канал|channel)\\b","(?i)\\b(реклама|advert|спонсор|sponsored)\\b","(?i)\\b(заработок|инвестиц|крипт|airdrop)\\b.{0,30}\\b(доход|прибыль|profit)\\b"]},"nearDuplicateThreshold":{"origin":"recorded","recorded":0.78},"languages":{"origin":"recorded","recorded":[]},"linkOnlyMinLetters":{"origin":"recorded","recorded":12},"scriptMinLetters":{"origin":"recorded","recorded":8},"scriptMinShare":{"origin":"recorded","recorded":0.6},"simhashBits":{"origin":"recorded","recorded":64},"shingles":{"origin":"recorded","recorded":[{"minWords":6,"size":3},{"minWords":3,"size":2}]},"languageScripts":{"origin":"recorded","recorded":{"ru":"cyrillic","uk":"cyrillic","be":"cyrillic","bg":"cyrillic","sr":"cyrillic","en":"latin","de":"latin","fr":"latin","es":"latin","it":"latin","pt":"latin","pl":"latin","nl":"latin","tr":"latin"}}},"jev":{"enabled":{"origin":"recorded","recorded":true},"model":{"origin":"recorded","recorded":"invented/jev"},"maxCharsPerPost":{"origin":"recorded","recorded":900},"maxPostsPerRequest":{"origin":"recorded","recorded":8},"maxCharsPerRequest":{"origin":"recorded","recorded":18000},"askKind":{"origin":"recorded","recorded":true}}}','2026-09-04T09:00:00.000Z',NULL,NULL);
INSERT INTO selections (rowid,id,collection_id,status,snapshot,created_at,name,made_name) VALUES (3,'sel_mto5jmo02ulj4787','col_mto5jmo0hb9enlkl','finished','{"version":1,"criteria":{"topicStatement":{"origin":"recorded","recorded":"Life in rock pools at low tide"},"coverage":{"origin":"recorded","recorded":["Tides","Shore animals"]},"filterRules":{"origin":"recorded","recorded":["Drop posts that sell something"]}},"thresholds":{"relevanceThreshold":{"origin":"recorded","recorded":0.55},"minSignal":{"origin":"recorded","recorded":0.35}},"prefilter":{"minTextLength":{"origin":"recorded","recorded":40},"minViews":{"origin":"recorded","recorded":0},"dropForwards":{"origin":"recorded","recorded":false},"dropLinkOnly":{"origin":"recorded","recorded":true},"dropAdPatterns":{"origin":"recorded","recorded":true},"adPatterns":{"origin":"recorded","recorded":["(?i)\\b(розыгрыш|giveaway|конкурс|разыгрываем)\\b","(?i)\\b(скидка|промокод|promo ?code)\\b","(?i)\\b(подпишись|подпишитесь|subscribe)\\b.{0,40}\\b(канал|channel)\\b","(?i)\\b(реклама|advert|спонсор|sponsored)\\b","(?i)\\b(заработок|инвестиц|крипт|airdrop)\\b.{0,30}\\b(доход|прибыль|profit)\\b"]},"nearDuplicateThreshold":{"origin":"recorded","recorded":0.78},"languages":{"origin":"recorded","recorded":[]},"linkOnlyMinLetters":{"origin":"recorded","recorded":12},"scriptMinLetters":{"origin":"recorded","recorded":8},"scriptMinShare":{"origin":"recorded","recorded":0.6},"simhashBits":{"origin":"recorded","recorded":64},"shingles":{"origin":"recorded","recorded":[{"minWords":6,"size":3},{"minWords":3,"size":2}]},"languageScripts":{"origin":"recorded","recorded":{"ru":"cyrillic","uk":"cyrillic","be":"cyrillic","bg":"cyrillic","sr":"cyrillic","en":"latin","de":"latin","fr":"latin","es":"latin","it":"latin","pt":"latin","pl":"latin","nl":"latin","tr":"latin"}}},"jev":{"enabled":{"origin":"recorded","recorded":true},"model":{"origin":"recorded","recorded":"invented/jev"},"maxCharsPerPost":{"origin":"recorded","recorded":900},"maxPostsPerRequest":{"origin":"recorded","recorded":8},"maxCharsPerRequest":{"origin":"recorded","recorded":18000},"askKind":{"origin":"recorded","recorded":true}}}','2026-09-05T09:00:00.000Z',NULL,NULL);
INSERT INTO selections (rowid,id,collection_id,status,snapshot,created_at,name,made_name) VALUES (4,'sel_mtpkzhc090zbcc5d','col_mtpkzhc0wpktjyfd','finished','{"version":1,"criteria":{"topicStatement":{"origin":"recorded","recorded":"Life in rock pools at low tide"},"coverage":{"origin":"recorded","recorded":["Tides","Shore animals"]},"filterRules":{"origin":"recorded","recorded":["Drop posts that sell something"]}},"thresholds":{"relevanceThreshold":{"origin":"recorded","recorded":0.55},"minSignal":{"origin":"recorded","recorded":0.35}},"prefilter":{"minTextLength":{"origin":"recorded","recorded":40},"minViews":{"origin":"recorded","recorded":0},"dropForwards":{"origin":"recorded","recorded":false},"dropLinkOnly":{"origin":"recorded","recorded":true},"dropAdPatterns":{"origin":"recorded","recorded":true},"adPatterns":{"origin":"recorded","recorded":["(?i)\\b(розыгрыш|giveaway|конкурс|разыгрываем)\\b","(?i)\\b(скидка|промокод|promo ?code)\\b","(?i)\\b(подпишись|подпишитесь|subscribe)\\b.{0,40}\\b(канал|channel)\\b","(?i)\\b(реклама|advert|спонсор|sponsored)\\b","(?i)\\b(заработок|инвестиц|крипт|airdrop)\\b.{0,30}\\b(доход|прибыль|profit)\\b"]},"nearDuplicateThreshold":{"origin":"recorded","recorded":0.78},"languages":{"origin":"recorded","recorded":[]},"linkOnlyMinLetters":{"origin":"recorded","recorded":12},"scriptMinLetters":{"origin":"recorded","recorded":8},"scriptMinShare":{"origin":"recorded","recorded":0.6},"simhashBits":{"origin":"recorded","recorded":64},"shingles":{"origin":"recorded","recorded":[{"minWords":6,"size":3},{"minWords":3,"size":2}]},"languageScripts":{"origin":"recorded","recorded":{"ru":"cyrillic","uk":"cyrillic","be":"cyrillic","bg":"cyrillic","sr":"cyrillic","en":"latin","de":"latin","fr":"latin","es":"latin","it":"latin","pt":"latin","pl":"latin","nl":"latin","tr":"latin"}}},"jev":{"enabled":{"origin":"recorded","recorded":true},"model":{"origin":"recorded","recorded":"invented/jev"},"maxCharsPerPost":{"origin":"recorded","recorded":900},"maxPostsPerRequest":{"origin":"recorded","recorded":8},"maxCharsPerRequest":{"origin":"recorded","recorded":18000},"askKind":{"origin":"recorded","recorded":true}}}','2026-09-06T09:00:00.000Z',NULL,NULL);
INSERT INTO selections (rowid,id,collection_id,status,snapshot,created_at,name,made_name) VALUES (5,'sel_mtr0fc00wdn6ws74','col_mtr0fc00jg4g278k','incomplete','{"version":1,"criteria":{"topicStatement":{"origin":"recorded","recorded":"Life on harbour walls"},"coverage":{"origin":"recorded","recorded":["Tides","Shore animals"]},"filterRules":{"origin":"recorded","recorded":["Drop posts that sell something"]}},"thresholds":{"relevanceThreshold":{"origin":"recorded","recorded":0.55},"minSignal":{"origin":"recorded","recorded":0.35}},"prefilter":{"minTextLength":{"origin":"recorded","recorded":40},"minViews":{"origin":"recorded","recorded":0},"dropForwards":{"origin":"recorded","recorded":false},"dropLinkOnly":{"origin":"recorded","recorded":true},"dropAdPatterns":{"origin":"recorded","recorded":true},"adPatterns":{"origin":"recorded","recorded":["(?i)\\b(розыгрыш|giveaway|конкурс|разыгрываем)\\b","(?i)\\b(скидка|промокод|promo ?code)\\b","(?i)\\b(подпишись|подпишитесь|subscribe)\\b.{0,40}\\b(канал|channel)\\b","(?i)\\b(реклама|advert|спонсор|sponsored)\\b","(?i)\\b(заработок|инвестиц|крипт|airdrop)\\b.{0,30}\\b(доход|прибыль|profit)\\b"]},"nearDuplicateThreshold":{"origin":"recorded","recorded":0.78},"languages":{"origin":"recorded","recorded":[]},"linkOnlyMinLetters":{"origin":"recorded","recorded":12},"scriptMinLetters":{"origin":"recorded","recorded":8},"scriptMinShare":{"origin":"recorded","recorded":0.6},"simhashBits":{"origin":"recorded","recorded":64},"shingles":{"origin":"recorded","recorded":[{"minWords":6,"size":3},{"minWords":3,"size":2}]},"languageScripts":{"origin":"recorded","recorded":{"ru":"cyrillic","uk":"cyrillic","be":"cyrillic","bg":"cyrillic","sr":"cyrillic","en":"latin","de":"latin","fr":"latin","es":"latin","it":"latin","pt":"latin","pl":"latin","nl":"latin","tr":"latin"}}},"jev":{"enabled":{"origin":"recorded","recorded":true},"model":{"origin":"recorded","recorded":"invented/jev"},"maxCharsPerPost":{"origin":"recorded","recorded":900},"maxPostsPerRequest":{"origin":"recorded","recorded":8},"maxCharsPerRequest":{"origin":"recorded","recorded":18000},"askKind":{"origin":"recorded","recorded":true}}}','2026-09-07T09:00:00.000Z',NULL,NULL);
INSERT INTO selections (rowid,id,collection_id,status,snapshot,created_at,name,made_name) VALUES (6,'sel_mtsfv6o0x0p04n5b','col_mtsfv6o0p21u0gc1','incomplete','{"version":1,"criteria":{"topicStatement":{"origin":"recorded","recorded":"Nothing"},"coverage":{"origin":"recorded","recorded":["Tides","Shore animals"]},"filterRules":{"origin":"recorded","recorded":["Drop posts that sell something"]}},"thresholds":{"relevanceThreshold":{"origin":"recorded","recorded":0.55},"minSignal":{"origin":"recorded","recorded":0.35}},"prefilter":{"minTextLength":{"origin":"recorded","recorded":40},"minViews":{"origin":"recorded","recorded":0},"dropForwards":{"origin":"recorded","recorded":false},"dropLinkOnly":{"origin":"recorded","recorded":true},"dropAdPatterns":{"origin":"recorded","recorded":true},"adPatterns":{"origin":"recorded","recorded":["(?i)\\b(розыгрыш|giveaway|конкурс|разыгрываем)\\b","(?i)\\b(скидка|промокод|promo ?code)\\b","(?i)\\b(подпишись|подпишитесь|subscribe)\\b.{0,40}\\b(канал|channel)\\b","(?i)\\b(реклама|advert|спонсор|sponsored)\\b","(?i)\\b(заработок|инвестиц|крипт|airdrop)\\b.{0,30}\\b(доход|прибыль|profit)\\b"]},"nearDuplicateThreshold":{"origin":"recorded","recorded":0.78},"languages":{"origin":"recorded","recorded":[]},"linkOnlyMinLetters":{"origin":"recorded","recorded":12},"scriptMinLetters":{"origin":"recorded","recorded":8},"scriptMinShare":{"origin":"recorded","recorded":0.6},"simhashBits":{"origin":"recorded","recorded":64},"shingles":{"origin":"recorded","recorded":[{"minWords":6,"size":3},{"minWords":3,"size":2}]},"languageScripts":{"origin":"recorded","recorded":{"ru":"cyrillic","uk":"cyrillic","be":"cyrillic","bg":"cyrillic","sr":"cyrillic","en":"latin","de":"latin","fr":"latin","es":"latin","it":"latin","pt":"latin","pl":"latin","nl":"latin","tr":"latin"}}},"jev":{"enabled":{"origin":"recorded","recorded":true},"model":{"origin":"recorded","recorded":"invented/jev"},"maxCharsPerPost":{"origin":"recorded","recorded":900},"maxPostsPerRequest":{"origin":"recorded","recorded":8},"maxCharsPerRequest":{"origin":"recorded","recorded":18000},"askKind":{"origin":"recorded","recorded":true}}}','2026-09-08T09:00:00.000Z',NULL,NULL);
INSERT INTO selections (rowid,id,collection_id,status,snapshot,created_at,name,made_name) VALUES (7,'sel_mttvb1c0hadke3i9','col_mttvb1c0f9hqfsxf','finished','{"version":1,"criteria":{"topicStatement":{"origin":"recorded","recorded":"Life on harbour walls"},"coverage":{"origin":"recorded","recorded":["Tides","Shore animals"]},"filterRules":{"origin":"recorded","recorded":["Drop posts that sell something"]}},"thresholds":{"relevanceThreshold":{"origin":"recorded","recorded":0.55},"minSignal":{"origin":"recorded","recorded":0.35}},"prefilter":{"minTextLength":{"origin":"recorded","recorded":40},"minViews":{"origin":"recorded","recorded":0},"dropForwards":{"origin":"recorded","recorded":false},"dropLinkOnly":{"origin":"recorded","recorded":true},"dropAdPatterns":{"origin":"recorded","recorded":true},"adPatterns":{"origin":"recorded","recorded":["(?i)\\b(розыгрыш|giveaway|конкурс|разыгрываем)\\b","(?i)\\b(скидка|промокод|promo ?code)\\b","(?i)\\b(подпишись|подпишитесь|subscribe)\\b.{0,40}\\b(канал|channel)\\b","(?i)\\b(реклама|advert|спонсор|sponsored)\\b","(?i)\\b(заработок|инвестиц|крипт|airdrop)\\b.{0,30}\\b(доход|прибыль|profit)\\b"]},"nearDuplicateThreshold":{"origin":"recorded","recorded":0.78},"languages":{"origin":"recorded","recorded":[]},"linkOnlyMinLetters":{"origin":"recorded","recorded":12},"scriptMinLetters":{"origin":"recorded","recorded":8},"scriptMinShare":{"origin":"recorded","recorded":0.6},"simhashBits":{"origin":"recorded","recorded":64},"shingles":{"origin":"recorded","recorded":[{"minWords":6,"size":3},{"minWords":3,"size":2}]},"languageScripts":{"origin":"recorded","recorded":{"ru":"cyrillic","uk":"cyrillic","be":"cyrillic","bg":"cyrillic","sr":"cyrillic","en":"latin","de":"latin","fr":"latin","es":"latin","it":"latin","pt":"latin","pl":"latin","nl":"latin","tr":"latin"}}},"jev":{"enabled":{"origin":"recorded","recorded":true},"model":{"origin":"recorded","recorded":"invented/jev"},"maxCharsPerPost":{"origin":"recorded","recorded":900},"maxPostsPerRequest":{"origin":"recorded","recorded":8},"maxCharsPerRequest":{"origin":"recorded","recorded":18000},"askKind":{"origin":"recorded","recorded":true}}}','2026-09-09T09:00:00.000Z',NULL,NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtlanxc0ekkj9257',1,'keep',NULL,'{"relevance":0.96,"signal":0.9666666666666667,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtlanxc0ekkj9257',2,'keep',NULL,'{"relevance":0.93,"signal":0.8666666666666667,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtlanxc0ekkj9257',3,'keep',NULL,'{"relevance":0.9,"signal":0.7666666666666666,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtlanxc0ekkj9257',4,'keep',NULL,'{"relevance":0.94,"signal":0.9333333333333332,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtlanxc0ekkj9257',5,'keep',NULL,'{"relevance":0.91,"signal":0.7999999999999999,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtlanxc0ekkj9257',6,'drop','no_text',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtlanxc0ekkj9257',7,'drop','too_short',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtlanxc0ekkj9257',8,'drop','emoji_or_punctuation_only',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtlanxc0ekkj9257',9,'drop','link_only',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtlanxc0ekkj9257',10,'drop','ad_pattern',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtlanxc0ekkj9257',11,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_refusal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtlanxc0ekkj9257',12,'keep',NULL,'{"relevance":0.54,"signal":0.43333333333333335,"kind":"opinion","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtlanxc0ekkj9257',13,'keep',NULL,'{"relevance":0.12,"signal":0.4666666666666666,"kind":"off_topic","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtlanxc0ekkj9257',14,'keep',NULL,'{"relevance":0.81,"signal":0.7333333333333334,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtlanxc0ekkj9257',15,'keep',NULL,'{"relevance":0.86,"signal":0.7000000000000001,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtlanxc0ekkj9257',16,'keep',NULL,'{"relevance":0.79,"signal":0.6333333333333333,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtlanxc0ekkj9257',17,'keep',NULL,'{"relevance":0.72,"signal":0.6,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtlanxc0ekkj9257',18,'keep',NULL,'{"relevance":0.88,"signal":0.9,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtlanxc0ekkj9257',19,'keep',NULL,'{"relevance":0.89,"signal":0.7333333333333334,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtlanxc0ekkj9257',20,'keep',NULL,'{"relevance":0.83,"signal":0.6666666666666666,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtlanxc0ekkj9257',21,'drop','near_duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtlanxc0ekkj9257',22,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtlanxc0ekkj9257',23,'keep',NULL,'{"relevance":0.7,"signal":0.5333333333333333,"kind":"promotion","keep":false,"reason":"jev_promotion"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtlanxc0ekkj9257',24,'keep',NULL,'{"relevance":0.62,"signal":0.5,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtlanxc0ekkj9257',25,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_refusal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtlanxc0ekkj9257',26,'keep',NULL,'{"relevance":0.3,"signal":0.19999999999999998,"kind":"other","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtlanxc0ekkj9257',27,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtlanxc0ekkj9257',28,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtlanxc0ekkj9257',29,'keep',NULL,'{"relevance":0.22,"signal":0.26666666666666666,"kind":"other","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtlanxc0ekkj9257',30,'keep',NULL,'{"relevance":0.67,"signal":0.5666666666666667,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtlanxc0ekkj9257',31,'keep',NULL,'{"relevance":0.55,"signal":0.35000000000000003,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtlanxc0ekkj9257',32,'keep',NULL,'{"relevance":0.57,"signal":0.3,"kind":"announcement","keep":false,"reason":"jev_low_signal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtlanxc0ekkj9257',33,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtlanxc0ekkj9257',34,'keep',NULL,'{"relevance":0.41,"signal":0.39999999999999997,"kind":"opinion","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtlanxc0ekkj9257',35,'keep',NULL,'{"relevance":0.56,"signal":0.3333333333333333,"kind":"analysis","keep":false,"reason":"jev_low_signal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtlanxc0ekkj9257',36,'keep',NULL,'{"relevance":0.6,"signal":0.06666666666666667,"kind":"announcement","keep":false,"reason":"jev_low_signal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtlanxc0ekkj9257',37,'drop','ad_pattern',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtmq3s00yj8x3ulb',38,'keep',NULL,'{"relevance":0.96,"signal":0.9666666666666667,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtmq3s00yj8x3ulb',39,'keep',NULL,'{"relevance":0.93,"signal":0.8666666666666667,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtmq3s00yj8x3ulb',40,'keep',NULL,'{"relevance":0.9,"signal":0.7666666666666666,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtmq3s00yj8x3ulb',41,'keep',NULL,'{"relevance":0.94,"signal":0.9333333333333332,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtmq3s00yj8x3ulb',42,'keep',NULL,'{"relevance":0.91,"signal":0.7999999999999999,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtmq3s00yj8x3ulb',43,'drop','no_text',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtmq3s00yj8x3ulb',44,'drop','too_short',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtmq3s00yj8x3ulb',45,'drop','emoji_or_punctuation_only',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtmq3s00yj8x3ulb',46,'drop','link_only',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtmq3s00yj8x3ulb',47,'drop','ad_pattern',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtmq3s00yj8x3ulb',48,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_refusal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtmq3s00yj8x3ulb',49,'keep',NULL,'{"relevance":0.54,"signal":0.43333333333333335,"kind":"opinion","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtmq3s00yj8x3ulb',50,'keep',NULL,'{"relevance":0.12,"signal":0.4666666666666666,"kind":"off_topic","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtmq3s00yj8x3ulb',51,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtmq3s00yj8x3ulb',52,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtmq3s00yj8x3ulb',53,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtmq3s00yj8x3ulb',54,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtmq3s00yj8x3ulb',55,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtmq3s00yj8x3ulb',56,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtmq3s00yj8x3ulb',57,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtmq3s00yj8x3ulb',58,'drop','near_duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtmq3s00yj8x3ulb',59,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtmq3s00yj8x3ulb',60,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtmq3s00yj8x3ulb',61,'keep',NULL,'{"relevance":0.62,"signal":0.5,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtmq3s00yj8x3ulb',62,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_refusal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtmq3s00yj8x3ulb',63,'keep',NULL,'{"relevance":0.3,"signal":0.19999999999999998,"kind":"other","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtmq3s00yj8x3ulb',64,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtmq3s00yj8x3ulb',65,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtmq3s00yj8x3ulb',66,'keep',NULL,'{"relevance":0.22,"signal":0.26666666666666666,"kind":"other","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mto5jmo02ulj4787',67,'keep',NULL,'{"relevance":0.96,"signal":0.9666666666666667,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mto5jmo02ulj4787',68,'keep',NULL,'{"relevance":0.93,"signal":0.8666666666666667,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mto5jmo02ulj4787',69,'keep',NULL,'{"relevance":0.9,"signal":0.7666666666666666,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mto5jmo02ulj4787',70,'keep',NULL,'{"relevance":0.94,"signal":0.9333333333333332,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mto5jmo02ulj4787',71,'keep',NULL,'{"relevance":0.91,"signal":0.7999999999999999,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mto5jmo02ulj4787',72,'drop','no_text',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mto5jmo02ulj4787',73,'drop','too_short',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mto5jmo02ulj4787',74,'drop','emoji_or_punctuation_only',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mto5jmo02ulj4787',75,'drop','link_only',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mto5jmo02ulj4787',76,'drop','ad_pattern',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mto5jmo02ulj4787',77,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_refusal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mto5jmo02ulj4787',78,'keep',NULL,'{"relevance":0.54,"signal":0.43333333333333335,"kind":"opinion","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mto5jmo02ulj4787',79,'keep',NULL,'{"relevance":0.12,"signal":0.4666666666666666,"kind":"off_topic","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mto5jmo02ulj4787',80,'keep',NULL,'{"relevance":0.81,"signal":0.7333333333333334,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mto5jmo02ulj4787',81,'keep',NULL,'{"relevance":0.86,"signal":0.7000000000000001,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mto5jmo02ulj4787',82,'keep',NULL,'{"relevance":0.79,"signal":0.6333333333333333,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mto5jmo02ulj4787',83,'keep',NULL,'{"relevance":0.72,"signal":0.6,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mto5jmo02ulj4787',84,'keep',NULL,'{"relevance":0.88,"signal":0.9,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mto5jmo02ulj4787',85,'keep',NULL,'{"relevance":0.89,"signal":0.7333333333333334,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mto5jmo02ulj4787',86,'keep',NULL,'{"relevance":0.83,"signal":0.6666666666666666,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mto5jmo02ulj4787',87,'drop','near_duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mto5jmo02ulj4787',88,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mto5jmo02ulj4787',89,'keep',NULL,'{"relevance":0.7,"signal":0.5333333333333333,"kind":"promotion","keep":false,"reason":"jev_promotion"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mto5jmo02ulj4787',90,'keep',NULL,'{"relevance":0.62,"signal":0.5,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mto5jmo02ulj4787',91,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_refusal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mto5jmo02ulj4787',92,'keep',NULL,'{"relevance":0.3,"signal":0.19999999999999998,"kind":"other","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mto5jmo02ulj4787',93,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mto5jmo02ulj4787',94,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mto5jmo02ulj4787',95,'keep',NULL,'{"relevance":0.22,"signal":0.26666666666666666,"kind":"other","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mto5jmo02ulj4787',96,'keep',NULL,'{"relevance":0.67,"signal":0.5666666666666667,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mto5jmo02ulj4787',97,'keep',NULL,'{"relevance":0.55,"signal":0.35000000000000003,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mto5jmo02ulj4787',98,'keep',NULL,'{"relevance":0.57,"signal":0.3,"kind":"announcement","keep":false,"reason":"jev_low_signal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mto5jmo02ulj4787',99,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mto5jmo02ulj4787',100,'keep',NULL,'{"relevance":0.41,"signal":0.39999999999999997,"kind":"opinion","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mto5jmo02ulj4787',101,'keep',NULL,'{"relevance":0.56,"signal":0.3333333333333333,"kind":"analysis","keep":false,"reason":"jev_low_signal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mto5jmo02ulj4787',102,'keep',NULL,'{"relevance":0.6,"signal":0.06666666666666667,"kind":"announcement","keep":false,"reason":"jev_low_signal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mto5jmo02ulj4787',103,'drop','ad_pattern',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtpkzhc090zbcc5d',104,'keep',NULL,'{"relevance":0.96,"signal":0.9666666666666667,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtpkzhc090zbcc5d',105,'keep',NULL,'{"relevance":0.93,"signal":0.8666666666666667,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtpkzhc090zbcc5d',106,'keep',NULL,'{"relevance":0.9,"signal":0.7666666666666666,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtpkzhc090zbcc5d',107,'keep',NULL,'{"relevance":0.94,"signal":0.9333333333333332,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtpkzhc090zbcc5d',108,'keep',NULL,'{"relevance":0.91,"signal":0.7999999999999999,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtpkzhc090zbcc5d',109,'drop','no_text',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtpkzhc090zbcc5d',110,'drop','too_short',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtpkzhc090zbcc5d',111,'drop','emoji_or_punctuation_only',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtpkzhc090zbcc5d',112,'drop','link_only',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtpkzhc090zbcc5d',113,'drop','ad_pattern',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtpkzhc090zbcc5d',114,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_refusal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtpkzhc090zbcc5d',115,'keep',NULL,'{"relevance":0.54,"signal":0.43333333333333335,"kind":"opinion","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtpkzhc090zbcc5d',116,'keep',NULL,'{"relevance":0.12,"signal":0.4666666666666666,"kind":"off_topic","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtpkzhc090zbcc5d',117,'keep',NULL,'{"relevance":0.81,"signal":0.7333333333333334,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtpkzhc090zbcc5d',118,'keep',NULL,'{"relevance":0.86,"signal":0.7000000000000001,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtpkzhc090zbcc5d',119,'keep',NULL,'{"relevance":0.79,"signal":0.6333333333333333,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtpkzhc090zbcc5d',120,'keep',NULL,'{"relevance":0.72,"signal":0.6,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtpkzhc090zbcc5d',121,'keep',NULL,'{"relevance":0.88,"signal":0.9,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtpkzhc090zbcc5d',122,'keep',NULL,'{"relevance":0.89,"signal":0.7333333333333334,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtpkzhc090zbcc5d',123,'keep',NULL,'{"relevance":0.83,"signal":0.6666666666666666,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtpkzhc090zbcc5d',124,'drop','near_duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtpkzhc090zbcc5d',125,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtpkzhc090zbcc5d',126,'keep',NULL,'{"relevance":0.7,"signal":0.5333333333333333,"kind":"promotion","keep":false,"reason":"jev_promotion"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtpkzhc090zbcc5d',127,'keep',NULL,'{"relevance":0.62,"signal":0.5,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtpkzhc090zbcc5d',128,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_refusal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtpkzhc090zbcc5d',129,'keep',NULL,'{"relevance":0.3,"signal":0.19999999999999998,"kind":"other","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtpkzhc090zbcc5d',130,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtpkzhc090zbcc5d',131,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtpkzhc090zbcc5d',132,'keep',NULL,'{"relevance":0.22,"signal":0.26666666666666666,"kind":"other","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtpkzhc090zbcc5d',133,'keep',NULL,'{"relevance":0.67,"signal":0.5666666666666667,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtpkzhc090zbcc5d',134,'keep',NULL,'{"relevance":0.55,"signal":0.35000000000000003,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtpkzhc090zbcc5d',135,'keep',NULL,'{"relevance":0.57,"signal":0.3,"kind":"announcement","keep":false,"reason":"jev_low_signal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtpkzhc090zbcc5d',136,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtpkzhc090zbcc5d',137,'keep',NULL,'{"relevance":0.41,"signal":0.39999999999999997,"kind":"opinion","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtpkzhc090zbcc5d',138,'keep',NULL,'{"relevance":0.56,"signal":0.3333333333333333,"kind":"analysis","keep":false,"reason":"jev_low_signal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtpkzhc090zbcc5d',139,'keep',NULL,'{"relevance":0.6,"signal":0.06666666666666667,"kind":"announcement","keep":false,"reason":"jev_low_signal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtpkzhc090zbcc5d',140,'drop','ad_pattern',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtr0fc00wdn6ws74',141,'keep',NULL,'{"relevance":0.96,"signal":0.9666666666666667,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtr0fc00wdn6ws74',142,'keep',NULL,'{"relevance":0.93,"signal":0.8666666666666667,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtr0fc00wdn6ws74',143,'keep',NULL,'{"relevance":0.9,"signal":0.7666666666666666,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtr0fc00wdn6ws74',144,'keep',NULL,'{"relevance":0.94,"signal":0.9333333333333332,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtr0fc00wdn6ws74',145,'keep',NULL,'{"relevance":0.91,"signal":0.7999999999999999,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtr0fc00wdn6ws74',146,'drop','no_text',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtr0fc00wdn6ws74',147,'drop','too_short',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtr0fc00wdn6ws74',148,'drop','emoji_or_punctuation_only',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtr0fc00wdn6ws74',149,'drop','link_only',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtr0fc00wdn6ws74',150,'drop','ad_pattern',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtr0fc00wdn6ws74',151,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_refusal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtr0fc00wdn6ws74',152,'keep',NULL,'{"relevance":0.54,"signal":0.43333333333333335,"kind":"opinion","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtr0fc00wdn6ws74',153,'keep',NULL,'{"relevance":0.12,"signal":0.4666666666666666,"kind":"off_topic","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtr0fc00wdn6ws74',154,'keep',NULL,NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtr0fc00wdn6ws74',155,'keep',NULL,NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtr0fc00wdn6ws74',156,'keep',NULL,NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtr0fc00wdn6ws74',157,'keep',NULL,NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtr0fc00wdn6ws74',158,'keep',NULL,NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtr0fc00wdn6ws74',159,'keep',NULL,NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtr0fc00wdn6ws74',160,'keep',NULL,NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtr0fc00wdn6ws74',161,'drop','near_duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtr0fc00wdn6ws74',162,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtr0fc00wdn6ws74',163,'keep',NULL,NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtr0fc00wdn6ws74',164,'keep',NULL,NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtr0fc00wdn6ws74',165,'keep',NULL,NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mtr0fc00wdn6ws74',166,'keep',NULL,NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mttvb1c0hadke3i9',167,'keep',NULL,'{"relevance":0.96,"signal":0.9666666666666667,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mttvb1c0hadke3i9',168,'keep',NULL,'{"relevance":0.93,"signal":0.8666666666666667,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mttvb1c0hadke3i9',169,'keep',NULL,'{"relevance":0.9,"signal":0.7666666666666666,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mttvb1c0hadke3i9',170,'keep',NULL,'{"relevance":0.94,"signal":0.9333333333333332,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mttvb1c0hadke3i9',171,'keep',NULL,'{"relevance":0.91,"signal":0.7999999999999999,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mttvb1c0hadke3i9',172,'drop','no_text',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mttvb1c0hadke3i9',173,'drop','too_short',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mttvb1c0hadke3i9',174,'drop','emoji_or_punctuation_only',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mttvb1c0hadke3i9',175,'drop','link_only',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mttvb1c0hadke3i9',176,'drop','ad_pattern',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mttvb1c0hadke3i9',177,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_refusal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mttvb1c0hadke3i9',178,'keep',NULL,'{"relevance":0.54,"signal":0.43333333333333335,"kind":"opinion","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mttvb1c0hadke3i9',179,'keep',NULL,'{"relevance":0.12,"signal":0.4666666666666666,"kind":"off_topic","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mttvb1c0hadke3i9',180,'keep',NULL,'{"relevance":0.81,"signal":0.7333333333333334,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mttvb1c0hadke3i9',181,'keep',NULL,'{"relevance":0.86,"signal":0.7000000000000001,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mttvb1c0hadke3i9',182,'keep',NULL,'{"relevance":0.79,"signal":0.6333333333333333,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mttvb1c0hadke3i9',183,'keep',NULL,'{"relevance":0.72,"signal":0.6,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mttvb1c0hadke3i9',184,'keep',NULL,'{"relevance":0.88,"signal":0.9,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mttvb1c0hadke3i9',185,'keep',NULL,'{"relevance":0.89,"signal":0.7333333333333334,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mttvb1c0hadke3i9',186,'keep',NULL,'{"relevance":0.83,"signal":0.6666666666666666,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mttvb1c0hadke3i9',187,'drop','near_duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mttvb1c0hadke3i9',188,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mttvb1c0hadke3i9',189,'keep',NULL,'{"relevance":0.7,"signal":0.5333333333333333,"kind":"promotion","keep":false,"reason":"jev_promotion"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mttvb1c0hadke3i9',190,'keep',NULL,'{"relevance":0.62,"signal":0.5,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mttvb1c0hadke3i9',191,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_refusal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mttvb1c0hadke3i9',192,'keep',NULL,'{"relevance":0.3,"signal":0.19999999999999998,"kind":"other","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mttvb1c0hadke3i9',193,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mttvb1c0hadke3i9',194,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mttvb1c0hadke3i9',195,'keep',NULL,'{"relevance":0.22,"signal":0.26666666666666666,"kind":"other","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mttvb1c0hadke3i9',196,'keep',NULL,'{"relevance":0.67,"signal":0.5666666666666667,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mttvb1c0hadke3i9',197,'keep',NULL,'{"relevance":0.55,"signal":0.35000000000000003,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mttvb1c0hadke3i9',198,'keep',NULL,'{"relevance":0.57,"signal":0.3,"kind":"announcement","keep":false,"reason":"jev_low_signal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mttvb1c0hadke3i9',199,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mttvb1c0hadke3i9',200,'keep',NULL,'{"relevance":0.41,"signal":0.39999999999999997,"kind":"opinion","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mttvb1c0hadke3i9',201,'keep',NULL,'{"relevance":0.56,"signal":0.3333333333333333,"kind":"analysis","keep":false,"reason":"jev_low_signal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mttvb1c0hadke3i9',202,'keep',NULL,'{"relevance":0.6,"signal":0.06666666666666667,"kind":"announcement","keep":false,"reason":"jev_low_signal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mttvb1c0hadke3i9',203,'drop','ad_pattern',NULL);
INSERT INTO analyses (rowid,id,selection_id,kind,status,created_at,snapshot,answer,made_from_id) VALUES (1,'ana_mtlaoag8829dcyls','sel_mtlanxc0ekkj9257','digest','done','2026-09-03T09:00:17.000Z','{"version":2,"projectName":{"origin":"recorded","recorded":"Rock pools"},"topicStatement":{"origin":"recorded","recorded":"Life in rock pools at low tide"},"coverage":{"origin":"recorded","recorded":["Tides","Shore animals"]},"filterRules":{"origin":"recorded","recorded":["Drop posts that sell something"]},"criteriaFromProject":{"origin":"unknown"},"sections":{"origin":"recorded","recorded":["What happened","Signals","Notable"]},"sourceNote":{"origin":"recorded","recorded":"Hobby observers."},"language":{"origin":"recorded","recorded":"en"},"reasoningEffort":{"origin":"unknown"},"window":{"sinceUnix":{"origin":"recorded","recorded":1787821200},"untilUnix":{"origin":"recorded","recorded":1788426000}},"models":{"writer":{"origin":"recorded","recorded":"invented/writer"},"filter":{"origin":"recorded","recorded":"invented/filter"},"proofread":{"origin":"unknown"},"jev":{"origin":"recorded","recorded":"invented/jev"}},"proofreading":{"origin":"unknown"},"wording":{"origin":"unknown"},"limits":{"filterStage":{"origin":"unknown"},"autoSkipFilterMaxChars":{"origin":"unknown"},"filterInputCap":{"origin":"unknown"},"filterBatchPosts":{"origin":"unknown"},"filterPostChars":{"origin":"unknown"},"filterTemperature":{"origin":"unknown"},"writerMaxInputChars":{"origin":"unknown"},"postOverheadChars":{"origin":"unknown"},"mechanicalGistChars":{"origin":"unknown"},"maxItemsForWriter":{"origin":"unknown"},"writerPostChars":{"origin":"unknown"},"writerMaxChannels":{"origin":"unknown"},"writerMaxTokens":{"origin":"unknown"},"temperature":{"origin":"unknown"},"sectionIds":{"origin":"unknown"}}}',NULL,NULL);
INSERT INTO analyses (rowid,id,selection_id,kind,status,created_at,snapshot,answer,made_from_id) VALUES (2,'ana_mtmq42146kystct7','sel_mtmq3s00yj8x3ulb','digest','done','2026-09-04T09:00:13.000Z','{"version":2,"projectName":{"origin":"recorded","recorded":"Rock pools"},"topicStatement":{"origin":"recorded","recorded":"Life in rock pools at low tide"},"coverage":{"origin":"recorded","recorded":["Tides","Shore animals"]},"filterRules":{"origin":"recorded","recorded":["Drop posts that sell something"]},"criteriaFromProject":{"origin":"unknown"},"sections":{"origin":"recorded","recorded":["What happened","Signals","Notable"]},"sourceNote":{"origin":"recorded","recorded":"Hobby observers."},"language":{"origin":"recorded","recorded":"en"},"reasoningEffort":{"origin":"unknown"},"window":{"sinceUnix":{"origin":"recorded","recorded":1787907600},"untilUnix":{"origin":"recorded","recorded":1788512400}},"models":{"writer":{"origin":"recorded","recorded":"invented/writer"},"filter":{"origin":"recorded","recorded":"invented/filter"},"proofread":{"origin":"unknown"},"jev":{"origin":"recorded","recorded":"invented/jev"}},"proofreading":{"origin":"unknown"},"wording":{"origin":"unknown"},"limits":{"filterStage":{"origin":"unknown"},"autoSkipFilterMaxChars":{"origin":"unknown"},"filterInputCap":{"origin":"unknown"},"filterBatchPosts":{"origin":"unknown"},"filterPostChars":{"origin":"unknown"},"filterTemperature":{"origin":"unknown"},"writerMaxInputChars":{"origin":"unknown"},"postOverheadChars":{"origin":"unknown"},"mechanicalGistChars":{"origin":"unknown"},"maxItemsForWriter":{"origin":"unknown"},"writerPostChars":{"origin":"unknown"},"writerMaxChannels":{"origin":"unknown"},"writerMaxTokens":{"origin":"unknown"},"temperature":{"origin":"unknown"},"sectionIds":{"origin":"unknown"}}}',NULL,NULL);
INSERT INTO analyses (rowid,id,selection_id,kind,status,created_at,snapshot,answer,made_from_id) VALUES (3,'ana_mto5jzs8ds3qnti1','sel_mto5jmo02ulj4787','digest','unfinished','2026-09-05T09:00:17.000Z','{"version":2,"projectName":{"origin":"recorded","recorded":"Rock pools"},"topicStatement":{"origin":"recorded","recorded":"Life in rock pools at low tide"},"coverage":{"origin":"recorded","recorded":["Tides","Shore animals"]},"filterRules":{"origin":"recorded","recorded":["Drop posts that sell something"]},"criteriaFromProject":{"origin":"unknown"},"sections":{"origin":"recorded","recorded":["What happened","Signals","Notable"]},"sourceNote":{"origin":"recorded","recorded":"Hobby observers."},"language":{"origin":"recorded","recorded":"en"},"reasoningEffort":{"origin":"unknown"},"window":{"sinceUnix":{"origin":"unknown"},"untilUnix":{"origin":"unknown"}},"models":{"writer":{"origin":"recorded","recorded":"invented/writer"},"filter":{"origin":"recorded","recorded":"invented/filter"},"proofread":{"origin":"unknown"},"jev":{"origin":"recorded","recorded":"invented/jev"}},"proofreading":{"origin":"unknown"},"wording":{"origin":"unknown"},"limits":{"filterStage":{"origin":"unknown"},"autoSkipFilterMaxChars":{"origin":"unknown"},"filterInputCap":{"origin":"unknown"},"filterBatchPosts":{"origin":"unknown"},"filterPostChars":{"origin":"unknown"},"filterTemperature":{"origin":"unknown"},"writerMaxInputChars":{"origin":"unknown"},"postOverheadChars":{"origin":"unknown"},"mechanicalGistChars":{"origin":"unknown"},"maxItemsForWriter":{"origin":"unknown"},"writerPostChars":{"origin":"unknown"},"writerMaxChannels":{"origin":"unknown"},"writerMaxTokens":{"origin":"unknown"},"temperature":{"origin":"unknown"},"sectionIds":{"origin":"unknown"}}}',NULL,NULL);
INSERT INTO analyses (rowid,id,selection_id,kind,status,created_at,snapshot,answer,made_from_id) VALUES (4,'ana_mtpkzug8aclqdhde','sel_mtpkzhc090zbcc5d','digest','digest_deleted','2026-09-06T09:00:17.000Z','{"version":2,"projectName":{"origin":"recorded","recorded":"Rock pools"},"topicStatement":{"origin":"recorded","recorded":"Life in rock pools at low tide"},"coverage":{"origin":"recorded","recorded":["Tides","Shore animals"]},"filterRules":{"origin":"recorded","recorded":["Drop posts that sell something"]},"criteriaFromProject":{"origin":"unknown"},"sections":{"origin":"recorded","recorded":["What happened","Signals","Notable"]},"sourceNote":{"origin":"recorded","recorded":"Hobby observers."},"language":{"origin":"recorded","recorded":"en"},"reasoningEffort":{"origin":"unknown"},"window":{"sinceUnix":{"origin":"unknown"},"untilUnix":{"origin":"unknown"}},"models":{"writer":{"origin":"recorded","recorded":"invented/writer"},"filter":{"origin":"recorded","recorded":"invented/filter"},"proofread":{"origin":"unknown"},"jev":{"origin":"recorded","recorded":"invented/jev"}},"proofreading":{"origin":"unknown"},"wording":{"origin":"unknown"},"limits":{"filterStage":{"origin":"unknown"},"autoSkipFilterMaxChars":{"origin":"unknown"},"filterInputCap":{"origin":"unknown"},"filterBatchPosts":{"origin":"unknown"},"filterPostChars":{"origin":"unknown"},"filterTemperature":{"origin":"unknown"},"writerMaxInputChars":{"origin":"unknown"},"postOverheadChars":{"origin":"unknown"},"mechanicalGistChars":{"origin":"unknown"},"maxItemsForWriter":{"origin":"unknown"},"writerPostChars":{"origin":"unknown"},"writerMaxChannels":{"origin":"unknown"},"writerMaxTokens":{"origin":"unknown"},"temperature":{"origin":"unknown"},"sectionIds":{"origin":"unknown"}}}',NULL,NULL);
INSERT INTO analyses (rowid,id,selection_id,kind,status,created_at,snapshot,answer,made_from_id) VALUES (5,'ana_mttvbeg84wosjuoy','sel_mttvb1c0hadke3i9','digest','done','2026-09-09T09:00:17.000Z','{"version":2,"projectName":{"origin":"recorded","recorded":"Night trains"},"topicStatement":{"origin":"recorded","recorded":"Life on harbour walls"},"coverage":{"origin":"unknown"},"filterRules":{"origin":"unknown"},"criteriaFromProject":{"origin":"unknown"},"sections":{"origin":"unknown"},"sourceNote":{"origin":"unknown"},"language":{"origin":"unknown"},"reasoningEffort":{"origin":"unknown"},"window":{"sinceUnix":{"origin":"recorded","recorded":1788339600},"untilUnix":{"origin":"recorded","recorded":1788944400}},"models":{"writer":{"origin":"recorded","recorded":"invented/writer"},"filter":{"origin":"recorded","recorded":"invented/filter"},"proofread":{"origin":"unknown"},"jev":{"origin":"recorded","recorded":"invented/jev"}},"proofreading":{"origin":"unknown"},"wording":{"origin":"unknown"},"limits":{"filterStage":{"origin":"unknown"},"autoSkipFilterMaxChars":{"origin":"unknown"},"filterInputCap":{"origin":"unknown"},"filterBatchPosts":{"origin":"unknown"},"filterPostChars":{"origin":"unknown"},"filterTemperature":{"origin":"unknown"},"writerMaxInputChars":{"origin":"unknown"},"postOverheadChars":{"origin":"unknown"},"mechanicalGistChars":{"origin":"unknown"},"maxItemsForWriter":{"origin":"unknown"},"writerPostChars":{"origin":"unknown"},"writerMaxChannels":{"origin":"unknown"},"writerMaxTokens":{"origin":"unknown"},"temperature":{"origin":"unknown"},"sectionIds":{"origin":"unknown"}}}',NULL,NULL);
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mtlaoag8829dcyls',1,'{"keep":true,"gist":"Invented gist 0: the tide was low.","topic":"shore life","importance":1}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mtlaoag8829dcyls',2,'{"keep":true,"gist":"Invented gist 2: the tide was low.","topic":"shore life","importance":3}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mtlaoag8829dcyls',3,'{"keep":true,"gist":"Invented gist 5: the tide was low.","topic":"shore life","importance":1}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mtlaoag8829dcyls',4,'{"keep":true,"gist":"Invented gist 1: the tide was low.","topic":"shore life","importance":2}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mtlaoag8829dcyls',5,'{"keep":true,"gist":"Invented gist 4: the tide was low.","topic":"shore life","importance":5}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mtlaoag8829dcyls',14,'{"keep":true,"gist":"Invented gist 8: the tide was low.","topic":"shore life","importance":4}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mtlaoag8829dcyls',15,'{"keep":false,"gist":"Invented gist 7: the tide was low.","topic":"shore life","importance":3}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mtlaoag8829dcyls',16,'{"keep":true,"gist":"Invented gist 10: the tide was low.","topic":"shore life","importance":1}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mtlaoag8829dcyls',17,'{"keep":false,"gist":"Invented gist 11: the tide was low.","topic":"shore life","importance":2}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mtlaoag8829dcyls',18,'{"keep":false,"gist":"Invented gist 3: the tide was low.","topic":"shore life","importance":4}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mtlaoag8829dcyls',19,'{"keep":true,"gist":"Invented gist 6: the tide was low.","topic":"shore life","importance":2}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mtlaoag8829dcyls',20,'{"keep":true,"gist":"Invented gist 9: the tide was low.","topic":"shore life","importance":5}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mtlaoag8829dcyls',24,'{"keep":true,"gist":"Invented gist 13: the tide was low.","topic":"shore life","importance":4}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mtlaoag8829dcyls',30,'{"keep":true,"gist":"Invented gist 12: the tide was low.","topic":"shore life","importance":3}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mtlaoag8829dcyls',31,'{"keep":true,"gist":"Invented gist 14: the tide was low.","topic":"shore life","importance":5}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mtmq42146kystct7',38,'{"keep":true,"gist":"Invented gist 0: the tide was low.","topic":"shore life","importance":1}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mtmq42146kystct7',39,'{"keep":true,"gist":"Invented gist 2: the tide was low.","topic":"shore life","importance":3}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mtmq42146kystct7',40,'{"keep":true,"gist":"Invented gist 4: the tide was low.","topic":"shore life","importance":5}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mtmq42146kystct7',41,'{"keep":true,"gist":"Invented gist 1: the tide was low.","topic":"shore life","importance":2}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mtmq42146kystct7',42,'{"keep":false,"gist":"Invented gist 3: the tide was low.","topic":"shore life","importance":4}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mtmq42146kystct7',61,'{"keep":true,"gist":"Invented gist 5: the tide was low.","topic":"shore life","importance":1}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mto5jzs8ds3qnti1',67,'{"keep":true,"gist":"Invented gist 0: the tide was low.","topic":"shore life","importance":1}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mto5jzs8ds3qnti1',68,'{"keep":true,"gist":"Invented gist 2: the tide was low.","topic":"shore life","importance":3}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mto5jzs8ds3qnti1',69,'{"keep":true,"gist":"Invented gist 5: the tide was low.","topic":"shore life","importance":1}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mto5jzs8ds3qnti1',70,'{"keep":true,"gist":"Invented gist 1: the tide was low.","topic":"shore life","importance":2}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mto5jzs8ds3qnti1',71,'{"keep":true,"gist":"Invented gist 4: the tide was low.","topic":"shore life","importance":5}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mto5jzs8ds3qnti1',80,'{"keep":true,"gist":"Invented gist 8: the tide was low.","topic":"shore life","importance":4}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mto5jzs8ds3qnti1',81,'{"keep":false,"gist":"Invented gist 7: the tide was low.","topic":"shore life","importance":3}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mto5jzs8ds3qnti1',82,'{"keep":true,"gist":"Invented gist 10: the tide was low.","topic":"shore life","importance":1}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mto5jzs8ds3qnti1',83,'{"keep":false,"gist":"Invented gist 11: the tide was low.","topic":"shore life","importance":2}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mto5jzs8ds3qnti1',84,'{"keep":false,"gist":"Invented gist 3: the tide was low.","topic":"shore life","importance":4}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mto5jzs8ds3qnti1',85,'{"keep":true,"gist":"Invented gist 6: the tide was low.","topic":"shore life","importance":2}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mto5jzs8ds3qnti1',86,'{"keep":true,"gist":"Invented gist 9: the tide was low.","topic":"shore life","importance":5}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mto5jzs8ds3qnti1',90,'{"keep":true,"gist":"Invented gist 13: the tide was low.","topic":"shore life","importance":4}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mto5jzs8ds3qnti1',96,'{"keep":true,"gist":"Invented gist 12: the tide was low.","topic":"shore life","importance":3}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mto5jzs8ds3qnti1',97,'{"keep":true,"gist":"Invented gist 14: the tide was low.","topic":"shore life","importance":5}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mtpkzug8aclqdhde',104,'{"keep":true,"gist":"Invented gist 0: the tide was low.","topic":"shore life","importance":1}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mtpkzug8aclqdhde',105,'{"keep":true,"gist":"Invented gist 2: the tide was low.","topic":"shore life","importance":3}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mtpkzug8aclqdhde',106,'{"keep":true,"gist":"Invented gist 5: the tide was low.","topic":"shore life","importance":1}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mtpkzug8aclqdhde',107,'{"keep":true,"gist":"Invented gist 1: the tide was low.","topic":"shore life","importance":2}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mtpkzug8aclqdhde',108,'{"keep":true,"gist":"Invented gist 4: the tide was low.","topic":"shore life","importance":5}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mtpkzug8aclqdhde',117,'{"keep":true,"gist":"Invented gist 8: the tide was low.","topic":"shore life","importance":4}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mtpkzug8aclqdhde',118,'{"keep":false,"gist":"Invented gist 7: the tide was low.","topic":"shore life","importance":3}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mtpkzug8aclqdhde',119,'{"keep":true,"gist":"Invented gist 10: the tide was low.","topic":"shore life","importance":1}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mtpkzug8aclqdhde',120,'{"keep":false,"gist":"Invented gist 11: the tide was low.","topic":"shore life","importance":2}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mtpkzug8aclqdhde',121,'{"keep":false,"gist":"Invented gist 3: the tide was low.","topic":"shore life","importance":4}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mtpkzug8aclqdhde',122,'{"keep":true,"gist":"Invented gist 6: the tide was low.","topic":"shore life","importance":2}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mtpkzug8aclqdhde',123,'{"keep":true,"gist":"Invented gist 9: the tide was low.","topic":"shore life","importance":5}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mtpkzug8aclqdhde',127,'{"keep":true,"gist":"Invented gist 13: the tide was low.","topic":"shore life","importance":4}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mtpkzug8aclqdhde',133,'{"keep":true,"gist":"Invented gist 12: the tide was low.","topic":"shore life","importance":3}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mtpkzug8aclqdhde',134,'{"keep":true,"gist":"Invented gist 14: the tide was low.","topic":"shore life","importance":5}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mttvbeg84wosjuoy',167,'{"keep":true,"gist":"Invented gist 0: the tide was low.","topic":"shore life","importance":1}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mttvbeg84wosjuoy',168,'{"keep":true,"gist":"Invented gist 2: the tide was low.","topic":"shore life","importance":3}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mttvbeg84wosjuoy',169,'{"keep":true,"gist":"Invented gist 5: the tide was low.","topic":"shore life","importance":1}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mttvbeg84wosjuoy',170,'{"keep":true,"gist":"Invented gist 1: the tide was low.","topic":"shore life","importance":2}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mttvbeg84wosjuoy',171,'{"keep":true,"gist":"Invented gist 4: the tide was low.","topic":"shore life","importance":5}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mttvbeg84wosjuoy',180,'{"keep":true,"gist":"Invented gist 8: the tide was low.","topic":"shore life","importance":4}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mttvbeg84wosjuoy',181,'{"keep":false,"gist":"Invented gist 7: the tide was low.","topic":"shore life","importance":3}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mttvbeg84wosjuoy',182,'{"keep":true,"gist":"Invented gist 10: the tide was low.","topic":"shore life","importance":1}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mttvbeg84wosjuoy',183,'{"keep":false,"gist":"Invented gist 11: the tide was low.","topic":"shore life","importance":2}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mttvbeg84wosjuoy',184,'{"keep":false,"gist":"Invented gist 3: the tide was low.","topic":"shore life","importance":4}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mttvbeg84wosjuoy',185,'{"keep":true,"gist":"Invented gist 6: the tide was low.","topic":"shore life","importance":2}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mttvbeg84wosjuoy',186,'{"keep":true,"gist":"Invented gist 9: the tide was low.","topic":"shore life","importance":5}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mttvbeg84wosjuoy',190,'{"keep":true,"gist":"Invented gist 13: the tide was low.","topic":"shore life","importance":4}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mttvbeg84wosjuoy',196,'{"keep":true,"gist":"Invented gist 12: the tide was low.","topic":"shore life","importance":3}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mttvbeg84wosjuoy',197,'{"keep":true,"gist":"Invented gist 14: the tide was low.","topic":"shore life","importance":5}');
INSERT INTO run_posts (rowid,run_id) VALUES (1,NULL);
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at,collection_id,selection_id,analysis_id,kind,from_selection_id,comment_set_id) VALUES (1,'run_mtlanxc05ye8g3ry','prj_mtjt2ww00ty3f64o','done','done','{"funnel":{"channelsDiscovered":4,"channelsFetched":4,"channelsExpanded":2,"channelsGatedOut":1,"postsFetched":37,"postsAfterPrefilter":26,"postsAfterJev":15,"postsAfterLlm":12,"postsInDigest":12},"cost":{"jevCalls":4,"jevInputTokens":2800,"jevCostUsd":0.0008,"chatCalls":3,"chatInputTokens":2100,"chatOutputTokens":270,"chatCostUsd":0.0006000000000000001,"totalUsd":0.0014000000000000002},"depthReached":2,"startedAt":"2026-09-03T09:00:00.000Z","finishedAt":"2026-09-03T09:00:21.000Z","durationMs":21000,"llmFilterUsed":true,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"lookbackHours":168,"appVersion":"0.4.0"}',NULL,'dig_mtlaodjc2rcpst0p','2026-09-03T09:00:00.000Z','2026-09-03T09:00:21.000Z','col_mtlanxc0egok6rb7','sel_mtlanxc0ekkj9257','ana_mtlaoag8829dcyls','walk',NULL,NULL);
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at,collection_id,selection_id,analysis_id,kind,from_selection_id,comment_set_id) VALUES (2,'run_mtmq3s00iwad33x4','prj_mtjt2ww00ty3f64o','done','done','{"funnel":{"channelsDiscovered":3,"channelsFetched":3,"channelsExpanded":1,"channelsGatedOut":2,"postsFetched":29,"postsAfterPrefilter":20,"postsAfterJev":6,"postsAfterLlm":5,"postsInDigest":5},"cost":{"jevCalls":2,"jevInputTokens":1400,"jevCostUsd":0.0004,"chatCalls":3,"chatInputTokens":2100,"chatOutputTokens":270,"chatCostUsd":0.0006000000000000001,"totalUsd":0.001},"depthReached":1,"startedAt":"2026-09-04T09:00:00.000Z","finishedAt":"2026-09-04T09:00:17.000Z","durationMs":17000,"llmFilterUsed":true,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"lookbackHours":168,"appVersion":"0.4.0"}',NULL,'dig_mtmq45483ejb8azf','2026-09-04T09:00:00.000Z','2026-09-04T09:00:17.000Z','col_mtmq3s003k0frlpj','sel_mtmq3s00yj8x3ulb','ana_mtmq42146kystct7','walk',NULL,NULL);
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at,collection_id,selection_id,analysis_id,kind,from_selection_id,comment_set_id) VALUES (3,'run_mto5jmo00cnpfr95','prj_mtjt2ww00ty3f64o','failed','failed','{"funnel":{"channelsDiscovered":4,"channelsFetched":4,"channelsExpanded":2,"channelsGatedOut":1,"postsFetched":37,"postsAfterPrefilter":26,"postsAfterJev":15,"postsAfterLlm":12,"postsInDigest":0},"cost":{"jevCalls":4,"jevInputTokens":2800,"jevCostUsd":0.0008,"chatCalls":1,"chatInputTokens":700,"chatOutputTokens":90,"chatCostUsd":0.0002,"totalUsd":0.001},"depthReached":2,"startedAt":"2026-09-05T09:00:00.000Z","finishedAt":"2026-09-05T09:00:19.000Z","durationMs":19000,"llmFilterUsed":true,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"lookbackHours":168,"appVersion":"0.4.0"}','The writer model is down.',NULL,'2026-09-05T09:00:00.000Z','2026-09-05T09:00:19.000Z','col_mto5jmo0hb9enlkl','sel_mto5jmo02ulj4787','ana_mto5jzs8ds3qnti1','walk',NULL,NULL);
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at,collection_id,selection_id,analysis_id,kind,from_selection_id,comment_set_id) VALUES (4,'run_mtpkzhc0yfm65z7h','prj_mtjt2ww00ty3f64o','done','done','{"funnel":{"channelsDiscovered":4,"channelsFetched":4,"channelsExpanded":2,"channelsGatedOut":1,"postsFetched":37,"postsAfterPrefilter":26,"postsAfterJev":15,"postsAfterLlm":12,"postsInDigest":12},"cost":{"jevCalls":4,"jevInputTokens":2800,"jevCostUsd":0.0008,"chatCalls":3,"chatInputTokens":2100,"chatOutputTokens":270,"chatCostUsd":0.0006000000000000001,"totalUsd":0.0014000000000000002},"depthReached":2,"startedAt":"2026-09-06T09:00:00.000Z","finishedAt":"2026-09-06T09:00:21.000Z","durationMs":21000,"llmFilterUsed":true,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"lookbackHours":168,"appVersion":"0.4.0"}',NULL,'dig_mtpkzxjc1sf9ejgt','2026-09-06T09:00:00.000Z','2026-09-06T09:00:21.000Z','col_mtpkzhc0wpktjyfd','sel_mtpkzhc090zbcc5d','ana_mtpkzug8aclqdhde','walk',NULL,NULL);
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at,collection_id,selection_id,analysis_id,kind,from_selection_id,comment_set_id) VALUES (5,'run_mtr0fc00jj6a96y4','prj_mtjv82o0evpld92j','cancelled','cancelled','{"funnel":{"channelsDiscovered":3,"channelsFetched":2,"channelsExpanded":1,"channelsGatedOut":0,"postsFetched":26,"postsAfterPrefilter":19,"postsAfterJev":5,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":1,"jevInputTokens":700,"jevCostUsd":0.0002,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0002},"depthReached":1,"startedAt":"2026-09-07T09:00:00.000Z","finishedAt":"2026-09-07T09:00:06.000Z","durationMs":6000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"lookbackHours":168,"appVersion":"0.4.0"}',NULL,NULL,'2026-09-07T09:00:00.000Z','2026-09-07T09:00:06.000Z','col_mtr0fc00jg4g278k','sel_mtr0fc00wdn6ws74',NULL,'walk',NULL,NULL);
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at,collection_id,selection_id,analysis_id,kind,from_selection_id,comment_set_id) VALUES (6,'run_mtsfv6o0qp05ceu6','prj_mtsdq0w0r069vjv7','failed','failed','{"funnel":{"channelsDiscovered":0,"channelsFetched":0,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":0,"jevInputTokens":0,"jevCostUsd":0,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0},"depthReached":0,"startedAt":"2026-09-08T09:00:00.000Z","finishedAt":"2026-09-08T09:00:01.000Z","durationMs":1000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"lookbackHours":168,"appVersion":"0.4.0"}','None of the seed channels could be resolved.',NULL,'2026-09-08T09:00:00.000Z','2026-09-08T09:00:01.000Z','col_mtsfv6o0p21u0gc1','sel_mtsfv6o0x0p04n5b',NULL,'walk',NULL,NULL);
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at,collection_id,selection_id,analysis_id,kind,from_selection_id,comment_set_id) VALUES (7,'run_mttvb1c0aaayzaro','prj_mtjv82o0evpld92j','done','done','{"funnel":{"channelsDiscovered":4,"channelsFetched":4,"channelsExpanded":2,"channelsGatedOut":1,"postsFetched":37,"postsAfterPrefilter":26,"postsAfterJev":15,"postsAfterLlm":12,"postsInDigest":12},"cost":{"jevCalls":4,"jevInputTokens":2800,"jevCostUsd":0.0008,"chatCalls":3,"chatInputTokens":2100,"chatOutputTokens":270,"chatCostUsd":0.0006000000000000001,"totalUsd":0.0014000000000000002},"depthReached":2,"startedAt":"2026-09-09T09:00:00.000Z","finishedAt":"2026-09-09T09:00:21.000Z","durationMs":21000,"llmFilterUsed":true,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"lookbackHours":168,"appVersion":"0.4.0"}',NULL,'dig_mttvbhjcz03ef91p','2026-09-09T09:00:00.000Z','2026-09-09T09:00:21.000Z','col_mttvb1c0f9hqfsxf','sel_mttvb1c0hadke3i9','ana_mttvbeg84wosjuoy','walk',NULL,NULL);
ALTER TABLE run_posts ADD COLUMN prefilter GENERATED ALWAYS AS (json_extract('{}', 'This database was made or converted by Digestgram 0.4.0 or newer. Start that version. To go back after a conversion, move this database into another folder, together with its -wal and -shm files, and copy the *.backup.sqlite file to where the database was.')) VIRTUAL;
DELETE FROM sqlite_sequence;
INSERT INTO sqlite_sequence (name,seq) VALUES ('run_events',228);
COMMIT;
PRAGMA user_version = 6;
