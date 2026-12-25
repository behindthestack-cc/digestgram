-- Invented data only. Frozen. Made with the code of v0.5.0 (scripts/make-frozen-db-0.5.0.ts in tag v0.9.0) and converted to version 6 by 0.9.0 (#186).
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
INSERT INTO projects (rowid,id,name,brief_json,seeds_json,settings_json,created_at,updated_at,walk_topic_json,comment_questions) VALUES (1,'prj_mx5u5fk011fm9ynu','Rock pools','{"description":"Rock pools: invented","answers":[],"keywords":["tide"],"topicStatement":"Life in rock pools at low tide","coverage":["Tides","Shore animals"],"sections":["What happened","Signals","Notable"],"filterRules":["Drop posts that sell something"],"sourceNote":"Hobby observers."}','[{"tgId":"-1008000001","username":"pool_watch","title":"pool watch","participants":411}]','{"depth":2,"lookbackHours":168,"postsPerChannel":100,"maxChannelsTotal":40,"maxSimilarPerChannel":10,"language":"en"}','2026-12-02T08:00:00.000Z','2026-12-02T08:00:00.000Z',NULL,NULL);
INSERT INTO projects (rowid,id,name,brief_json,seeds_json,settings_json,created_at,updated_at,walk_topic_json,comment_questions) VALUES (2,'prj_mx5walc09lmzpitg','Night trains','{"description":"Night trains: invented","answers":[],"keywords":[],"topicStatement":"Mussels on harbour walls","coverage":["Mussels"],"filterRules":[]}','[{"tgId":"-1008000001","username":"pool_watch","title":"pool watch","participants":411}]','{"depth":1,"lookbackHours":24,"postsPerChannel":100,"maxChannelsTotal":40,"maxSimilarPerChannel":10,"language":"de"}','2026-12-02T09:00:00.000Z','2026-12-10T09:00:00.000Z','{"topicStatement":"The sea shore","coverage":["Tides"]}',NULL);
INSERT INTO projects (rowid,id,name,brief_json,seeds_json,settings_json,created_at,updated_at,walk_topic_json,comment_questions) VALUES (3,'prj_mxbjwu80kr24ozmk','No such seeds','{"description":"No such seeds: invented","answers":[],"keywords":["tide"],"topicStatement":"Nothing","coverage":["Tides","Shore animals"],"sections":["What happened","Signals","Notable"],"filterRules":["Drop posts that sell something"],"sourceNote":"Hobby observers."}','[{"tgId":"-1008000099","username":"nobody_here","title":"nobody here","participants":411}]','{"depth":2,"lookbackHours":168,"postsPerChannel":100,"maxChannelsTotal":40,"maxSimilarPerChannel":10,"language":"en"}','2026-12-06T08:00:00.000Z','2026-12-06T08:00:00.000Z',NULL,NULL);
INSERT INTO projects (rowid,id,name,brief_json,seeds_json,settings_json,created_at,updated_at,walk_topic_json,comment_questions) VALUES (4,'prj_mxmzfnk0dqv1ed16','Never run','{"description":"Never run: invented","answers":[],"keywords":["tide"],"topicStatement":"Life on mudflats","coverage":["Tides","Shore animals"],"sections":["What happened","Signals","Notable"],"filterRules":["Drop posts that sell something"],"sourceNote":"Hobby observers."}','[{"tgId":"-1008000004","username":"quiet_cove","title":"quiet cove","participants":411}]','{"depth":2,"lookbackHours":168,"postsPerChannel":100,"maxChannelsTotal":40,"maxSimilarPerChannel":10,"language":"en"}','2026-12-14T08:00:00.000Z','2026-12-14T08:00:00.000Z',NULL,NULL);
INSERT INTO projects (rowid,id,name,brief_json,seeds_json,settings_json,created_at,updated_at,walk_topic_json,comment_questions) VALUES (5,'prj_mxmzfnk0pgse2clj','Harbour lights','{"description":"Harbour lights: invented","answers":[],"keywords":["tide"],"topicStatement":"Life under the lamps","coverage":["Tides","Shore animals"],"sections":["What happened","Signals","Notable"],"filterRules":["Drop posts that sell something"],"sourceNote":"Hobby observers."}','[{"tgId":"-1008000001","username":"pool_watch","title":"pool watch","participants":411}]','{"depth":2,"lookbackHours":168,"postsPerChannel":100,"maxChannelsTotal":40,"maxSimilarPerChannel":10,"language":"en"}','2026-12-14T08:00:00.000Z','2026-12-14T08:00:00.000Z',NULL,NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1,1,'run_mx7bqg00431bhe7k',1796288400000,'phase','info','Resolving seed channels','{"phase":"resolve_seeds"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2,2,'run_mx7bqg00431bhe7k',1796288401000,'channel','info','pool watch — queued','{"tgId":"-1008000001","title":"pool watch","username":"pool_watch","depth":0,"status":"queued","score":null,"reason":null,"stats":{"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (3,3,'run_mx7bqg00431bhe7k',1796288401000,'phase','info','Walking the bubble','{"phase":"crawl"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (4,4,'run_mx7bqg00431bhe7k',1796288401000,'log','info','Depth 0: 1 channel(s) to read.',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (5,5,'run_mx7bqg00431bhe7k',1796288402000,'channel','info','pool watch — fetched','{"tgId":"-1008000001","title":"pool watch","username":"pool_watch","depth":0,"status":"fetched","score":null,"reason":null,"stats":{"postsFetched":13,"postsAfterPrefilter":8,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (6,6,'run_mx7bqg00431bhe7k',1796288402000,'posts','info','pool watch: 13 posts, 8 after prefilter','{"tgId":"-1008000001","title":"pool watch","fetched":13,"kept":8}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (7,7,'run_mx7bqg00431bhe7k',1796288402000,'phase','info','Classifying posts with Jev','{"phase":"jev"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (8,8,'run_mx7bqg00431bhe7k',1796288404000,'jev','info','Jev batch 1/1: 8 posts classified','{"batch":1,"total":1,"posts":8}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (9,9,'run_mx7bqg00431bhe7k',1796288404000,'jev','success','Jev kept 5 of 8 posts so far, 1 without an answer','{"kept":5,"considered":8,"costUsd":0.0002,"withoutAnswer":1}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (10,10,'run_mx7bqg00431bhe7k',1796288405000,'channel','info','tide notes — queued','{"tgId":"-1008000002","title":"tide notes","username":"tide_notes","depth":1,"status":"queued","score":null,"reason":null,"stats":{"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":522}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (11,11,'run_mx7bqg00431bhe7k',1796288405000,'channel','info','quiet cove — queued','{"tgId":"-1008000004","title":"quiet cove","username":"quiet_cove","depth":1,"status":"queued","score":null,"reason":null,"stats":{"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":744}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (12,12,'run_mx7bqg00431bhe7k',1796288405000,'channel','info','pool watch — expanded','{"tgId":"-1008000001","title":"pool watch","username":"pool_watch","depth":0,"status":"expanded","score":0.728,"reason":null,"stats":{"postsFetched":13,"postsAfterPrefilter":8,"postsAfterJev":5,"meanRelevance":0.6625,"meanSignal":0.6541666666666667,"keptRatio":0.38461538461538464},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (13,13,'run_mx7bqg00431bhe7k',1796288405000,'expand','info','pool watch → 2 new similar channel(s)','{"tgId":"-1008000001","title":"pool watch","added":2,"suggested":2,"score":0.728}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (14,14,'run_mx7bqg00431bhe7k',1796288405000,'phase','info','Walking the bubble','{"phase":"crawl"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (15,15,'run_mx7bqg00431bhe7k',1796288405000,'log','info','Depth 1: 2 channel(s) to read.',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (16,16,'run_mx7bqg00431bhe7k',1796288406000,'channel','info','tide notes — fetched','{"tgId":"-1008000002","title":"tide notes","username":"tide_notes","depth":1,"status":"fetched","score":null,"reason":null,"stats":{"postsFetched":13,"postsAfterPrefilter":11,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":522}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (17,17,'run_mx7bqg00431bhe7k',1796288406000,'posts','info','tide notes: 13 posts, 11 after prefilter','{"tgId":"-1008000002","title":"tide notes","fetched":13,"kept":11}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (18,18,'run_mx7bqg00431bhe7k',1796288407000,'channel','info','quiet cove — fetched','{"tgId":"-1008000004","title":"quiet cove","username":"quiet_cove","depth":1,"status":"fetched","score":null,"reason":null,"stats":{"postsFetched":3,"postsAfterPrefilter":1,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":744}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (19,19,'run_mx7bqg00431bhe7k',1796288407000,'posts','info','quiet cove: 3 posts, 1 after prefilter','{"tgId":"-1008000004","title":"quiet cove","fetched":3,"kept":1}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (20,20,'run_mx7bqg00431bhe7k',1796288407000,'phase','info','Classifying posts with Jev','{"phase":"jev"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (21,21,'run_mx7bqg00431bhe7k',1796288411000,'jev','info','Jev batch 1/2: 8 posts classified','{"batch":1,"total":2,"posts":8}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (22,22,'run_mx7bqg00431bhe7k',1796288411000,'jev','info','Jev batch 2/2: 4 posts classified','{"batch":2,"total":2,"posts":4}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (23,23,'run_mx7bqg00431bhe7k',1796288411000,'jev','success','Jev kept 13 of 12 posts so far, 2 without an answer','{"kept":13,"considered":12,"costUsd":0.0006000000000000001,"withoutAnswer":2}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (24,24,'run_mx7bqg00431bhe7k',1796288412000,'channel','info','shore diary — queued','{"tgId":"7301","title":"shore diary","username":"shore_diary","depth":2,"status":"queued","score":null,"reason":null,"stats":{"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (25,25,'run_mx7bqg00431bhe7k',1796288412000,'channel','info','tide notes — expanded','{"tgId":"-1008000002","title":"tide notes","username":"tide_notes","depth":1,"status":"expanded","score":0.705,"reason":null,"stats":{"postsFetched":13,"postsAfterPrefilter":11,"postsAfterJev":8,"meanRelevance":0.6727272727272727,"meanSignal":0.5636363636363637,"keptRatio":0.6153846153846154},"participants":522}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (26,26,'run_mx7bqg00431bhe7k',1796288412000,'expand','info','tide notes → 1 new similar channel(s)','{"tgId":"-1008000002","title":"tide notes","added":1,"suggested":1,"score":0.705}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (27,27,'run_mx7bqg00431bhe7k',1796288412000,'channel','info','quiet cove — gated_out','{"tgId":"-1008000004","title":"quiet cove","username":"quiet_cove","depth":1,"status":"gated_out","score":0.19,"reason":"only 0 surviving post(s), needs 2","stats":{"postsFetched":3,"postsAfterPrefilter":1,"postsAfterJev":0,"meanRelevance":0.22,"meanSignal":0.26666666666666666,"keptRatio":0},"participants":744}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (28,28,'run_mx7bqg00431bhe7k',1796288412000,'phase','info','Walking the bubble','{"phase":"crawl"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (29,29,'run_mx7bqg00431bhe7k',1796288412000,'log','info','Depth 2: 1 channel(s) to read.',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (30,30,'run_mx7bqg00431bhe7k',1796288413000,'channel','info','shore diary — fetched','{"tgId":"7301","title":"shore diary","username":"shore_diary","depth":2,"status":"fetched","score":null,"reason":null,"stats":{"postsFetched":8,"postsAfterPrefilter":6,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (31,31,'run_mx7bqg00431bhe7k',1796288413000,'posts','info','shore diary: 8 posts, 6 after prefilter','{"tgId":"7301","title":"shore diary","fetched":8,"kept":6}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (32,32,'run_mx7bqg00431bhe7k',1796288413000,'phase','info','Classifying posts with Jev','{"phase":"jev"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (33,33,'run_mx7bqg00431bhe7k',1796288415000,'jev','info','Jev batch 1/1: 6 posts classified','{"batch":1,"total":1,"posts":6}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (34,34,'run_mx7bqg00431bhe7k',1796288415000,'jev','success','Jev kept 15 of 6 posts so far, 2 without an answer','{"kept":15,"considered":6,"costUsd":0.0008,"withoutAnswer":2}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (35,35,'run_mx7bqg00431bhe7k',1796288415000,'channel','info','shore diary — fetched','{"tgId":"7301","title":"shore diary","username":"shore_diary","depth":2,"status":"fetched","score":0.481,"reason":null,"stats":{"postsFetched":8,"postsAfterPrefilter":6,"postsAfterJev":2,"meanRelevance":0.56,"meanSignal":0.3361111111111111,"keptRatio":0.25},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (36,36,'run_mx7bqg00431bhe7k',1796288415000,'phase','info','Filtering with a language model','{"phase":"llm_filter"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (37,37,'run_mx7bqg00431bhe7k',1796288417000,'llm','info','Filter batch 1/1: 12 kept','{"batch":1,"total":1,"kept":12}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (38,38,'run_mx7bqg00431bhe7k',1796288417000,'phase','info','Writing the digest','{"phase":"write"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (39,39,'run_mx7bqg00431bhe7k',1796288419000,'llm','success','Digest written by invented/writer','{"model":"invented/writer","posts":12,"costUsd":0.0002}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (40,40,'run_mx7bqg00431bhe7k',1796288419000,'phase','info','Proofreading the digest','{"phase":"proofread"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (41,41,'run_mx7bqg00431bhe7k',1796288421000,'llm','success','Digest proofread by invented/filter','{"model":"invented/filter","costUsd":0.0002}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (42,42,'run_mx7bqg00431bhe7k',1796288421000,'phase','info','Rendering the document','{"phase":"render"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (43,43,'run_mx7bqg00431bhe7k',1796288421000,'cost','info','Total cost $0.00140','{"cost":{"jevCalls":4,"jevInputTokens":2800,"jevCostUsd":0.0008,"chatCalls":3,"chatInputTokens":2100,"chatOutputTokens":270,"chatCostUsd":0.0006000000000000001,"totalUsd":0.0014000000000000002}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (44,44,'run_mx7bqg00431bhe7k',1796288421000,'done','success','Digest ready (12 posts from 4 channels)','{"digestId":"dig_mx7bqw7c25wezjke","stats":{"funnel":{"channelsDiscovered":4,"channelsFetched":4,"channelsExpanded":2,"channelsGatedOut":1,"postsFetched":37,"postsAfterPrefilter":26,"postsAfterJev":15,"postsAfterLlm":12,"postsInDigest":12},"cost":{"jevCalls":4,"jevInputTokens":2800,"jevCostUsd":0.0008,"chatCalls":3,"chatInputTokens":2100,"chatOutputTokens":270,"chatCostUsd":0.0006000000000000001,"totalUsd":0.0014000000000000002},"depthReached":2,"startedAt":"2026-12-03T09:00:00.000Z","finishedAt":"2026-12-03T09:00:21.000Z","durationMs":21000,"llmFilterUsed":true,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"lookbackHours":168,"appVersion":"0.5.0"}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (45,45,'run_mx8r6ao0horunsfu',1796374800000,'phase','info','Resolving seed channels','{"phase":"resolve_seeds"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (46,46,'run_mx8r6ao0horunsfu',1796374801000,'channel','info','pool watch — queued','{"tgId":"-1008000001","title":"pool watch","username":"pool_watch","depth":0,"status":"queued","score":null,"reason":null,"stats":{"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (47,47,'run_mx8r6ao0horunsfu',1796374801000,'phase','info','Walking the bubble','{"phase":"crawl"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (48,48,'run_mx8r6ao0horunsfu',1796374801000,'log','info','Depth 0: 1 channel(s) to read.',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (49,49,'run_mx8r6ao0horunsfu',1796374802000,'channel','info','pool watch — fetched','{"tgId":"-1008000001","title":"pool watch","username":"pool_watch","depth":0,"status":"fetched","score":null,"reason":null,"stats":{"postsFetched":13,"postsAfterPrefilter":8,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (50,50,'run_mx8r6ao0horunsfu',1796374802000,'posts','info','pool watch: 13 posts, 8 after prefilter','{"tgId":"-1008000001","title":"pool watch","fetched":13,"kept":8}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (51,51,'run_mx8r6ao0horunsfu',1796374802000,'phase','info','Classifying posts with Jev','{"phase":"jev"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (52,52,'run_mx8r6ao0horunsfu',1796374804000,'jev','info','Jev batch 1/1: 8 posts classified','{"batch":1,"total":1,"posts":8}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (53,53,'run_mx8r6ao0horunsfu',1796374804000,'jev','success','Jev kept 5 of 8 posts so far, 1 without an answer','{"kept":5,"considered":8,"costUsd":0.0002,"withoutAnswer":1}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (54,54,'run_mx8r6ao0horunsfu',1796374805000,'channel','info','tide notes — queued','{"tgId":"-1008000002","title":"tide notes","username":"tide_notes","depth":1,"status":"queued","score":null,"reason":null,"stats":{"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":522}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (55,55,'run_mx8r6ao0horunsfu',1796374805000,'channel','info','quiet cove — queued','{"tgId":"-1008000004","title":"quiet cove","username":"quiet_cove","depth":1,"status":"queued","score":null,"reason":null,"stats":{"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":744}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (56,56,'run_mx8r6ao0horunsfu',1796374805000,'channel','info','pool watch — expanded','{"tgId":"-1008000001","title":"pool watch","username":"pool_watch","depth":0,"status":"expanded","score":0.728,"reason":null,"stats":{"postsFetched":13,"postsAfterPrefilter":8,"postsAfterJev":5,"meanRelevance":0.6625,"meanSignal":0.6541666666666667,"keptRatio":0.38461538461538464},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (57,57,'run_mx8r6ao0horunsfu',1796374805000,'expand','info','pool watch → 2 new similar channel(s)','{"tgId":"-1008000001","title":"pool watch","added":2,"suggested":2,"score":0.728}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (58,58,'run_mx8r6ao0horunsfu',1796374805000,'phase','info','Walking the bubble','{"phase":"crawl"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (59,59,'run_mx8r6ao0horunsfu',1796374805000,'log','info','Depth 1: 2 channel(s) to read.',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (60,60,'run_mx8r6ao0horunsfu',1796374806000,'channel','info','tide notes — fetched','{"tgId":"-1008000002","title":"tide notes","username":"tide_notes","depth":1,"status":"fetched","score":null,"reason":null,"stats":{"postsFetched":13,"postsAfterPrefilter":11,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":522}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (61,61,'run_mx8r6ao0horunsfu',1796374806000,'posts','info','tide notes: 13 posts, 11 after prefilter','{"tgId":"-1008000002","title":"tide notes","fetched":13,"kept":11}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (62,62,'run_mx8r6ao0horunsfu',1796374807000,'channel','info','quiet cove — fetched','{"tgId":"-1008000004","title":"quiet cove","username":"quiet_cove","depth":1,"status":"fetched","score":null,"reason":null,"stats":{"postsFetched":3,"postsAfterPrefilter":1,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":744}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (63,63,'run_mx8r6ao0horunsfu',1796374807000,'posts','info','quiet cove: 3 posts, 1 after prefilter','{"tgId":"-1008000004","title":"quiet cove","fetched":3,"kept":1}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (64,64,'run_mx8r6ao0horunsfu',1796374807000,'phase','info','Classifying posts with Jev','{"phase":"jev"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (65,65,'run_mx8r6ao0horunsfu',1796374811000,'jev','warn','Jev batch 1/2 failed: OpenRouter couldn’t be reached or took too long','{"batch":1,"total":2}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (66,66,'run_mx8r6ao0horunsfu',1796374811000,'jev','info','Jev batch 2/2: 4 posts classified','{"batch":2,"total":2,"posts":4}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (67,67,'run_mx8r6ao0horunsfu',1796374811000,'jev','success','Jev kept 6 of 12 posts so far, 10 without an answer','{"kept":6,"considered":12,"costUsd":0.0004,"withoutAnswer":10}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (68,68,'run_mx8r6ao0horunsfu',1796374811000,'channel','info','tide notes — gated_out','{"tgId":"-1008000002","title":"tide notes","username":"tide_notes","depth":1,"status":"gated_out","score":0.111,"reason":"only 1 surviving post(s), needs 2","stats":{"postsFetched":13,"postsAfterPrefilter":11,"postsAfterJev":1,"meanRelevance":0.08363636363636363,"meanSignal":0.06363636363636363,"keptRatio":0.07692307692307693},"participants":522}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (69,69,'run_mx8r6ao0horunsfu',1796374811000,'channel','info','quiet cove — gated_out','{"tgId":"-1008000004","title":"quiet cove","username":"quiet_cove","depth":1,"status":"gated_out","score":0.19,"reason":"only 0 surviving post(s), needs 2","stats":{"postsFetched":3,"postsAfterPrefilter":1,"postsAfterJev":0,"meanRelevance":0.22,"meanSignal":0.26666666666666666,"keptRatio":0},"participants":744}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (70,70,'run_mx8r6ao0horunsfu',1796374811000,'phase','info','Filtering with a language model','{"phase":"llm_filter"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (71,71,'run_mx8r6ao0horunsfu',1796374813000,'llm','info','Filter batch 1/1: 5 kept','{"batch":1,"total":1,"kept":5}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (72,72,'run_mx8r6ao0horunsfu',1796374813000,'phase','info','Writing the digest','{"phase":"write"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (73,73,'run_mx8r6ao0horunsfu',1796374815000,'llm','success','Digest written by invented/writer','{"model":"invented/writer","posts":5,"costUsd":0.0002}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (74,74,'run_mx8r6ao0horunsfu',1796374815000,'phase','info','Proofreading the digest','{"phase":"proofread"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (75,75,'run_mx8r6ao0horunsfu',1796374817000,'llm','success','Digest proofread by invented/filter','{"model":"invented/filter","costUsd":0.0002}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (76,76,'run_mx8r6ao0horunsfu',1796374817000,'phase','info','Rendering the document','{"phase":"render"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (77,77,'run_mx8r6ao0horunsfu',1796374817000,'cost','info','Total cost $0.00100','{"cost":{"jevCalls":2,"jevInputTokens":1400,"jevCostUsd":0.0004,"chatCalls":3,"chatInputTokens":2100,"chatOutputTokens":270,"chatCostUsd":0.0006000000000000001,"totalUsd":0.001}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (78,78,'run_mx8r6ao0horunsfu',1796374817000,'done','success','Digest ready (5 posts from 3 channels)','{"digestId":"dig_mx8r6ns8dihglbc3","stats":{"funnel":{"channelsDiscovered":3,"channelsFetched":3,"channelsExpanded":1,"channelsGatedOut":2,"postsFetched":29,"postsAfterPrefilter":20,"postsAfterJev":6,"postsAfterLlm":5,"postsInDigest":5},"cost":{"jevCalls":2,"jevInputTokens":1400,"jevCostUsd":0.0004,"chatCalls":3,"chatInputTokens":2100,"chatOutputTokens":270,"chatCostUsd":0.0006000000000000001,"totalUsd":0.001},"depthReached":1,"startedAt":"2026-12-04T09:00:00.000Z","finishedAt":"2026-12-04T09:00:17.000Z","durationMs":17000,"llmFilterUsed":true,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"lookbackHours":168,"appVersion":"0.5.0"}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (79,79,'run_mxa6m5c0ouma4svy',1796461200000,'phase','info','Resolving seed channels','{"phase":"resolve_seeds"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (80,80,'run_mxa6m5c0ouma4svy',1796461201000,'channel','info','pool watch — queued','{"tgId":"-1008000001","title":"pool watch","username":"pool_watch","depth":0,"status":"queued","score":null,"reason":null,"stats":{"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (81,81,'run_mxa6m5c0ouma4svy',1796461201000,'phase','info','Walking the bubble','{"phase":"crawl"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (82,82,'run_mxa6m5c0ouma4svy',1796461201000,'log','info','Depth 0: 1 channel(s) to read.',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (83,83,'run_mxa6m5c0ouma4svy',1796461202000,'channel','info','pool watch — fetched','{"tgId":"-1008000001","title":"pool watch","username":"pool_watch","depth":0,"status":"fetched","score":null,"reason":null,"stats":{"postsFetched":13,"postsAfterPrefilter":8,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (84,84,'run_mxa6m5c0ouma4svy',1796461202000,'posts','info','pool watch: 13 posts, 8 after prefilter','{"tgId":"-1008000001","title":"pool watch","fetched":13,"kept":8}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (85,85,'run_mxa6m5c0ouma4svy',1796461202000,'phase','info','Classifying posts with Jev','{"phase":"jev"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (86,86,'run_mxa6m5c0ouma4svy',1796461204000,'jev','info','Jev batch 1/1: 8 posts classified','{"batch":1,"total":1,"posts":8}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (87,87,'run_mxa6m5c0ouma4svy',1796461204000,'jev','success','Jev kept 5 of 8 posts so far, 1 without an answer','{"kept":5,"considered":8,"costUsd":0.0002,"withoutAnswer":1}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (88,88,'run_mxa6m5c0ouma4svy',1796461204000,'error','warn','Run cancelled','{"digestId":null,"stats":{"funnel":{"channelsDiscovered":1,"channelsFetched":1,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":13,"postsAfterPrefilter":8,"postsAfterJev":5,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":1,"jevInputTokens":700,"jevCostUsd":0.0002,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0002},"depthReached":0,"startedAt":"2026-12-05T09:00:00.000Z","finishedAt":"2026-12-05T09:00:04.000Z","durationMs":4000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"lookbackHours":168,"appVersion":"0.5.0","walkTopic":{"selectionId":"sel_mxa6m5c06mgfc68j"}}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (89,89,'run_mxbm20002ljlvncn',1796547600000,'phase','info','Resolving seed channels','{"phase":"resolve_seeds"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (90,90,'run_mxbm20002ljlvncn',1796547601000,'log','warn','Seed @nobody_here could not be resolved: No channel nobody_here',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (91,91,'run_mxbm20002ljlvncn',1796547601000,'error','error','None of the seed channels could be resolved.',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (92,92,'run_mxbm20002ljlvncn',1796547601000,'error','error','None of the seed channels could be resolved.','{"digestId":null,"stats":{"funnel":{"channelsDiscovered":0,"channelsFetched":0,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":0,"jevInputTokens":0,"jevCostUsd":0,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0},"depthReached":0,"startedAt":"2026-12-06T09:00:00.000Z","finishedAt":"2026-12-06T09:00:01.000Z","durationMs":1000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"lookbackHours":168,"appVersion":"0.5.0"}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (93,93,'run_mxd1huo0g8z6ym4v',1796634000000,'phase','info','Resolving seed channels','{"phase":"resolve_seeds"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (94,94,'run_mxd1huo0g8z6ym4v',1796634001000,'channel','info','pool watch — queued','{"tgId":"-1008000001","title":"pool watch","username":"pool_watch","depth":0,"status":"queued","score":null,"reason":null,"stats":{"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (95,95,'run_mxd1huo0g8z6ym4v',1796634001000,'phase','info','Walking the bubble','{"phase":"crawl"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (96,96,'run_mxd1huo0g8z6ym4v',1796634001000,'log','info','Depth 0: 1 channel(s) to read.',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (97,97,'run_mxd1huo0g8z6ym4v',1796634002000,'channel','info','pool watch — fetched','{"tgId":"-1008000001","title":"pool watch","username":"pool_watch","depth":0,"status":"fetched","score":null,"reason":null,"stats":{"postsFetched":13,"postsAfterPrefilter":8,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (98,98,'run_mxd1huo0g8z6ym4v',1796634002000,'posts','info','pool watch: 13 posts, 8 after prefilter','{"tgId":"-1008000001","title":"pool watch","fetched":13,"kept":8}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (99,99,'run_mxd1huo0g8z6ym4v',1796634002000,'phase','info','Classifying posts with Jev','{"phase":"jev"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (100,100,'run_mxd1huo0g8z6ym4v',1796634004000,'jev','info','Jev batch 1/1: 8 posts classified','{"batch":1,"total":1,"posts":8}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (101,101,'run_mxd1huo0g8z6ym4v',1796634004000,'jev','success','Jev kept 5 of 8 posts so far, 1 without an answer','{"kept":5,"considered":8,"costUsd":0.0002,"withoutAnswer":1}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (102,102,'run_mxd1huo0g8z6ym4v',1796634005000,'channel','info','tide notes — queued','{"tgId":"-1008000002","title":"tide notes","username":"tide_notes","depth":1,"status":"queued","score":null,"reason":null,"stats":{"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":522}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (103,103,'run_mxd1huo0g8z6ym4v',1796634005000,'channel','info','quiet cove — queued','{"tgId":"-1008000004","title":"quiet cove","username":"quiet_cove","depth":1,"status":"queued","score":null,"reason":null,"stats":{"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":744}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (104,104,'run_mxd1huo0g8z6ym4v',1796634005000,'channel','info','pool watch — expanded','{"tgId":"-1008000001","title":"pool watch","username":"pool_watch","depth":0,"status":"expanded","score":0.728,"reason":null,"stats":{"postsFetched":13,"postsAfterPrefilter":8,"postsAfterJev":5,"meanRelevance":0.6625,"meanSignal":0.6541666666666667,"keptRatio":0.38461538461538464},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (105,105,'run_mxd1huo0g8z6ym4v',1796634005000,'expand','info','pool watch → 2 new similar channel(s)','{"tgId":"-1008000001","title":"pool watch","added":2,"suggested":2,"score":0.728}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (106,106,'run_mxd1huo0g8z6ym4v',1796634005000,'phase','info','Walking the bubble','{"phase":"crawl"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (107,107,'run_mxd1huo0g8z6ym4v',1796634005000,'log','info','Depth 1: 2 channel(s) to read.',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (108,108,'run_mxd1huo0g8z6ym4v',1796634006000,'channel','info','tide notes — fetched','{"tgId":"-1008000002","title":"tide notes","username":"tide_notes","depth":1,"status":"fetched","score":null,"reason":null,"stats":{"postsFetched":13,"postsAfterPrefilter":11,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":522}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (109,109,'run_mxd1huo0g8z6ym4v',1796634006000,'posts','info','tide notes: 13 posts, 11 after prefilter','{"tgId":"-1008000002","title":"tide notes","fetched":13,"kept":11}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (110,110,'run_mxd1huo0g8z6ym4v',1796634007000,'channel','info','quiet cove — fetched','{"tgId":"-1008000004","title":"quiet cove","username":"quiet_cove","depth":1,"status":"fetched","score":null,"reason":null,"stats":{"postsFetched":3,"postsAfterPrefilter":1,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":744}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (111,111,'run_mxd1huo0g8z6ym4v',1796634007000,'posts','info','quiet cove: 3 posts, 1 after prefilter','{"tgId":"-1008000004","title":"quiet cove","fetched":3,"kept":1}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (112,112,'run_mxd1huo0g8z6ym4v',1796634007000,'phase','info','Classifying posts with Jev','{"phase":"jev"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (113,113,'run_mxd1huo0g8z6ym4v',1796634011000,'jev','info','Jev batch 1/2: 8 posts classified','{"batch":1,"total":2,"posts":8}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (114,114,'run_mxd1huo0g8z6ym4v',1796634011000,'jev','info','Jev batch 2/2: 4 posts classified','{"batch":2,"total":2,"posts":4}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (115,115,'run_mxd1huo0g8z6ym4v',1796634011000,'jev','success','Jev kept 13 of 12 posts so far, 2 without an answer','{"kept":13,"considered":12,"costUsd":0.0006000000000000001,"withoutAnswer":2}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (116,116,'run_mxd1huo0g8z6ym4v',1796634012000,'channel','info','shore diary — queued','{"tgId":"7301","title":"shore diary","username":"shore_diary","depth":2,"status":"queued","score":null,"reason":null,"stats":{"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (117,117,'run_mxd1huo0g8z6ym4v',1796634012000,'channel','info','tide notes — expanded','{"tgId":"-1008000002","title":"tide notes","username":"tide_notes","depth":1,"status":"expanded","score":0.705,"reason":null,"stats":{"postsFetched":13,"postsAfterPrefilter":11,"postsAfterJev":8,"meanRelevance":0.6727272727272727,"meanSignal":0.5636363636363637,"keptRatio":0.6153846153846154},"participants":522}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (118,118,'run_mxd1huo0g8z6ym4v',1796634012000,'expand','info','tide notes → 1 new similar channel(s)','{"tgId":"-1008000002","title":"tide notes","added":1,"suggested":1,"score":0.705}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (119,119,'run_mxd1huo0g8z6ym4v',1796634012000,'channel','info','quiet cove — gated_out','{"tgId":"-1008000004","title":"quiet cove","username":"quiet_cove","depth":1,"status":"gated_out","score":0.19,"reason":"only 0 surviving post(s), needs 2","stats":{"postsFetched":3,"postsAfterPrefilter":1,"postsAfterJev":0,"meanRelevance":0.22,"meanSignal":0.26666666666666666,"keptRatio":0},"participants":744}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (120,120,'run_mxd1huo0g8z6ym4v',1796634012000,'phase','info','Walking the bubble','{"phase":"crawl"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (121,121,'run_mxd1huo0g8z6ym4v',1796634012000,'log','info','Depth 2: 1 channel(s) to read.',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (122,122,'run_mxd1huo0g8z6ym4v',1796634013000,'channel','info','shore diary — fetched','{"tgId":"7301","title":"shore diary","username":"shore_diary","depth":2,"status":"fetched","score":null,"reason":null,"stats":{"postsFetched":8,"postsAfterPrefilter":6,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (123,123,'run_mxd1huo0g8z6ym4v',1796634013000,'posts','info','shore diary: 8 posts, 6 after prefilter','{"tgId":"7301","title":"shore diary","fetched":8,"kept":6}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (124,124,'run_mxd1huo0g8z6ym4v',1796634013000,'phase','info','Classifying posts with Jev','{"phase":"jev"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (125,125,'run_mxd1huo0g8z6ym4v',1796634015000,'jev','info','Jev batch 1/1: 6 posts classified','{"batch":1,"total":1,"posts":6}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (126,126,'run_mxd1huo0g8z6ym4v',1796634015000,'jev','success','Jev kept 15 of 6 posts so far, 2 without an answer','{"kept":15,"considered":6,"costUsd":0.0008,"withoutAnswer":2}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (127,127,'run_mxd1huo0g8z6ym4v',1796634015000,'channel','info','shore diary — fetched','{"tgId":"7301","title":"shore diary","username":"shore_diary","depth":2,"status":"fetched","score":0.481,"reason":null,"stats":{"postsFetched":8,"postsAfterPrefilter":6,"postsAfterJev":2,"meanRelevance":0.56,"meanSignal":0.3361111111111111,"keptRatio":0.25},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (128,128,'run_mxd1huo0g8z6ym4v',1796634015000,'phase','info','Judging the stored posts','{"phase":"select"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (129,129,'run_mxd1huo0g8z6ym4v',1796634015000,'phase','info','Classifying posts with Jev','{"phase":"jev"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (130,130,'run_mxd1huo0g8z6ym4v',1796634015000,'log','info','Asking Jev about 26 posts; 0 stored answers are used again.',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (131,131,'run_mxd1huo0g8z6ym4v',1796634023000,'jev','info','Jev batch 1/4: 8 posts classified','{"batch":1,"total":4,"posts":8}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (132,132,'run_mxd1huo0g8z6ym4v',1796634023000,'jev','info','Jev batch 2/4: 8 posts classified','{"batch":2,"total":4,"posts":8}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (133,133,'run_mxd1huo0g8z6ym4v',1796634023000,'jev','info','Jev batch 3/4: 8 posts classified','{"batch":3,"total":4,"posts":8}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (134,134,'run_mxd1huo0g8z6ym4v',1796634023000,'jev','info','Jev batch 4/4: 2 posts classified','{"batch":4,"total":4,"posts":2}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (135,135,'run_mxd1huo0g8z6ym4v',1796634023000,'phase','info','Filtering with a language model','{"phase":"llm_filter"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (136,136,'run_mxd1huo0g8z6ym4v',1796634025000,'llm','info','Filter batch 1/1: 12 kept','{"batch":1,"total":1,"kept":12}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (137,137,'run_mxd1huo0g8z6ym4v',1796634025000,'phase','info','Writing the digest','{"phase":"write"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (138,138,'run_mxd1huo0g8z6ym4v',1796634027000,'llm','success','Digest written by invented/writer','{"model":"invented/writer","posts":12,"costUsd":0.0002}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (139,139,'run_mxd1huo0g8z6ym4v',1796634027000,'phase','info','Proofreading the digest','{"phase":"proofread"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (140,140,'run_mxd1huo0g8z6ym4v',1796634029000,'llm','success','Digest proofread by invented/filter','{"model":"invented/filter","costUsd":0.0002}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (141,141,'run_mxd1huo0g8z6ym4v',1796634029000,'phase','info','Rendering the document','{"phase":"render"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (142,142,'run_mxd1huo0g8z6ym4v',1796634029000,'cost','info','Total cost $0.00220','{"cost":{"jevCalls":8,"jevInputTokens":5600,"jevCostUsd":0.0016000000000000003,"chatCalls":3,"chatInputTokens":2100,"chatOutputTokens":270,"chatCostUsd":0.0006000000000000001,"totalUsd":0.0022000000000000006}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (143,143,'run_mxd1huo0g8z6ym4v',1796634029000,'done','success','Digest ready (12 posts from 4 channels)','{"digestId":"dig_mxd1ih1kgq4burkp","stats":{"funnel":{"channelsDiscovered":4,"channelsFetched":4,"channelsExpanded":2,"channelsGatedOut":1,"postsFetched":37,"postsAfterPrefilter":26,"postsAfterJev":15,"postsAfterLlm":12,"postsInDigest":12},"cost":{"jevCalls":8,"jevInputTokens":5600,"jevCostUsd":0.0016000000000000003,"chatCalls":3,"chatInputTokens":2100,"chatOutputTokens":270,"chatCostUsd":0.0006000000000000001,"totalUsd":0.0022000000000000006},"depthReached":2,"startedAt":"2026-12-07T09:00:00.000Z","finishedAt":"2026-12-07T09:00:29.000Z","durationMs":29000,"llmFilterUsed":true,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"lookbackHours":168,"appVersion":"0.5.0","walkTopic":{"selectionId":"sel_mxd1huo0xvndmo41","asked":{"kept":15,"jevCalls":4,"jevInputTokens":2800,"jevCostUsd":0.0008}},"estimate":{"posts":26,"requests":4,"reused":0,"costUsd":0.00034318}}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (144,144,'run_mxegxpc0nmywctmm',1796720400000,'phase','info','Judging the stored posts','{"phase":"select"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (145,145,'run_mxegxpc0nmywctmm',1796720400000,'cost','info','Total cost $0.00','{"cost":{"jevCalls":0,"jevInputTokens":0,"jevCostUsd":0,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (146,146,'run_mxegxpc0nmywctmm',1796720400000,'done','success','Selection ready: 20 of 37 posts kept','{"digestId":null,"stats":{"funnel":{"channelsDiscovered":0,"channelsFetched":0,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":37,"postsAfterPrefilter":26,"postsAfterJev":20,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":0,"jevInputTokens":0,"jevCostUsd":0,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0},"depthReached":0,"startedAt":"2026-12-08T09:00:00.000Z","finishedAt":"2026-12-08T09:00:00.000Z","durationMs":0,"llmFilterUsed":false,"models":{"planner":"","filter":"","writer":"","jev":"invented/jev"},"appVersion":"0.5.0"}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (147,147,'run_mxej2v40c94j5vyh',1796724000000,'phase','info','Judging the stored posts','{"phase":"select"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (148,148,'run_mxej2v40c94j5vyh',1796724000000,'phase','info','Classifying posts with Jev','{"phase":"jev"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (149,149,'run_mxej2v40c94j5vyh',1796724000000,'log','info','Asking Jev about 26 posts; 0 stored answers are used again.',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (150,150,'run_mxej2v40c94j5vyh',1796724008000,'jev','info','Jev batch 1/4: 8 posts classified','{"batch":1,"total":4,"posts":8}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (151,151,'run_mxej2v40c94j5vyh',1796724008000,'jev','info','Jev batch 2/4: 8 posts classified','{"batch":2,"total":4,"posts":8}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (152,152,'run_mxej2v40c94j5vyh',1796724008000,'jev','info','Jev batch 3/4: 8 posts classified','{"batch":3,"total":4,"posts":8}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (153,153,'run_mxej2v40c94j5vyh',1796724008000,'jev','info','Jev batch 4/4: 2 posts classified','{"batch":4,"total":4,"posts":2}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (154,154,'run_mxej2v40c94j5vyh',1796724008000,'cost','info','Total cost $0.00080','{"cost":{"jevCalls":4,"jevInputTokens":2800,"jevCostUsd":0.0008,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0008}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (155,155,'run_mxej2v40c94j5vyh',1796724008000,'done','success','Selection ready: 20 of 37 posts kept','{"digestId":null,"stats":{"funnel":{"channelsDiscovered":0,"channelsFetched":0,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":37,"postsAfterPrefilter":26,"postsAfterJev":20,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":4,"jevInputTokens":2800,"jevCostUsd":0.0008,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0008},"depthReached":0,"startedAt":"2026-12-08T10:00:00.000Z","finishedAt":"2026-12-08T10:00:08.000Z","durationMs":8000,"llmFilterUsed":false,"models":{"planner":"","filter":"","writer":"","jev":"invented/jev"},"appVersion":"0.5.0","estimate":{"posts":26,"requests":4,"reused":0,"costUsd":0.00034358333333333333}}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (156,156,'run_mxel80w0d2y9qj2x',1796727600000,'phase','info','Judging the stored posts','{"phase":"select"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (157,157,'run_mxel80w0d2y9qj2x',1796727600000,'cost','info','Total cost $0.00','{"cost":{"jevCalls":0,"jevInputTokens":0,"jevCostUsd":0,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (158,158,'run_mxel80w0d2y9qj2x',1796727600000,'done','success','Selection ready: 13 of 37 posts kept','{"digestId":null,"stats":{"funnel":{"channelsDiscovered":0,"channelsFetched":0,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":37,"postsAfterPrefilter":22,"postsAfterJev":13,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":0,"jevInputTokens":0,"jevCostUsd":0,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0},"depthReached":0,"startedAt":"2026-12-08T11:00:00.000Z","finishedAt":"2026-12-08T11:00:00.000Z","durationMs":0,"llmFilterUsed":false,"models":{"planner":"","filter":"","writer":"","jev":"invented/jev"},"appVersion":"0.5.0"}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (159,159,'run_mxend6o07fr4ktmk',1796731200000,'phase','info','Judging the stored posts','{"phase":"select"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (160,160,'run_mxend6o07fr4ktmk',1796731200000,'phase','info','Classifying posts with Jev','{"phase":"jev"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (161,161,'run_mxend6o07fr4ktmk',1796731200000,'log','info','Asking Jev about 26 posts; 0 stored answers are used again.',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (162,162,'run_mxend6o07fr4ktmk',1796731208000,'jev','info','Jev batch 1/4: 8 posts classified','{"batch":1,"total":4,"posts":8}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (163,163,'run_mxend6o07fr4ktmk',1796731208000,'jev','info','Jev batch 2/4: 8 posts classified','{"batch":2,"total":4,"posts":8}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (164,164,'run_mxend6o07fr4ktmk',1796731208000,'jev','info','Jev batch 3/4: 8 posts classified','{"batch":3,"total":4,"posts":8}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (165,165,'run_mxend6o07fr4ktmk',1796731208000,'jev','info','Jev batch 4/4: 2 posts classified','{"batch":4,"total":4,"posts":2}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (166,166,'run_mxend6o07fr4ktmk',1796731208000,'error','warn','Run cancelled','{"digestId":null,"stats":{"funnel":{"channelsDiscovered":0,"channelsFetched":0,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":4,"jevInputTokens":2800,"jevCostUsd":0.0008,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0008},"depthReached":0,"startedAt":"2026-12-08T12:00:00.000Z","finishedAt":"2026-12-08T12:00:08.000Z","durationMs":8000,"llmFilterUsed":false,"models":{"planner":"","filter":"","writer":"","jev":"invented/jev"},"appVersion":"0.5.0","estimate":{"posts":26,"requests":4,"reused":0,"costUsd":0.0003430333333333333}}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (167,167,'run_mxfwdk00c5lbdxsh',1796806800000,'phase','info','Filtering with a language model','{"phase":"llm_filter"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (168,168,'run_mxfwdk00c5lbdxsh',1796806802000,'llm','info','Filter batch 1/1: 15 kept','{"batch":1,"total":1,"kept":15}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (169,169,'run_mxfwdk00c5lbdxsh',1796806802000,'phase','info','Writing the digest','{"phase":"write"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (170,170,'run_mxfwdk00c5lbdxsh',1796806804000,'llm','success','Digest written by invented/writer','{"model":"invented/writer","posts":15,"costUsd":0.0002}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (171,171,'run_mxfwdk00c5lbdxsh',1796806804000,'phase','info','Proofreading the digest','{"phase":"proofread"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (172,172,'run_mxfwdk00c5lbdxsh',1796806806000,'llm','success','Digest proofread by invented/filter','{"model":"invented/filter","costUsd":0.0002}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (173,173,'run_mxfwdk00c5lbdxsh',1796806806000,'phase','info','Rendering the document','{"phase":"render"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (174,174,'run_mxfwdk00c5lbdxsh',1796806806000,'cost','info','Total cost $0.00060','{"cost":{"jevCalls":0,"jevInputTokens":0,"jevCostUsd":0,"chatCalls":3,"chatInputTokens":2100,"chatOutputTokens":270,"chatCostUsd":0.0006000000000000001,"totalUsd":0.0006000000000000001}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (175,175,'run_mxfwdk00c5lbdxsh',1796806806000,'done','success','Digest ready (15 posts from 4 channels)','{"digestId":"dig_mxfwdomoounp7x0w","stats":{"funnel":{"channelsDiscovered":4,"channelsFetched":4,"channelsExpanded":2,"channelsGatedOut":1,"postsFetched":37,"postsAfterPrefilter":26,"postsAfterJev":20,"postsAfterLlm":15,"postsInDigest":15},"cost":{"jevCalls":0,"jevInputTokens":0,"jevCostUsd":0,"chatCalls":3,"chatInputTokens":2100,"chatOutputTokens":270,"chatCostUsd":0.0006000000000000001,"totalUsd":0.0006000000000000001},"depthReached":2,"startedAt":"2026-12-09T09:00:00.000Z","finishedAt":"2026-12-09T09:00:06.000Z","durationMs":6000,"llmFilterUsed":true,"models":{"planner":"","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.5.0"}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (176,176,'run_mxfyips0kl4p0cvi',1796810400000,'phase','info','Filtering with a language model','{"phase":"llm_filter"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (177,177,'run_mxfyips0kl4p0cvi',1796810402000,'llm','info','Filter batch 1/1: 15 kept','{"batch":1,"total":1,"kept":15}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (178,178,'run_mxfyips0kl4p0cvi',1796810402000,'phase','info','Writing the digest','{"phase":"write"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (179,179,'run_mxfyips0kl4p0cvi',1796810404000,'llm','success','Digest written by invented/writer','{"model":"invented/writer","posts":15,"costUsd":0.0002}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (180,180,'run_mxfyips0kl4p0cvi',1796810404000,'phase','info','Proofreading the digest','{"phase":"proofread"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (181,181,'run_mxfyips0kl4p0cvi',1796810406000,'llm','success','Digest proofread by invented/filter','{"model":"invented/filter","costUsd":0.0002}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (182,182,'run_mxfyips0kl4p0cvi',1796810406000,'phase','info','Rendering the document','{"phase":"render"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (183,183,'run_mxfyips0kl4p0cvi',1796810406000,'cost','info','Total cost $0.00060','{"cost":{"jevCalls":0,"jevInputTokens":0,"jevCostUsd":0,"chatCalls":3,"chatInputTokens":2100,"chatOutputTokens":270,"chatCostUsd":0.0006000000000000001,"totalUsd":0.0006000000000000001}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (184,184,'run_mxfyips0kl4p0cvi',1796810406000,'done','success','Digest ready (15 posts from 4 channels)','{"digestId":"dig_mxfyiueog2nd08u6","stats":{"funnel":{"channelsDiscovered":4,"channelsFetched":4,"channelsExpanded":2,"channelsGatedOut":1,"postsFetched":37,"postsAfterPrefilter":26,"postsAfterJev":20,"postsAfterLlm":15,"postsInDigest":15},"cost":{"jevCalls":0,"jevInputTokens":0,"jevCostUsd":0,"chatCalls":3,"chatInputTokens":2100,"chatOutputTokens":270,"chatCostUsd":0.0006000000000000001,"totalUsd":0.0006000000000000001},"depthReached":2,"startedAt":"2026-12-09T10:00:00.000Z","finishedAt":"2026-12-09T10:00:06.000Z","durationMs":6000,"llmFilterUsed":true,"models":{"planner":"","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.5.0"}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (185,185,'run_mxg0nvk0fu8vbur7',1796814000000,'phase','info','Filtering with a language model','{"phase":"llm_filter"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (186,186,'run_mxg0nvk0fu8vbur7',1796814002000,'llm','info','Filter batch 1/1: 10 kept','{"batch":1,"total":1,"kept":10}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (187,187,'run_mxg0nvk0fu8vbur7',1796814002000,'phase','info','Writing the digest','{"phase":"write"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (188,188,'run_mxg0nvk0fu8vbur7',1796814004000,'error','error','The writer model is down.',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (189,189,'run_mxg0nvk0fu8vbur7',1796814004000,'error','error','The writer model is down.','{"digestId":null,"stats":{"funnel":{"channelsDiscovered":4,"channelsFetched":4,"channelsExpanded":2,"channelsGatedOut":1,"postsFetched":37,"postsAfterPrefilter":22,"postsAfterJev":13,"postsAfterLlm":10,"postsInDigest":0},"cost":{"jevCalls":0,"jevInputTokens":0,"jevCostUsd":0,"chatCalls":1,"chatInputTokens":700,"chatOutputTokens":90,"chatCostUsd":0.0002,"totalUsd":0.0002},"depthReached":2,"startedAt":"2026-12-09T11:00:00.000Z","finishedAt":"2026-12-09T11:00:04.000Z","durationMs":4000,"llmFilterUsed":true,"models":{"planner":"","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.5.0"}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (190,190,'run_mxir99c030hjedcd',1796979600000,'phase','info','Resolving seed channels','{"phase":"resolve_seeds"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (191,191,'run_mxir99c030hjedcd',1796979601000,'channel','info','pool watch — queued','{"tgId":"-1008000001","title":"pool watch","username":"pool_watch","depth":0,"status":"queued","score":null,"reason":null,"stats":{"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (192,192,'run_mxir99c030hjedcd',1796979601000,'phase','info','Walking the bubble','{"phase":"crawl"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (193,193,'run_mxir99c030hjedcd',1796979601000,'log','info','Depth 0: 1 channel(s) to read.',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (194,194,'run_mxir99c030hjedcd',1796979602000,'channel','info','pool watch — fetched','{"tgId":"-1008000001","title":"pool watch","username":"pool_watch","depth":0,"status":"fetched","score":null,"reason":null,"stats":{"postsFetched":13,"postsAfterPrefilter":8,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (195,195,'run_mxir99c030hjedcd',1796979602000,'posts','info','pool watch: 13 posts, 8 after prefilter','{"tgId":"-1008000001","title":"pool watch","fetched":13,"kept":8}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (196,196,'run_mxir99c030hjedcd',1796979602000,'phase','info','Classifying posts with Jev','{"phase":"jev"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (197,197,'run_mxir99c030hjedcd',1796979604000,'jev','info','Jev batch 1/1: 8 posts classified','{"batch":1,"total":1,"posts":8}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (198,198,'run_mxir99c030hjedcd',1796979604000,'jev','success','Jev kept 5 of 8 posts so far, 1 without an answer','{"kept":5,"considered":8,"costUsd":0.0002,"withoutAnswer":1}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (199,199,'run_mxir99c030hjedcd',1796979605000,'channel','info','tide notes — queued','{"tgId":"-1008000002","title":"tide notes","username":"tide_notes","depth":1,"status":"queued","score":null,"reason":null,"stats":{"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":522}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (200,200,'run_mxir99c030hjedcd',1796979605000,'channel','info','quiet cove — queued','{"tgId":"-1008000004","title":"quiet cove","username":"quiet_cove","depth":1,"status":"queued","score":null,"reason":null,"stats":{"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":744}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (201,201,'run_mxir99c030hjedcd',1796979605000,'channel','info','pool watch — expanded','{"tgId":"-1008000001","title":"pool watch","username":"pool_watch","depth":0,"status":"expanded","score":0.728,"reason":null,"stats":{"postsFetched":13,"postsAfterPrefilter":8,"postsAfterJev":5,"meanRelevance":0.6625,"meanSignal":0.6541666666666667,"keptRatio":0.38461538461538464},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (202,202,'run_mxir99c030hjedcd',1796979605000,'expand','info','pool watch → 2 new similar channel(s)','{"tgId":"-1008000001","title":"pool watch","added":2,"suggested":2,"score":0.728}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (203,203,'run_mxir99c030hjedcd',1796979605000,'phase','info','Walking the bubble','{"phase":"crawl"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (204,204,'run_mxir99c030hjedcd',1796979605000,'log','info','Depth 1: 2 channel(s) to read.',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (205,205,'run_mxir99c030hjedcd',1796979606000,'channel','info','tide notes — fetched','{"tgId":"-1008000002","title":"tide notes","username":"tide_notes","depth":1,"status":"fetched","score":null,"reason":null,"stats":{"postsFetched":13,"postsAfterPrefilter":11,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":522}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (206,206,'run_mxir99c030hjedcd',1796979606000,'posts','info','tide notes: 13 posts, 11 after prefilter','{"tgId":"-1008000002","title":"tide notes","fetched":13,"kept":11}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (207,207,'run_mxir99c030hjedcd',1796979607000,'channel','info','quiet cove — fetched','{"tgId":"-1008000004","title":"quiet cove","username":"quiet_cove","depth":1,"status":"fetched","score":null,"reason":null,"stats":{"postsFetched":3,"postsAfterPrefilter":1,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":744}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (208,208,'run_mxir99c030hjedcd',1796979607000,'posts','info','quiet cove: 3 posts, 1 after prefilter','{"tgId":"-1008000004","title":"quiet cove","fetched":3,"kept":1}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (209,209,'run_mxir99c030hjedcd',1796979607000,'phase','info','Classifying posts with Jev','{"phase":"jev"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (210,210,'run_mxir99c030hjedcd',1796979611000,'jev','info','Jev batch 1/2: 8 posts classified','{"batch":1,"total":2,"posts":8}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (211,211,'run_mxir99c030hjedcd',1796979611000,'jev','info','Jev batch 2/2: 4 posts classified','{"batch":2,"total":2,"posts":4}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (212,212,'run_mxir99c030hjedcd',1796979611000,'jev','success','Jev kept 13 of 12 posts so far, 2 without an answer','{"kept":13,"considered":12,"costUsd":0.0006000000000000001,"withoutAnswer":2}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (213,213,'run_mxir99c030hjedcd',1796979612000,'channel','info','shore diary — queued','{"tgId":"7301","title":"shore diary","username":"shore_diary","depth":2,"status":"queued","score":null,"reason":null,"stats":{"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (214,214,'run_mxir99c030hjedcd',1796979612000,'channel','info','tide notes — expanded','{"tgId":"-1008000002","title":"tide notes","username":"tide_notes","depth":1,"status":"expanded","score":0.705,"reason":null,"stats":{"postsFetched":13,"postsAfterPrefilter":11,"postsAfterJev":8,"meanRelevance":0.6727272727272727,"meanSignal":0.5636363636363637,"keptRatio":0.6153846153846154},"participants":522}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (215,215,'run_mxir99c030hjedcd',1796979612000,'expand','info','tide notes → 1 new similar channel(s)','{"tgId":"-1008000002","title":"tide notes","added":1,"suggested":1,"score":0.705}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (216,216,'run_mxir99c030hjedcd',1796979612000,'channel','info','quiet cove — gated_out','{"tgId":"-1008000004","title":"quiet cove","username":"quiet_cove","depth":1,"status":"gated_out","score":0.19,"reason":"only 0 surviving post(s), needs 2","stats":{"postsFetched":3,"postsAfterPrefilter":1,"postsAfterJev":0,"meanRelevance":0.22,"meanSignal":0.26666666666666666,"keptRatio":0},"participants":744}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (217,217,'run_mxir99c030hjedcd',1796979612000,'phase','info','Walking the bubble','{"phase":"crawl"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (218,218,'run_mxir99c030hjedcd',1796979612000,'log','info','Depth 2: 1 channel(s) to read.',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (219,219,'run_mxir99c030hjedcd',1796979613000,'channel','info','shore diary — fetched','{"tgId":"7301","title":"shore diary","username":"shore_diary","depth":2,"status":"fetched","score":null,"reason":null,"stats":{"postsFetched":8,"postsAfterPrefilter":6,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (220,220,'run_mxir99c030hjedcd',1796979613000,'posts','info','shore diary: 8 posts, 6 after prefilter','{"tgId":"7301","title":"shore diary","fetched":8,"kept":6}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (221,221,'run_mxir99c030hjedcd',1796979613000,'phase','info','Classifying posts with Jev','{"phase":"jev"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (222,222,'run_mxir99c030hjedcd',1796979615000,'jev','info','Jev batch 1/1: 6 posts classified','{"batch":1,"total":1,"posts":6}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (223,223,'run_mxir99c030hjedcd',1796979615000,'jev','success','Jev kept 15 of 6 posts so far, 2 without an answer','{"kept":15,"considered":6,"costUsd":0.0008,"withoutAnswer":2}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (224,224,'run_mxir99c030hjedcd',1796979615000,'channel','info','shore diary — fetched','{"tgId":"7301","title":"shore diary","username":"shore_diary","depth":2,"status":"fetched","score":0.481,"reason":null,"stats":{"postsFetched":8,"postsAfterPrefilter":6,"postsAfterJev":2,"meanRelevance":0.56,"meanSignal":0.3361111111111111,"keptRatio":0.25},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (225,225,'run_mxir99c030hjedcd',1796979615000,'phase','info','Filtering with a language model','{"phase":"llm_filter"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (226,226,'run_mxir99c030hjedcd',1796979617000,'llm','info','Filter batch 1/1: 12 kept','{"batch":1,"total":1,"kept":12}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (227,227,'run_mxir99c030hjedcd',1796979617000,'phase','info','Writing the digest','{"phase":"write"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (228,228,'run_mxir99c030hjedcd',1796979619000,'llm','success','Digest written by invented/writer','{"model":"invented/writer","posts":12,"costUsd":0.0002}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (229,229,'run_mxir99c030hjedcd',1796979619000,'phase','info','Proofreading the digest','{"phase":"proofread"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (230,230,'run_mxir99c030hjedcd',1796979621000,'llm','success','Digest proofread by invented/filter','{"model":"invented/filter","costUsd":0.0002}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (231,231,'run_mxir99c030hjedcd',1796979621000,'phase','info','Rendering the document','{"phase":"render"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (232,232,'run_mxir99c030hjedcd',1796979621000,'cost','info','Total cost $0.00140','{"cost":{"jevCalls":4,"jevInputTokens":2800,"jevCostUsd":0.0008,"chatCalls":3,"chatInputTokens":2100,"chatOutputTokens":270,"chatCostUsd":0.0006000000000000001,"totalUsd":0.0014000000000000002}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (233,233,'run_mxir99c030hjedcd',1796979621000,'done','success','Digest ready (12 posts from 4 channels)','{"digestId":"dig_mxir9pjc6ky4dvnw","stats":{"funnel":{"channelsDiscovered":4,"channelsFetched":4,"channelsExpanded":2,"channelsGatedOut":1,"postsFetched":37,"postsAfterPrefilter":26,"postsAfterJev":15,"postsAfterLlm":12,"postsInDigest":12},"cost":{"jevCalls":4,"jevInputTokens":2800,"jevCostUsd":0.0008,"chatCalls":3,"chatInputTokens":2100,"chatOutputTokens":270,"chatCostUsd":0.0006000000000000001,"totalUsd":0.0014000000000000002},"depthReached":2,"startedAt":"2026-12-11T09:00:00.000Z","finishedAt":"2026-12-11T09:00:21.000Z","durationMs":21000,"llmFilterUsed":true,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"lookbackHours":168,"appVersion":"0.5.0"}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (234,234,'run_mxitef40e4m7n3ct',1796983200000,'phase','info','Judging the stored posts','{"phase":"select"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (235,235,'run_mxitef40e4m7n3ct',1796983200000,'cost','info','Total cost $0.00','{"cost":{"jevCalls":0,"jevInputTokens":0,"jevCostUsd":0,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (236,236,'run_mxitef40e4m7n3ct',1796983200000,'done','success','Selection ready: 17 of 37 posts kept','{"digestId":null,"stats":{"funnel":{"channelsDiscovered":0,"channelsFetched":0,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":37,"postsAfterPrefilter":26,"postsAfterJev":17,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":0,"jevInputTokens":0,"jevCostUsd":0,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0},"depthReached":0,"startedAt":"2026-12-11T10:00:00.000Z","finishedAt":"2026-12-11T10:00:00.000Z","durationMs":0,"llmFilterUsed":false,"models":{"planner":"","filter":"","writer":"","jev":"invented/jev"},"appVersion":"0.5.0"}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (237,237,'run_mxivjkw02uj924ue',1796986800000,'phase','info','Judging the stored posts','{"phase":"select"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (238,238,'run_mxivjkw02uj924ue',1796986800000,'cost','info','Total cost $0.00','{"cost":{"jevCalls":0,"jevInputTokens":0,"jevCostUsd":0,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (239,239,'run_mxivjkw02uj924ue',1796986800000,'done','success','Selection ready: 16 of 37 posts kept','{"digestId":null,"stats":{"funnel":{"channelsDiscovered":0,"channelsFetched":0,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":37,"postsAfterPrefilter":26,"postsAfterJev":16,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":0,"jevInputTokens":0,"jevCostUsd":0,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0},"depthReached":0,"startedAt":"2026-12-11T11:00:00.000Z","finishedAt":"2026-12-11T11:00:00.000Z","durationMs":0,"llmFilterUsed":false,"models":{"planner":"","filter":"","writer":"","jev":"invented/jev"},"appVersion":"0.5.0"}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (240,240,'run_mxixoqo0rz6gx15d',1796990400000,'phase','info','Judging the stored posts','{"phase":"select"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (241,241,'run_mxixoqo0rz6gx15d',1796990400000,'cost','info','Total cost $0.00','{"cost":{"jevCalls":0,"jevInputTokens":0,"jevCostUsd":0,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (242,242,'run_mxixoqo0rz6gx15d',1796990400000,'done','success','Selection ready: 14 of 37 posts kept','{"digestId":null,"stats":{"funnel":{"channelsDiscovered":0,"channelsFetched":0,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":37,"postsAfterPrefilter":26,"postsAfterJev":14,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":0,"jevInputTokens":0,"jevCostUsd":0,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0},"depthReached":0,"startedAt":"2026-12-11T12:00:00.000Z","finishedAt":"2026-12-11T12:00:00.000Z","durationMs":0,"llmFilterUsed":false,"models":{"planner":"","filter":"","writer":"","jev":"invented/jev"},"appVersion":"0.5.0"}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (243,243,'run_mxk6p400svjy5hut',1797066000000,'phase','info','Judging the stored posts','{"phase":"select"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (244,244,'run_mxk6p400svjy5hut',1797066000000,'phase','info','Classifying posts with Jev','{"phase":"jev"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (245,245,'run_mxk6p400svjy5hut',1797066000000,'log','info','Asking Jev about 10 posts; 10 stored answers are used again.',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (246,246,'run_mxk6p400svjy5hut',1797066004000,'jev','info','Jev batch 1/2: 8 posts classified','{"batch":1,"total":2,"posts":8}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (247,247,'run_mxk6p400svjy5hut',1797066004000,'jev','info','Jev batch 2/2: 2 posts classified','{"batch":2,"total":2,"posts":2}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (248,248,'run_mxk6p400svjy5hut',1797066004000,'cost','info','Total cost $0.00040','{"cost":{"jevCalls":2,"jevInputTokens":1400,"jevCostUsd":0.0004,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0004}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (249,249,'run_mxk6p400svjy5hut',1797066004000,'done','success','Selection ready: 13 of 29 posts kept','{"digestId":null,"stats":{"funnel":{"channelsDiscovered":0,"channelsFetched":0,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":29,"postsAfterPrefilter":20,"postsAfterJev":13,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":2,"jevInputTokens":1400,"jevCostUsd":0.0004,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0004},"depthReached":0,"startedAt":"2026-12-12T09:00:00.000Z","finishedAt":"2026-12-12T09:00:04.000Z","durationMs":4000,"llmFilterUsed":false,"models":{"planner":"","filter":"","writer":"","jev":"invented/jev"},"appVersion":"0.5.0","estimate":{"posts":10,"requests":2,"reused":10,"costUsd":0.00013322083333333333}}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (250,250,'run_mxk8u9s0z91iba2j',1797069600000,'phase','info','Filtering with a language model','{"phase":"llm_filter"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (251,251,'run_mxk8u9s0z91iba2j',1797069602000,'llm','info','Filter batch 1/1: 10 kept','{"batch":1,"total":1,"kept":10}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (252,252,'run_mxk8u9s0z91iba2j',1797069602000,'error','warn','Run cancelled','{"digestId":null,"stats":{"funnel":{"channelsDiscovered":3,"channelsFetched":3,"channelsExpanded":1,"channelsGatedOut":2,"postsFetched":29,"postsAfterPrefilter":20,"postsAfterJev":13,"postsAfterLlm":10,"postsInDigest":0},"cost":{"jevCalls":0,"jevInputTokens":0,"jevCostUsd":0,"chatCalls":1,"chatInputTokens":700,"chatOutputTokens":90,"chatCostUsd":0.0002,"totalUsd":0.0002},"depthReached":1,"startedAt":"2026-12-12T10:00:00.000Z","finishedAt":"2026-12-12T10:00:02.000Z","durationMs":2000,"llmFilterUsed":true,"models":{"planner":"","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.5.0"}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (253,253,'run_mxlm4yo0fv9drsh6',1797152400000,'phase','info','Resolving seed channels','{"phase":"resolve_seeds"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (254,254,'run_mxlm4yo0fv9drsh6',1797152401000,'channel','info','pool watch — queued','{"tgId":"-1008000001","title":"pool watch","username":"pool_watch","depth":0,"status":"queued","score":null,"reason":null,"stats":{"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (255,255,'run_mxlm4yo0fv9drsh6',1797152401000,'phase','info','Walking the bubble','{"phase":"crawl"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (256,256,'run_mxlm4yo0fv9drsh6',1797152401000,'log','info','Depth 0: 1 channel(s) to read.',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (257,257,'run_mxlm4yo0fv9drsh6',1797152402000,'channel','info','pool watch — fetched','{"tgId":"-1008000001","title":"pool watch","username":"pool_watch","depth":0,"status":"fetched","score":null,"reason":null,"stats":{"postsFetched":13,"postsAfterPrefilter":8,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (258,258,'run_mxlm4yo0fv9drsh6',1797152402000,'posts','info','pool watch: 13 posts, 8 after prefilter','{"tgId":"-1008000001","title":"pool watch","fetched":13,"kept":8}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (259,259,'run_mxlm4yo0fv9drsh6',1797152402000,'phase','info','Classifying posts with Jev','{"phase":"jev"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (260,260,'run_mxlm4yo0fv9drsh6',1797152402000,'jev','success','Jev kept 8 of 8 posts so far','{"kept":8,"considered":8,"costUsd":0}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (261,261,'run_mxlm4yo0fv9drsh6',1797152403000,'channel','info','tide notes — queued','{"tgId":"-1008000002","title":"tide notes","username":"tide_notes","depth":1,"status":"queued","score":null,"reason":null,"stats":{"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":522}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (262,262,'run_mxlm4yo0fv9drsh6',1797152403000,'channel','info','quiet cove — queued','{"tgId":"-1008000004","title":"quiet cove","username":"quiet_cove","depth":1,"status":"queued","score":null,"reason":null,"stats":{"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":744}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (263,263,'run_mxlm4yo0fv9drsh6',1797152403000,'channel','info','pool watch — expanded','{"tgId":"-1008000001","title":"pool watch","username":"pool_watch","depth":0,"status":"expanded","score":1,"reason":null,"stats":{"postsFetched":13,"postsAfterPrefilter":8,"postsAfterJev":8,"meanRelevance":1,"meanSignal":1,"keptRatio":0.6153846153846154},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (264,264,'run_mxlm4yo0fv9drsh6',1797152403000,'expand','info','pool watch → 2 new similar channel(s)','{"tgId":"-1008000001","title":"pool watch","added":2,"suggested":2,"score":1}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (265,265,'run_mxlm4yo0fv9drsh6',1797152403000,'phase','info','Walking the bubble','{"phase":"crawl"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (266,266,'run_mxlm4yo0fv9drsh6',1797152403000,'log','info','Depth 1: 2 channel(s) to read.',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (267,267,'run_mxlm4yo0fv9drsh6',1797152404000,'channel','info','tide notes — fetched','{"tgId":"-1008000002","title":"tide notes","username":"tide_notes","depth":1,"status":"fetched","score":null,"reason":null,"stats":{"postsFetched":13,"postsAfterPrefilter":11,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":522}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (268,268,'run_mxlm4yo0fv9drsh6',1797152404000,'posts','info','tide notes: 13 posts, 11 after prefilter','{"tgId":"-1008000002","title":"tide notes","fetched":13,"kept":11}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (269,269,'run_mxlm4yo0fv9drsh6',1797152405000,'channel','info','quiet cove — fetched','{"tgId":"-1008000004","title":"quiet cove","username":"quiet_cove","depth":1,"status":"fetched","score":null,"reason":null,"stats":{"postsFetched":3,"postsAfterPrefilter":1,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":744}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (270,270,'run_mxlm4yo0fv9drsh6',1797152405000,'posts','info','quiet cove: 3 posts, 1 after prefilter','{"tgId":"-1008000004","title":"quiet cove","fetched":3,"kept":1}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (271,271,'run_mxlm4yo0fv9drsh6',1797152405000,'phase','info','Classifying posts with Jev','{"phase":"jev"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (272,272,'run_mxlm4yo0fv9drsh6',1797152405000,'jev','success','Jev kept 20 of 12 posts so far','{"kept":20,"considered":12,"costUsd":0}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (273,273,'run_mxlm4yo0fv9drsh6',1797152406000,'channel','info','shore diary — queued','{"tgId":"7301","title":"shore diary","username":"shore_diary","depth":2,"status":"queued","score":null,"reason":null,"stats":{"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (274,274,'run_mxlm4yo0fv9drsh6',1797152406000,'channel','info','tide notes — expanded','{"tgId":"-1008000002","title":"tide notes","username":"tide_notes","depth":1,"status":"expanded","score":1,"reason":null,"stats":{"postsFetched":13,"postsAfterPrefilter":11,"postsAfterJev":11,"meanRelevance":1,"meanSignal":1,"keptRatio":0.8461538461538461},"participants":522}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (275,275,'run_mxlm4yo0fv9drsh6',1797152406000,'expand','info','tide notes → 1 new similar channel(s)','{"tgId":"-1008000002","title":"tide notes","added":1,"suggested":1,"score":1}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (276,276,'run_mxlm4yo0fv9drsh6',1797152406000,'channel','info','quiet cove — gated_out','{"tgId":"-1008000004","title":"quiet cove","username":"quiet_cove","depth":1,"status":"gated_out","score":0.85,"reason":"only 1 surviving post(s), needs 2","stats":{"postsFetched":3,"postsAfterPrefilter":1,"postsAfterJev":1,"meanRelevance":1,"meanSignal":1,"keptRatio":0.3333333333333333},"participants":744}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (277,277,'run_mxlm4yo0fv9drsh6',1797152406000,'phase','info','Walking the bubble','{"phase":"crawl"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (278,278,'run_mxlm4yo0fv9drsh6',1797152406000,'log','info','Depth 2: 1 channel(s) to read.',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (279,279,'run_mxlm4yo0fv9drsh6',1797152407000,'channel','info','shore diary — fetched','{"tgId":"7301","title":"shore diary","username":"shore_diary","depth":2,"status":"fetched","score":null,"reason":null,"stats":{"postsFetched":8,"postsAfterPrefilter":6,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (280,280,'run_mxlm4yo0fv9drsh6',1797152407000,'posts','info','shore diary: 8 posts, 6 after prefilter','{"tgId":"7301","title":"shore diary","fetched":8,"kept":6}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (281,281,'run_mxlm4yo0fv9drsh6',1797152407000,'phase','info','Classifying posts with Jev','{"phase":"jev"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (282,282,'run_mxlm4yo0fv9drsh6',1797152407000,'jev','success','Jev kept 26 of 6 posts so far','{"kept":26,"considered":6,"costUsd":0}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (283,283,'run_mxlm4yo0fv9drsh6',1797152407000,'channel','info','shore diary — fetched','{"tgId":"7301","title":"shore diary","username":"shore_diary","depth":2,"status":"fetched","score":1,"reason":null,"stats":{"postsFetched":8,"postsAfterPrefilter":6,"postsAfterJev":6,"meanRelevance":1,"meanSignal":1,"keptRatio":0.75},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (284,284,'run_mxlm4yo0fv9drsh6',1797152407000,'phase','info','Filtering with a language model','{"phase":"llm_filter"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (285,285,'run_mxlm4yo0fv9drsh6',1797152411000,'llm','info','Filter batch 1/2: 15 kept','{"batch":1,"total":2,"kept":15}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (286,286,'run_mxlm4yo0fv9drsh6',1797152411000,'llm','info','Filter batch 2/2: 5 kept','{"batch":2,"total":2,"kept":5}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (287,287,'run_mxlm4yo0fv9drsh6',1797152411000,'phase','info','Writing the digest','{"phase":"write"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (288,288,'run_mxlm4yo0fv9drsh6',1797152413000,'llm','success','Digest written by invented/writer','{"model":"invented/writer","posts":20,"costUsd":0.0002}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (289,289,'run_mxlm4yo0fv9drsh6',1797152413000,'phase','info','Proofreading the digest','{"phase":"proofread"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (290,290,'run_mxlm4yo0fv9drsh6',1797152415000,'llm','success','Digest proofread by invented/filter','{"model":"invented/filter","costUsd":0.0002}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (291,291,'run_mxlm4yo0fv9drsh6',1797152415000,'phase','info','Rendering the document','{"phase":"render"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (292,292,'run_mxlm4yo0fv9drsh6',1797152415000,'cost','info','Total cost $0.00080','{"cost":{"jevCalls":0,"jevInputTokens":0,"jevCostUsd":0,"chatCalls":4,"chatInputTokens":2800,"chatOutputTokens":360,"chatCostUsd":0.0008,"totalUsd":0.0008}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (293,293,'run_mxlm4yo0fv9drsh6',1797152415000,'done','success','Digest ready (20 posts from 4 channels)','{"digestId":"dig_mxlm5a8otj0pi3t4","stats":{"funnel":{"channelsDiscovered":4,"channelsFetched":4,"channelsExpanded":2,"channelsGatedOut":1,"postsFetched":37,"postsAfterPrefilter":26,"postsAfterJev":26,"postsAfterLlm":20,"postsInDigest":20},"cost":{"jevCalls":0,"jevInputTokens":0,"jevCostUsd":0,"chatCalls":4,"chatInputTokens":2800,"chatOutputTokens":360,"chatCostUsd":0.0008,"totalUsd":0.0008},"depthReached":2,"startedAt":"2026-12-13T09:00:00.000Z","finishedAt":"2026-12-13T09:00:15.000Z","durationMs":15000,"llmFilterUsed":true,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"lookbackHours":168,"appVersion":"0.5.0"}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (294,294,'run_mxn1ktc0u7yu8twz',1797238800000,'phase','info','Resolving seed channels','{"phase":"resolve_seeds"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (295,295,'run_mxn1ktc0u7yu8twz',1797238801000,'channel','info','pool watch — queued','{"tgId":"-1008000001","title":"pool watch","username":"pool_watch","depth":0,"status":"queued","score":null,"reason":null,"stats":{"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (296,296,'run_mxn1ktc0u7yu8twz',1797238801000,'phase','info','Walking the bubble','{"phase":"crawl"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (297,297,'run_mxn1ktc0u7yu8twz',1797238801000,'log','info','Depth 0: 1 channel(s) to read.',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (298,298,'run_mxn1ktc0u7yu8twz',1797238802000,'channel','info','pool watch — fetched','{"tgId":"-1008000001","title":"pool watch","username":"pool_watch","depth":0,"status":"fetched","score":null,"reason":null,"stats":{"postsFetched":13,"postsAfterPrefilter":8,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (299,299,'run_mxn1ktc0u7yu8twz',1797238802000,'posts','info','pool watch: 13 posts, 8 after prefilter','{"tgId":"-1008000001","title":"pool watch","fetched":13,"kept":8}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (300,300,'run_mxn1ktc0u7yu8twz',1797238802000,'phase','info','Classifying posts with Jev','{"phase":"jev"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (301,301,'run_mxn1ktc0u7yu8twz',1797238804000,'jev','info','Jev batch 1/1: 8 posts classified','{"batch":1,"total":1,"posts":8}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (302,302,'run_mxn1ktc0u7yu8twz',1797238804000,'jev','success','Jev kept 5 of 8 posts so far, 1 without an answer','{"kept":5,"considered":8,"costUsd":0.0002,"withoutAnswer":1}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (303,303,'run_mxn1ktc0u7yu8twz',1797238805000,'channel','info','tide notes — queued','{"tgId":"-1008000002","title":"tide notes","username":"tide_notes","depth":1,"status":"queued","score":null,"reason":null,"stats":{"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":522}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (304,304,'run_mxn1ktc0u7yu8twz',1797238805000,'channel','info','quiet cove — queued','{"tgId":"-1008000004","title":"quiet cove","username":"quiet_cove","depth":1,"status":"queued","score":null,"reason":null,"stats":{"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":744}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (305,305,'run_mxn1ktc0u7yu8twz',1797238805000,'channel','info','pool watch — expanded','{"tgId":"-1008000001","title":"pool watch","username":"pool_watch","depth":0,"status":"expanded","score":0.728,"reason":null,"stats":{"postsFetched":13,"postsAfterPrefilter":8,"postsAfterJev":5,"meanRelevance":0.6625,"meanSignal":0.6541666666666667,"keptRatio":0.38461538461538464},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (306,306,'run_mxn1ktc0u7yu8twz',1797238805000,'expand','info','pool watch → 2 new similar channel(s)','{"tgId":"-1008000001","title":"pool watch","added":2,"suggested":2,"score":0.728}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (307,307,'run_mxn1ktc0u7yu8twz',1797238805000,'phase','info','Walking the bubble','{"phase":"crawl"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (308,308,'run_mxn1ktc0u7yu8twz',1797238805000,'log','info','Depth 1: 2 channel(s) to read.',NULL);
INSERT INTO digests (rowid,id,project_id,run_id,title,subtitle,summary,html,doc_json,meta_json,created_at,analysis_id) VALUES (1,'dig_mx7bqw7c25wezjke','prj_mx5u5fk011fm9ynu','run_mx7bqg00431bhe7k','Low tide, full pools','What the invented channels saw','Anemones, limpets and a mussel colony showed up as the water drew back.','<!doctype html>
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
      <span>2026-11-26 09:00 UTC → 2026-12-03 09:00 UTC</span>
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
<figure class="quote"><blockquote>Up by a third since spring.</blockquote><cite><a href="https://t.me/pool_watch/496" target="_blank" rel="noopener noreferrer">pool watch</a> · 2026-11-30 09:00 UTC</cite></figure>
</section>
  <section id="notable">
<h2>Worth opening</h2>
<ol class="notable"><li><a href="https://t.me/pool_watch/496" target="_blank" rel="noopener noreferrer">pool watch</a>
            <span class="why">The first count.</span>
            <span class="meta">2026-11-30 09:00 UTC · 372 views</span></li></ol>
</section>
  <section id="sources">
<h2>Sources</h2>
<ol class="sources"><li><a href="https://t.me/pool_watch/496" target="_blank" rel="noopener noreferrer">pool watch</a>
            <span class="meta">2026-11-30 09:00 UTC · 372 views</span>
            <p class="excerpt">سجل مقياس المد في الميناء انخفاضاً غير معتاد هذا الصباح وظهرت الصخور المغطاة بالمحار</p></li></ol>
</section>

  <footer class="colophon">
    <dl>
      <dt>Topic</dt><dd>Life in rock pools at low tide</dd>
      <dt>Funnel</dt><dd>37 posts read → 12 in digest</dd>
      <dt>Models</dt><dd>invented/writer · invented/filter · invented/jev</dd>
      <dt>Cost</dt><dd>$0.00140</dd>
      <dt>Generated</dt><dd>2026-12-03 09:00 UTC</dd>
    </dl>
  </footer>
</article>
</body>
</html>','{"title":"Low tide, full pools","subtitle":"What the invented channels saw","summary":"Anemones, limpets and a mussel colony showed up as the water drew back.","themes":["tides","shore life"],"sections":[{"id":"what_happened","heading":"What happened","blocks":[{"type":"paragraph","text":"An anemone ledge was **uncovered**."},{"type":"quote","text":"Up by a third since spring.","postId":"-1008000001:496"}]}],"notable":[{"postId":"-1008000001:496","why":"The first count."}]}','{"projectName":"Rock pools","topicStatement":"Life in rock pools at low tide","windowFrom":"2026-11-26 09:00 UTC","windowTo":"2026-12-03 09:00 UTC","channelsCount":4,"postsConsidered":37,"postsInDigest":12,"models":{"writer":"invented/writer","filter":"invented/filter","jev":"invented/jev"},"costUsd":0.0014000000000000002,"generatedAt":"2026-12-03 09:00 UTC","depth":2,"appVersion":"0.5.0"}','2026-12-03T09:00:21.000Z','ana_mx7bqt48isxiap4r');
INSERT INTO digests (rowid,id,project_id,run_id,title,subtitle,summary,html,doc_json,meta_json,created_at,analysis_id) VALUES (2,'dig_mx8r6ns8dihglbc3','prj_mx5u5fk011fm9ynu','run_mx8r6ao0horunsfu','Low tide, full pools','What the invented channels saw','Anemones, limpets and a mussel colony showed up as the water drew back.','<!doctype html>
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
      <span>2026-11-27 09:00 UTC → 2026-12-04 09:00 UTC</span>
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
<figure class="quote"><blockquote>Up by a third since spring.</blockquote><cite><a href="https://t.me/pool_watch/498" target="_blank" rel="noopener noreferrer">pool watch</a> · 2026-12-01 11:00 UTC</cite></figure>
</section>
  <section id="notable">
<h2>Worth opening</h2>
<ol class="notable"><li><a href="https://t.me/pool_watch/498" target="_blank" rel="noopener noreferrer">pool watch</a>
            <span class="why">The first count.</span>
            <span class="meta">2026-12-01 11:00 UTC · 386 views</span></li></ol>
</section>
  <section id="sources">
<h2>Sources</h2>
<ol class="sources"><li><a href="https://t.me/pool_watch/498" target="_blank" rel="noopener noreferrer">pool watch</a>
            <span class="meta">2026-12-01 11:00 UTC · 386 views</span>
            <p class="excerpt">Во время отлива на камнях у маяка нашли колонию мидий, которой ещё весной здесь не было</p></li></ol>
</section>

  <footer class="colophon">
    <dl>
      <dt>Topic</dt><dd>Life in rock pools at low tide</dd>
      <dt>Funnel</dt><dd>29 posts read → 5 in digest</dd>
      <dt>Models</dt><dd>invented/writer · invented/filter · invented/jev</dd>
      <dt>Cost</dt><dd>$0.00100</dd>
      <dt>Generated</dt><dd>2026-12-04 09:00 UTC</dd>
    </dl>
  </footer>
</article>
</body>
</html>','{"title":"Low tide, full pools","subtitle":"What the invented channels saw","summary":"Anemones, limpets and a mussel colony showed up as the water drew back.","themes":["tides","shore life"],"sections":[{"id":"what_happened","heading":"What happened","blocks":[{"type":"paragraph","text":"An anemone ledge was **uncovered**."},{"type":"quote","text":"Up by a third since spring.","postId":"-1008000001:498"}]}],"notable":[{"postId":"-1008000001:498","why":"The first count."}]}','{"projectName":"Rock pools","topicStatement":"Life in rock pools at low tide","windowFrom":"2026-11-27 09:00 UTC","windowTo":"2026-12-04 09:00 UTC","channelsCount":3,"postsConsidered":29,"postsInDigest":5,"models":{"writer":"invented/writer","filter":"invented/filter","jev":"invented/jev"},"costUsd":0.001,"generatedAt":"2026-12-04 09:00 UTC","depth":1,"appVersion":"0.5.0"}','2026-12-04T09:00:17.000Z','ana_mx8r6kp4wt0npy9r');
INSERT INTO digests (rowid,id,project_id,run_id,title,subtitle,summary,html,doc_json,meta_json,created_at,analysis_id) VALUES (3,'dig_mxd1ih1kgq4burkp','prj_mx5walc09lmzpitg','run_mxd1huo0g8z6ym4v','Low tide, full pools','What the invented channels saw','Anemones, limpets and a mussel colony showed up as the water drew back.','<!doctype html>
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
      <span>2026-11-30 09:00 UTC → 2026-12-07 09:00 UTC</span>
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
<figure class="quote"><blockquote>Up by a third since spring.</blockquote><cite><a href="https://t.me/pool_watch/496" target="_blank" rel="noopener noreferrer">pool watch</a> · 2026-12-04 09:00 UTC</cite></figure>
</section>
  <section id="notable">
<h2>Worth opening</h2>
<ol class="notable"><li><a href="https://t.me/pool_watch/496" target="_blank" rel="noopener noreferrer">pool watch</a>
            <span class="why">The first count.</span>
            <span class="meta">2026-12-04 09:00 UTC · 372 views</span></li></ol>
</section>
  <section id="sources">
<h2>Sources</h2>
<ol class="sources"><li><a href="https://t.me/pool_watch/496" target="_blank" rel="noopener noreferrer">pool watch</a>
            <span class="meta">2026-12-04 09:00 UTC · 372 views</span>
            <p class="excerpt">سجل مقياس المد في الميناء انخفاضاً غير معتاد هذا الصباح وظهرت الصخور المغطاة بالمحار</p></li></ol>
</section>

  <footer class="colophon">
    <dl>
      <dt>Topic</dt><dd>Life on harbour walls</dd>
      <dt>Funnel</dt><dd>37 posts read → 12 in digest</dd>
      <dt>Models</dt><dd>invented/writer · invented/filter · invented/jev</dd>
      <dt>Cost</dt><dd>$0.00220</dd>
      <dt>Generated</dt><dd>2026-12-07 09:00 UTC</dd>
    </dl>
  </footer>
</article>
</body>
</html>','{"title":"Low tide, full pools","subtitle":"What the invented channels saw","summary":"Anemones, limpets and a mussel colony showed up as the water drew back.","themes":["tides","shore life"],"sections":[{"id":"what_happened","heading":"What happened","blocks":[{"type":"paragraph","text":"An anemone ledge was **uncovered**."},{"type":"quote","text":"Up by a third since spring.","postId":"-1008000001:496"}]}],"notable":[{"postId":"-1008000001:496","why":"The first count."}]}','{"projectName":"Night trains","topicStatement":"Life on harbour walls","windowFrom":"2026-11-30 09:00 UTC","windowTo":"2026-12-07 09:00 UTC","channelsCount":4,"postsConsidered":37,"postsInDigest":12,"models":{"writer":"invented/writer","filter":"invented/filter","jev":"invented/jev"},"costUsd":0.0022000000000000006,"generatedAt":"2026-12-07 09:00 UTC","depth":2,"appVersion":"0.5.0"}','2026-12-07T09:00:29.000Z','ana_mxd1idygxo402m1y');
INSERT INTO digests (rowid,id,project_id,run_id,title,subtitle,summary,html,doc_json,meta_json,created_at,analysis_id) VALUES (4,'dig_mxfwdomoounp7x0w','prj_mx5u5fk011fm9ynu','run_mxfwdk00c5lbdxsh','Low tide, full pools','What the invented channels saw','Anemones, limpets and a mussel colony showed up as the water drew back.','<!doctype html>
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
      <span>2026-11-26 09:00 UTC → 2026-12-03 09:00 UTC</span>
      <span>4 channels</span>
      <span>15 posts in digest</span>
      <span>depth 2</span>
    </div>
  </header>

  <div class="summary"><p>Anemones, limpets and a mussel colony showed up as the water drew back.</p></div>
  <ul class="themes"><li>tides</li><li>shore life</li></ul>
  <nav class="toc"><ol><li><a href="#what-happened">What happened</a></li></ol></nav>

  <section id="what-happened">
<h2>What happened</h2>
<p>An anemone ledge was <strong>uncovered</strong>.</p>
<figure class="quote"><blockquote>Up by a third since spring.</blockquote><cite><a href="https://t.me/pool_watch/496" target="_blank" rel="noopener noreferrer">pool watch</a> · 2026-11-30 09:00 UTC</cite></figure>
</section>
  <section id="notable">
<h2>Worth opening</h2>
<ol class="notable"><li><a href="https://t.me/pool_watch/496" target="_blank" rel="noopener noreferrer">pool watch</a>
            <span class="why">The first count.</span>
            <span class="meta">2026-11-30 09:00 UTC · 372 views</span></li></ol>
</section>
  <section id="sources">
<h2>Sources</h2>
<ol class="sources"><li><a href="https://t.me/pool_watch/496" target="_blank" rel="noopener noreferrer">pool watch</a>
            <span class="meta">2026-11-30 09:00 UTC · 372 views</span>
            <p class="excerpt">سجل مقياس المد في الميناء انخفاضاً غير معتاد هذا الصباح وظهرت الصخور المغطاة بالمحار</p></li></ol>
</section>

  <footer class="colophon">
    <dl>
      <dt>Topic</dt><dd>Life in rock pools at low tide</dd>
      <dt>Funnel</dt><dd>37 posts read → 15 in digest</dd>
      <dt>Models</dt><dd>invented/writer · invented/filter · invented/jev</dd>
      <dt>Cost</dt><dd>$0.00060</dd>
      <dt>Generated</dt><dd>2026-12-09 09:00 UTC</dd>
    </dl>
  </footer>
</article>
</body>
</html>','{"title":"Low tide, full pools","subtitle":"What the invented channels saw","summary":"Anemones, limpets and a mussel colony showed up as the water drew back.","themes":["tides","shore life"],"sections":[{"id":"what_happened","heading":"What happened","blocks":[{"type":"paragraph","text":"An anemone ledge was **uncovered**."},{"type":"quote","text":"Up by a third since spring.","postId":"-1008000001:496"}]}],"notable":[{"postId":"-1008000001:496","why":"The first count."}]}','{"projectName":"Rock pools","topicStatement":"Life in rock pools at low tide","windowFrom":"2026-11-26 09:00 UTC","windowTo":"2026-12-03 09:00 UTC","channelsCount":4,"postsConsidered":37,"postsInDigest":15,"models":{"writer":"invented/writer","filter":"invented/filter","jev":"invented/jev"},"costUsd":0.0006000000000000001,"generatedAt":"2026-12-09 09:00 UTC","depth":2,"appVersion":"0.5.0"}','2026-12-09T09:00:06.000Z','ana_mxfwdljkm97a15b2');
INSERT INTO digests (rowid,id,project_id,run_id,title,subtitle,summary,html,doc_json,meta_json,created_at,analysis_id) VALUES (5,'dig_mxlm5a8otj0pi3t4','prj_mx5u5fk011fm9ynu','run_mxlm4yo0fv9drsh6','Low tide, full pools','What the invented channels saw','Anemones, limpets and a mussel colony showed up as the water drew back.','<!doctype html>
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
      <span>2026-12-06 09:00 UTC → 2026-12-13 09:00 UTC</span>
      <span>4 channels</span>
      <span>20 posts in digest</span>
      <span>depth 2</span>
    </div>
  </header>

  <div class="summary"><p>Anemones, limpets and a mussel colony showed up as the water drew back.</p></div>
  <ul class="themes"><li>tides</li><li>shore life</li></ul>
  <nav class="toc"><ol><li><a href="#what-happened">What happened</a></li></ol></nav>

  <section id="what-happened">
<h2>What happened</h2>
<p>An anemone ledge was <strong>uncovered</strong>.</p>
<figure class="quote"><blockquote>Up by a third since spring.</blockquote><cite><a href="https://t.me/tide_notes/499" target="_blank" rel="noopener noreferrer">tide notes</a> · 2026-12-10 12:00 UTC</cite></figure>
</section>
  <section id="notable">
<h2>Worth opening</h2>
<ol class="notable"><li><a href="https://t.me/tide_notes/499" target="_blank" rel="noopener noreferrer">tide notes</a>
            <span class="why">The first count.</span>
            <span class="meta">2026-12-10 12:00 UTC · 393 views</span></li></ol>
</section>
  <section id="sources">
<h2>Sources</h2>
<ol class="sources"><li><a href="https://t.me/tide_notes/499" target="_blank" rel="noopener noreferrer">tide notes</a>
            <span class="meta">2026-12-10 12:00 UTC · 393 views</span>
            <p class="excerpt">پژوهشگران می‌گویند شمار شقایق‌های دریایی در این ساحل نسبت به پارسال دو برابر شده است</p></li></ol>
</section>

  <footer class="colophon">
    <dl>
      <dt>Topic</dt><dd>Life in rock pools at low tide</dd>
      <dt>Funnel</dt><dd>37 posts read → 20 in digest</dd>
      <dt>Models</dt><dd>invented/writer · invented/filter</dd>
      <dt>Cost</dt><dd>$0.00080</dd>
      <dt>Generated</dt><dd>2026-12-13 09:00 UTC</dd>
    </dl>
  </footer>
</article>
</body>
</html>','{"title":"Low tide, full pools","subtitle":"What the invented channels saw","summary":"Anemones, limpets and a mussel colony showed up as the water drew back.","themes":["tides","shore life"],"sections":[{"id":"what_happened","heading":"What happened","blocks":[{"type":"paragraph","text":"An anemone ledge was **uncovered**."},{"type":"quote","text":"Up by a third since spring.","postId":"-1008000002:499"}]}],"notable":[{"postId":"-1008000002:499","why":"The first count."}]}','{"projectName":"Rock pools","topicStatement":"Life in rock pools at low tide","windowFrom":"2026-12-06 09:00 UTC","windowTo":"2026-12-13 09:00 UTC","channelsCount":4,"postsConsidered":37,"postsInDigest":20,"models":{"writer":"invented/writer","filter":"invented/filter","jev":null},"costUsd":0.0008,"generatedAt":"2026-12-13 09:00 UTC","depth":2,"appVersion":"0.5.0"}','2026-12-13T09:00:15.000Z','ana_mxlm575kbbos694t');
INSERT INTO collections (rowid,id,project_id,status,snapshot,created_at,name,read_ended) VALUES (1,'col_mx7bqg00jpk8mb3z','prj_mx5u5fk011fm9ynu','finished','{"version":2,"walkThresholds":{"relevanceThreshold":{"origin":"recorded","recorded":0.55},"minSignal":{"origin":"recorded","recorded":0.35}},"walkTopic":{"topicStatement":{"origin":"recorded","recorded":"Life in rock pools at low tide"},"coverage":{"origin":"recorded","recorded":["Tides","Shore animals"]},"filterRules":{"origin":"recorded","recorded":["Drop posts that sell something"]}},"seeds":{"origin":"recorded","recorded":[{"tgId":"-1008000001","username":"pool_watch","title":"pool watch","participants":411}]},"window":{"hours":{"origin":"recorded","recorded":168},"sinceUnix":{"origin":"recorded","recorded":1795683600}},"walk":{"depth":{"origin":"recorded","recorded":2},"postsPerChannel":{"origin":"recorded","recorded":100},"maxSimilarPerChannel":{"origin":"recorded","recorded":10},"maxChannelsTotal":{"origin":"recorded","recorded":40}},"joinCap":{"origin":"recorded","recorded":40},"gate":{"expandMinKeptPosts":{"origin":"recorded","recorded":2},"expandMinChannelScore":{"origin":"recorded","recorded":0.35},"gateSamplePosts":{"origin":"recorded","recorded":30}}}','2026-12-03T09:00:00.000Z','Spring tide walk','{"origin":"recorded","recorded":"2026-12-03T09:00:15.000Z"}');
INSERT INTO collections (rowid,id,project_id,status,snapshot,created_at,name,read_ended) VALUES (2,'col_mx8r6ao0d18ejpp2','prj_mx5u5fk011fm9ynu','finished','{"version":2,"walkThresholds":{"relevanceThreshold":{"origin":"recorded","recorded":0.55},"minSignal":{"origin":"recorded","recorded":0.35}},"walkTopic":{"topicStatement":{"origin":"recorded","recorded":"Life in rock pools at low tide"},"coverage":{"origin":"recorded","recorded":["Tides","Shore animals"]},"filterRules":{"origin":"recorded","recorded":["Drop posts that sell something"]}},"seeds":{"origin":"recorded","recorded":[{"tgId":"-1008000001","username":"pool_watch","title":"pool watch","participants":411}]},"window":{"hours":{"origin":"recorded","recorded":168},"sinceUnix":{"origin":"recorded","recorded":1795770000}},"walk":{"depth":{"origin":"recorded","recorded":2},"postsPerChannel":{"origin":"recorded","recorded":100},"maxSimilarPerChannel":{"origin":"recorded","recorded":10},"maxChannelsTotal":{"origin":"recorded","recorded":40}},"joinCap":{"origin":"recorded","recorded":40},"gate":{"expandMinKeptPosts":{"origin":"recorded","recorded":2},"expandMinChannelScore":{"origin":"recorded","recorded":0.35},"gateSamplePosts":{"origin":"recorded","recorded":30}}}','2026-12-04T09:00:00.000Z',NULL,'{"origin":"recorded","recorded":"2026-12-04T09:00:11.000Z"}');
INSERT INTO collections (rowid,id,project_id,status,snapshot,created_at,name,read_ended) VALUES (3,'col_mxa6m5c03qcrc293','prj_mx5walc09lmzpitg','incomplete','{"version":2,"walkThresholds":{"relevanceThreshold":{"origin":"recorded","recorded":0.55},"minSignal":{"origin":"recorded","recorded":0.35}},"walkTopic":{"topicStatement":{"origin":"recorded","recorded":"The sea shore"},"coverage":{"origin":"recorded","recorded":["Tides"]},"filterRules":{"origin":"recorded","recorded":[]}},"seeds":{"origin":"recorded","recorded":[{"tgId":"-1008000001","username":"pool_watch","title":"pool watch","participants":411}]},"window":{"hours":{"origin":"recorded","recorded":168},"sinceUnix":{"origin":"recorded","recorded":1795856400}},"walk":{"depth":{"origin":"recorded","recorded":2},"postsPerChannel":{"origin":"recorded","recorded":100},"maxSimilarPerChannel":{"origin":"recorded","recorded":10},"maxChannelsTotal":{"origin":"recorded","recorded":40}},"joinCap":{"origin":"recorded","recorded":40},"gate":{"expandMinKeptPosts":{"origin":"recorded","recorded":2},"expandMinChannelScore":{"origin":"recorded","recorded":0.35},"gateSamplePosts":{"origin":"recorded","recorded":30}}}','2026-12-05T09:00:00.000Z',NULL,'{"origin":"recorded","recorded":"2026-12-05T09:00:04.000Z"}');
INSERT INTO collections (rowid,id,project_id,status,snapshot,created_at,name,read_ended) VALUES (4,'col_mxbm20006e9sq7wb','prj_mxbjwu80kr24ozmk','incomplete','{"version":2,"walkThresholds":{"relevanceThreshold":{"origin":"recorded","recorded":0.55},"minSignal":{"origin":"recorded","recorded":0.35}},"walkTopic":{"topicStatement":{"origin":"recorded","recorded":"Nothing"},"coverage":{"origin":"recorded","recorded":["Tides","Shore animals"]},"filterRules":{"origin":"recorded","recorded":["Drop posts that sell something"]}},"seeds":{"origin":"recorded","recorded":[{"tgId":"-1008000099","username":"nobody_here","title":"nobody here","participants":411}]},"window":{"hours":{"origin":"recorded","recorded":168},"sinceUnix":{"origin":"recorded","recorded":1795942800}},"walk":{"depth":{"origin":"recorded","recorded":2},"postsPerChannel":{"origin":"recorded","recorded":100},"maxSimilarPerChannel":{"origin":"recorded","recorded":10},"maxChannelsTotal":{"origin":"recorded","recorded":40}},"joinCap":{"origin":"recorded","recorded":40},"gate":{"expandMinKeptPosts":{"origin":"recorded","recorded":2},"expandMinChannelScore":{"origin":"recorded","recorded":0.35},"gateSamplePosts":{"origin":"recorded","recorded":30}}}','2026-12-06T09:00:00.000Z',NULL,'{"origin":"recorded","recorded":"2026-12-06T09:00:01.000Z"}');
INSERT INTO collections (rowid,id,project_id,status,snapshot,created_at,name,read_ended) VALUES (5,'col_mxd1huo05peypcoa','prj_mx5walc09lmzpitg','finished','{"version":2,"walkThresholds":{"relevanceThreshold":{"origin":"recorded","recorded":0.55},"minSignal":{"origin":"recorded","recorded":0.35}},"walkTopic":{"topicStatement":{"origin":"recorded","recorded":"The sea shore"},"coverage":{"origin":"recorded","recorded":["Tides"]},"filterRules":{"origin":"recorded","recorded":[]}},"seeds":{"origin":"recorded","recorded":[{"tgId":"-1008000001","username":"pool_watch","title":"pool watch","participants":411}]},"window":{"hours":{"origin":"recorded","recorded":168},"sinceUnix":{"origin":"recorded","recorded":1796029200}},"walk":{"depth":{"origin":"recorded","recorded":2},"postsPerChannel":{"origin":"recorded","recorded":100},"maxSimilarPerChannel":{"origin":"recorded","recorded":10},"maxChannelsTotal":{"origin":"recorded","recorded":40}},"joinCap":{"origin":"recorded","recorded":40},"gate":{"expandMinKeptPosts":{"origin":"recorded","recorded":2},"expandMinChannelScore":{"origin":"recorded","recorded":0.35},"gateSamplePosts":{"origin":"recorded","recorded":30}}}','2026-12-07T09:00:00.000Z',NULL,'{"origin":"recorded","recorded":"2026-12-07T09:00:15.000Z"}');
INSERT INTO collections (rowid,id,project_id,status,snapshot,created_at,name,read_ended) VALUES (6,'col_mxlm4yo095ou9vr8','prj_mx5u5fk011fm9ynu','finished','{"version":2,"walkThresholds":{"relevanceThreshold":{"origin":"recorded","recorded":0.55},"minSignal":{"origin":"recorded","recorded":0.35}},"walkTopic":{"topicStatement":{"origin":"recorded","recorded":"Life in rock pools at low tide"},"coverage":{"origin":"recorded","recorded":["Tides","Shore animals"]},"filterRules":{"origin":"recorded","recorded":["Drop posts that sell something"]}},"seeds":{"origin":"recorded","recorded":[{"tgId":"-1008000001","username":"pool_watch","title":"pool watch","participants":411}]},"window":{"hours":{"origin":"recorded","recorded":168},"sinceUnix":{"origin":"recorded","recorded":1796547600}},"walk":{"depth":{"origin":"recorded","recorded":2},"postsPerChannel":{"origin":"recorded","recorded":100},"maxSimilarPerChannel":{"origin":"recorded","recorded":10},"maxChannelsTotal":{"origin":"recorded","recorded":40}},"joinCap":{"origin":"recorded","recorded":40},"gate":{"expandMinKeptPosts":{"origin":"recorded","recorded":2},"expandMinChannelScore":{"origin":"recorded","recorded":0.35},"gateSamplePosts":{"origin":"recorded","recorded":30}}}','2026-12-13T09:00:00.000Z',NULL,'{"origin":"recorded","recorded":"2026-12-13T09:00:07.000Z"}');
INSERT INTO collections (rowid,id,project_id,status,snapshot,created_at,name,read_ended) VALUES (7,'col_mxn1ktc0lorvg62v','prj_mxmzfnk0pgse2clj','being_made','{"version":2,"walkThresholds":{"relevanceThreshold":{"origin":"recorded","recorded":0.55},"minSignal":{"origin":"recorded","recorded":0.35}},"walkTopic":{"topicStatement":{"origin":"recorded","recorded":"Life under the lamps"},"coverage":{"origin":"recorded","recorded":["Tides","Shore animals"]},"filterRules":{"origin":"recorded","recorded":["Drop posts that sell something"]}},"seeds":{"origin":"recorded","recorded":[{"tgId":"-1008000001","username":"pool_watch","title":"pool watch","participants":411}]},"window":{"hours":{"origin":"recorded","recorded":168},"sinceUnix":{"origin":"recorded","recorded":1796634000}},"walk":{"depth":{"origin":"recorded","recorded":2},"postsPerChannel":{"origin":"recorded","recorded":100},"maxSimilarPerChannel":{"origin":"recorded","recorded":10},"maxChannelsTotal":{"origin":"recorded","recorded":40}},"joinCap":{"origin":"recorded","recorded":40},"gate":{"expandMinKeptPosts":{"origin":"recorded","recorded":2},"expandMinChannelScore":{"origin":"recorded","recorded":0.35},"gateSamplePosts":{"origin":"recorded","recorded":30}}}','2026-12-14T09:00:00.000Z',NULL,NULL);
INSERT INTO collection_channels (rowid,collection_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (1,'col_mx7bqg00jpk8mb3z','-1008000001','pool_watch','pool watch','Invented notes of pool watch.',411,0,NULL,'expanded',0.728,NULL,'{"postsFetched":13,"postsAfterPrefilter":8,"postsAfterJev":5,"meanRelevance":0.6625,"meanSignal":0.6541666666666667,"keptRatio":0.38461538461538464}');
INSERT INTO collection_channels (rowid,collection_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (2,'col_mx7bqg00jpk8mb3z','-1008000002','tide_notes','tide notes','Invented notes of tide notes.',522,1,'-1008000001','expanded',0.705,NULL,'{"postsFetched":13,"postsAfterPrefilter":11,"postsAfterJev":8,"meanRelevance":0.6727272727272727,"meanSignal":0.5636363636363637,"keptRatio":0.6153846153846154}');
INSERT INTO collection_channels (rowid,collection_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (3,'col_mx7bqg00jpk8mb3z','-1008000004','quiet_cove','quiet cove','Invented notes of quiet cove.',744,1,'-1008000001','gated_out',0.19,'only 0 surviving post(s), needs 2','{"postsFetched":3,"postsAfterPrefilter":1,"postsAfterJev":0,"meanRelevance":0.22,"meanSignal":0.26666666666666666,"keptRatio":0}');
INSERT INTO collection_channels (rowid,collection_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (4,'col_mx7bqg00jpk8mb3z','7301','shore_diary','shore diary','Invented notes of shore diary.',411,2,'-1008000002','fetched',0.481,NULL,'{"postsFetched":8,"postsAfterPrefilter":6,"postsAfterJev":2,"meanRelevance":0.56,"meanSignal":0.3361111111111111,"keptRatio":0.25}');
INSERT INTO collection_channels (rowid,collection_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (5,'col_mx8r6ao0d18ejpp2','-1008000001','pool_watch','pool watch','Invented notes of pool watch.',411,0,NULL,'expanded',0.728,NULL,'{"postsFetched":13,"postsAfterPrefilter":8,"postsAfterJev":5,"meanRelevance":0.6625,"meanSignal":0.6541666666666667,"keptRatio":0.38461538461538464}');
INSERT INTO collection_channels (rowid,collection_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (6,'col_mx8r6ao0d18ejpp2','-1008000002','tide_notes','tide notes','Invented notes of tide notes.',522,1,'-1008000001','gated_out',0.111,'only 1 surviving post(s), needs 2','{"postsFetched":13,"postsAfterPrefilter":11,"postsAfterJev":1,"meanRelevance":0.08363636363636363,"meanSignal":0.06363636363636363,"keptRatio":0.07692307692307693}');
INSERT INTO collection_channels (rowid,collection_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (7,'col_mx8r6ao0d18ejpp2','-1008000004','quiet_cove','quiet cove','Invented notes of quiet cove.',744,1,'-1008000001','gated_out',0.19,'only 0 surviving post(s), needs 2','{"postsFetched":3,"postsAfterPrefilter":1,"postsAfterJev":0,"meanRelevance":0.22,"meanSignal":0.26666666666666666,"keptRatio":0}');
INSERT INTO collection_channels (rowid,collection_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (8,'col_mxa6m5c03qcrc293','-1008000001','pool_watch','pool watch','Invented notes of pool watch.',411,0,NULL,'fetched',NULL,NULL,'{"postsFetched":13,"postsAfterPrefilter":8,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0}');
INSERT INTO collection_channels (rowid,collection_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (9,'col_mxd1huo05peypcoa','-1008000001','pool_watch','pool watch','Invented notes of pool watch.',411,0,NULL,'expanded',0.728,NULL,'{"postsFetched":13,"postsAfterPrefilter":8,"postsAfterJev":5,"meanRelevance":0.6625,"meanSignal":0.6541666666666667,"keptRatio":0.38461538461538464}');
INSERT INTO collection_channels (rowid,collection_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (10,'col_mxd1huo05peypcoa','-1008000002','tide_notes','tide notes','Invented notes of tide notes.',522,1,'-1008000001','expanded',0.705,NULL,'{"postsFetched":13,"postsAfterPrefilter":11,"postsAfterJev":8,"meanRelevance":0.6727272727272727,"meanSignal":0.5636363636363637,"keptRatio":0.6153846153846154}');
INSERT INTO collection_channels (rowid,collection_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (11,'col_mxd1huo05peypcoa','-1008000004','quiet_cove','quiet cove','Invented notes of quiet cove.',744,1,'-1008000001','gated_out',0.19,'only 0 surviving post(s), needs 2','{"postsFetched":3,"postsAfterPrefilter":1,"postsAfterJev":0,"meanRelevance":0.22,"meanSignal":0.26666666666666666,"keptRatio":0}');
INSERT INTO collection_channels (rowid,collection_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (12,'col_mxd1huo05peypcoa','7301','shore_diary','shore diary','Invented notes of shore diary.',411,2,'-1008000002','fetched',0.481,NULL,'{"postsFetched":8,"postsAfterPrefilter":6,"postsAfterJev":2,"meanRelevance":0.56,"meanSignal":0.3361111111111111,"keptRatio":0.25}');
INSERT INTO collection_channels (rowid,collection_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (13,'col_mxlm4yo095ou9vr8','-1008000001','pool_watch','pool watch','Invented notes of pool watch.',411,0,NULL,'expanded',1.0,NULL,'{"postsFetched":13,"postsAfterPrefilter":8,"postsAfterJev":8,"meanRelevance":1,"meanSignal":1,"keptRatio":0.6153846153846154}');
INSERT INTO collection_channels (rowid,collection_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (14,'col_mxlm4yo095ou9vr8','-1008000002','tide_notes','tide notes','Invented notes of tide notes.',522,1,'-1008000001','expanded',1.0,NULL,'{"postsFetched":13,"postsAfterPrefilter":11,"postsAfterJev":11,"meanRelevance":1,"meanSignal":1,"keptRatio":0.8461538461538461}');
INSERT INTO collection_channels (rowid,collection_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (15,'col_mxlm4yo095ou9vr8','-1008000004','quiet_cove','quiet cove','Invented notes of quiet cove.',744,1,'-1008000001','gated_out',0.85,'only 1 surviving post(s), needs 2','{"postsFetched":3,"postsAfterPrefilter":1,"postsAfterJev":1,"meanRelevance":1,"meanSignal":1,"keptRatio":0.3333333333333333}');
INSERT INTO collection_channels (rowid,collection_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (16,'col_mxlm4yo095ou9vr8','7301','shore_diary','shore diary','Invented notes of shore diary.',411,2,'-1008000002','fetched',1.0,NULL,'{"postsFetched":8,"postsAfterPrefilter":6,"postsAfterJev":6,"meanRelevance":1,"meanSignal":1,"keptRatio":0.75}');
INSERT INTO collection_channels (rowid,collection_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (17,'col_mxn1ktc0lorvg62v','-1008000001','pool_watch','pool watch','Invented notes of pool watch.',411,0,NULL,'expanded',0.728,NULL,'{"postsFetched":13,"postsAfterPrefilter":8,"postsAfterJev":5,"meanRelevance":0.6625,"meanSignal":0.6541666666666667,"keptRatio":0.38461538461538464}');
INSERT INTO collection_channels (rowid,collection_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (18,'col_mxn1ktc0lorvg62v','-1008000002','tide_notes','tide notes','Invented notes of tide notes.',522,1,'-1008000001','queued',NULL,NULL,'{"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0}');
INSERT INTO collection_channels (rowid,collection_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (19,'col_mxn1ktc0lorvg62v','-1008000004','quiet_cove','quiet cove','Invented notes of quiet cove.',744,1,'-1008000001','queued',NULL,NULL,'{"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0}');
INSERT INTO collection_edges (rowid,collection_id,from_tg_id,to_tg_id) VALUES (1,'col_mx7bqg00jpk8mb3z','-1008000001','-1008000002');
INSERT INTO collection_edges (rowid,collection_id,from_tg_id,to_tg_id) VALUES (2,'col_mx7bqg00jpk8mb3z','-1008000001','-1008000004');
INSERT INTO collection_edges (rowid,collection_id,from_tg_id,to_tg_id) VALUES (3,'col_mx7bqg00jpk8mb3z','-1008000002','7301');
INSERT INTO collection_edges (rowid,collection_id,from_tg_id,to_tg_id) VALUES (4,'col_mx8r6ao0d18ejpp2','-1008000001','-1008000002');
INSERT INTO collection_edges (rowid,collection_id,from_tg_id,to_tg_id) VALUES (5,'col_mx8r6ao0d18ejpp2','-1008000001','-1008000004');
INSERT INTO collection_edges (rowid,collection_id,from_tg_id,to_tg_id) VALUES (6,'col_mxd1huo05peypcoa','-1008000001','-1008000002');
INSERT INTO collection_edges (rowid,collection_id,from_tg_id,to_tg_id) VALUES (7,'col_mxd1huo05peypcoa','-1008000001','-1008000004');
INSERT INTO collection_edges (rowid,collection_id,from_tg_id,to_tg_id) VALUES (8,'col_mxd1huo05peypcoa','-1008000002','7301');
INSERT INTO collection_edges (rowid,collection_id,from_tg_id,to_tg_id) VALUES (9,'col_mxlm4yo095ou9vr8','-1008000001','-1008000002');
INSERT INTO collection_edges (rowid,collection_id,from_tg_id,to_tg_id) VALUES (10,'col_mxlm4yo095ou9vr8','-1008000001','-1008000004');
INSERT INTO collection_edges (rowid,collection_id,from_tg_id,to_tg_id) VALUES (11,'col_mxlm4yo095ou9vr8','-1008000002','7301');
INSERT INTO collection_edges (rowid,collection_id,from_tg_id,to_tg_id) VALUES (12,'col_mxn1ktc0lorvg62v','-1008000001','-1008000002');
INSERT INTO collection_edges (rowid,collection_id,from_tg_id,to_tg_id) VALUES (13,'col_mxn1ktc0lorvg62v','-1008000001','-1008000004');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (1,1,'col_mx7bqg00jpk8mb3z','-1008000001',500,1796043600,'The lowest spring tide of the year uncovered a ledge of anemones below the harbour wall',400,0,0,1,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (2,2,'col_mx7bqg00jpk8mb3z','-1008000001',499,1796040000,'امروز آب دریا به پایین‌ترین اندازه رسید و حوضچه‌های سنگی کنار موج‌شکن پر از خرچنگ بود 🦀',393,1,0,0,'[]',0,'[]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (3,3,'col_mx7bqg00jpk8mb3z','-1008000001',498,1796036400,'Во время отлива на камнях у маяка нашли колонию мидий, которой ещё весной здесь не было',386,2,0,0,'[]','none','[{"kind":"custom","id":"77","count":1}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (4,4,'col_mx7bqg00jpk8mb3z','-1008000001',497,1796032800,'La marea bajó más de lo habitual y aparecieron pozas llenas de anémonas y cangrejos ermitaños',379,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (5,5,'col_mx7bqg00jpk8mb3z','-1008000001',496,1796029200,'سجل مقياس المد في الميناء انخفاضاً غير معتاد هذا الصباح وظهرت الصخور المغطاة بالمحار',372,1,0,0,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (6,6,'col_mx7bqg00jpk8mb3z','-1008000001',495,1796025600,'',365,2,0,1,'[]',0,'[]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (7,7,'col_mx7bqg00jpk8mb3z','-1008000001',494,1796022000,'Morning',358,0,0,0,'[]','none','[{"kind":"custom","id":"77","count":1}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (8,8,'col_mx7bqg00jpk8mb3z','-1008000001',493,1796018400,'🌊🦀🐚',351,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (9,9,'col_mx7bqg00jpk8mb3z','-1008000001',492,1796014800,'https://example.org/tides/monday',344,2,0,0,'["https://example.org/tides/monday"]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (10,10,'col_mx7bqg00jpk8mb3z','-1008000001',491,1796011200,'Giveaway! Subscribe to our channel and win a new pair of waterproof boots today',337,0,0,0,'[]',0,'[]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (11,11,'col_mx7bqg00jpk8mb3z','-1008000001',490,1796007600,'Somebody posted a very odd story about the pier that the model would rather not judge',330,1,0,1,'[]','none','[{"kind":"custom","id":"77","count":1}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (12,12,'col_mx7bqg00jpk8mb3z','-1008000001',489,1796004000,'I still think rock pools are the best thing about winter walks, whatever anybody says',323,2,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (13,13,'col_mx7bqg00jpk8mb3z','-1008000001',488,1796000400,'Completely unrelated: the football results of the village league from last Saturday',316,0,0,0,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (14,14,'col_mx7bqg00jpk8mb3z','-1008000002',500,1796043600,'Our count of limpets on the north ledge is up by a third since the spring survey 📈',400,0,0,1,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (15,15,'col_mx7bqg00jpk8mb3z','-1008000002',499,1796040000,'پژوهشگران می‌گویند شمار شقایق‌های دریایی در این ساحل نسبت به پارسال دو برابر شده است',393,1,0,0,'[]',0,'[]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (16,16,'col_mx7bqg00jpk8mb3z','-1008000002',498,1796036400,'Морской еж вернулся в бухту: за неделю насчитали сорок особей у старого причала',386,2,0,0,'[]','none','[{"kind":"custom","id":"77","count":1}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (17,17,'col_mx7bqg00jpk8mb3z','-1008000002',497,1796032800,'Un informe explica por qué las lapas crecen más despacio en la zona norte del puerto',379,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (18,18,'col_mx7bqg00jpk8mb3z','-1008000002',496,1796029200,'كشف الباحثون عن نوع من قنافذ البحر لم يسجل على هذا الساحل منذ سنوات 🌊',372,1,0,0,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (19,19,'col_mx7bqg00jpk8mb3z','-1008000002',495,1796025600,'Під час відпливу біля хвилеріза з’явилися заводі з крабами та морськими анемонами',365,2,0,1,'[]',0,'[]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (20,20,'col_mx7bqg00jpk8mb3z','-1008000002',494,1796022000,'Gelgit sırasında dalgakıran yanındaki kayalıklarda yeni bir midye kümesi görüldü',358,0,0,0,'[]','none','[{"kind":"custom","id":"77","count":1}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (21,21,'col_mx7bqg00jpk8mb3z','-1008000002',493,1796018400,'The lowest spring tide of the year uncovered a ledge of anemones below the old harbour wall',351,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (22,22,'col_mx7bqg00jpk8mb3z','-1008000002',492,1796014800,'Our count of limpets on the north ledge is up by a third since the spring survey 📈',344,2,0,0,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (23,23,'col_mx7bqg00jpk8mb3z','-1008000002',491,1796011200,'Buy our handmade tide tables, printed on heavy paper and shipped to your door this week',337,0,0,0,'[]',0,'[]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (24,24,'col_mx7bqg00jpk8mb3z','-1008000002',490,1796007600,'Forwarded from a neighbour: two seals rested on the rocks next to the lifeboat slip',90,1,1,1,'[]','none','[{"kind":"custom","id":"77","count":1}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (25,25,'col_mx7bqg00jpk8mb3z','-1008000002',489,1796004000,'Странная история о причале, о которой модель предпочитает ничего не говорить вообще',323,2,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (26,26,'col_mx7bqg00jpk8mb3z','-1008000002',488,1796000400,'Сегодня мы просто гуляли по берегу и смотрели на волны, ничего особенного не заметили',316,0,0,0,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (27,27,'col_mx7bqg00jpk8mb3z','-1008000004',500,1796043600,'Completely unrelated: the football results of the village league from last Saturday',400,0,0,1,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (28,28,'col_mx7bqg00jpk8mb3z','-1008000004',499,1796040000,'Сегодня мы просто гуляли по берегу и смотрели на волны, ничего особенного не заметили',393,1,0,0,'[]',0,'[]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (29,29,'col_mx7bqg00jpk8mb3z','-1008000004',498,1796036400,'صور جميلة من رحلة الأمس إلى الشاطئ مع الأصدقاء والعائلة والقهوة',386,2,0,0,'[]','none','[{"kind":"custom","id":"77","count":1}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (30,30,'col_mx7bqg00jpk8mb3z','7301',500,1796043600,'Волонтери рахують молюсків на камінні: цього місяця їх помітно побільшало 🐚',400,0,0,1,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (31,31,'col_mx7bqg00jpk8mb3z','7301',499,1796040000,'Bu yıl kıyıdaki deniz kestanelerinin sayısı geçen yıla göre oldukça azaldı 🐡',393,1,0,0,'[]',0,'[]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (32,32,'col_mx7bqg00jpk8mb3z','7301',498,1796036400,'El sábado habrá una caminata por la orilla, traed botas y muchas ganas de mirar piedras',386,2,0,0,'[]','none','[{"kind":"custom","id":"77","count":1}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (33,33,'col_mx7bqg00jpk8mb3z','7301',497,1796032800,'صور جميلة من رحلة الأمس إلى الشاطئ مع الأصدقاء والعائلة والقهوة',379,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (34,34,'col_mx7bqg00jpk8mb3z','7301',496,1796029200,'به نظر من کناره‌های سنگی بندر در زمستان زیباتر است، هوا سرد ولی دلپذیر است',372,1,0,0,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (35,35,'col_mx7bqg00jpk8mb3z','7301',495,1796025600,'A long note on how shore crabs hide in the weed while the water drains from the pool',365,2,0,1,'[]',0,'[]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (36,36,'col_mx7bqg00jpk8mb3z','7301',494,1796022000,'The meeting room has changed for this month, please look at the door before going in',358,0,0,0,'[]','none','[{"kind":"custom","id":"77","count":1}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (37,37,'col_mx7bqg00jpk8mb3z','7301',493,1796018400,'Скидка и промокод на резиновые сапоги только сегодня, не пропустите свой шанс',351,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (38,38,'col_mx8r6ao0d18ejpp2','-1008000001',500,1796130000,'The lowest spring tide of the year uncovered a ledge of anemones below the harbour wall',400,0,0,1,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (39,39,'col_mx8r6ao0d18ejpp2','-1008000001',499,1796126400,'امروز آب دریا به پایین‌ترین اندازه رسید و حوضچه‌های سنگی کنار موج‌شکن پر از خرچنگ بود 🦀',393,1,0,0,'[]',0,'[]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (40,40,'col_mx8r6ao0d18ejpp2','-1008000001',498,1796122800,'Во время отлива на камнях у маяка нашли колонию мидий, которой ещё весной здесь не было',386,2,0,0,'[]','none','[{"kind":"custom","id":"77","count":1}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (41,41,'col_mx8r6ao0d18ejpp2','-1008000001',497,1796119200,'La marea bajó más de lo habitual y aparecieron pozas llenas de anémonas y cangrejos ermitaños',379,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (42,42,'col_mx8r6ao0d18ejpp2','-1008000001',496,1796115600,'سجل مقياس المد في الميناء انخفاضاً غير معتاد هذا الصباح وظهرت الصخور المغطاة بالمحار',372,1,0,0,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (43,43,'col_mx8r6ao0d18ejpp2','-1008000001',495,1796112000,'',365,2,0,1,'[]',0,'[]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (44,44,'col_mx8r6ao0d18ejpp2','-1008000001',494,1796108400,'Morning',358,0,0,0,'[]','none','[{"kind":"custom","id":"77","count":1}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (45,45,'col_mx8r6ao0d18ejpp2','-1008000001',493,1796104800,'🌊🦀🐚',351,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (46,46,'col_mx8r6ao0d18ejpp2','-1008000001',492,1796101200,'https://example.org/tides/monday',344,2,0,0,'["https://example.org/tides/monday"]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (47,47,'col_mx8r6ao0d18ejpp2','-1008000001',491,1796097600,'Giveaway! Subscribe to our channel and win a new pair of waterproof boots today',337,0,0,0,'[]',0,'[]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (48,48,'col_mx8r6ao0d18ejpp2','-1008000001',490,1796094000,'Somebody posted a very odd story about the pier that the model would rather not judge',330,1,0,1,'[]','none','[{"kind":"custom","id":"77","count":1}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (49,49,'col_mx8r6ao0d18ejpp2','-1008000001',489,1796090400,'I still think rock pools are the best thing about winter walks, whatever anybody says',323,2,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (50,50,'col_mx8r6ao0d18ejpp2','-1008000001',488,1796086800,'Completely unrelated: the football results of the village league from last Saturday',316,0,0,0,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (51,51,'col_mx8r6ao0d18ejpp2','-1008000002',500,1796130000,'Our count of limpets on the north ledge is up by a third since the spring survey 📈',400,0,0,1,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (52,52,'col_mx8r6ao0d18ejpp2','-1008000002',499,1796126400,'پژوهشگران می‌گویند شمار شقایق‌های دریایی در این ساحل نسبت به پارسال دو برابر شده است',393,1,0,0,'[]',0,'[]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (53,53,'col_mx8r6ao0d18ejpp2','-1008000002',498,1796122800,'Морской еж вернулся в бухту: за неделю насчитали сорок особей у старого причала',386,2,0,0,'[]','none','[{"kind":"custom","id":"77","count":1}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (54,54,'col_mx8r6ao0d18ejpp2','-1008000002',497,1796119200,'Un informe explica por qué las lapas crecen más despacio en la zona norte del puerto',379,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (55,55,'col_mx8r6ao0d18ejpp2','-1008000002',496,1796115600,'كشف الباحثون عن نوع من قنافذ البحر لم يسجل على هذا الساحل منذ سنوات 🌊',372,1,0,0,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (56,56,'col_mx8r6ao0d18ejpp2','-1008000002',495,1796112000,'Під час відпливу біля хвилеріза з’явилися заводі з крабами та морськими анемонами',365,2,0,1,'[]',0,'[]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (57,57,'col_mx8r6ao0d18ejpp2','-1008000002',494,1796108400,'Gelgit sırasında dalgakıran yanındaki kayalıklarda yeni bir midye kümesi görüldü',358,0,0,0,'[]','none','[{"kind":"custom","id":"77","count":1}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (58,58,'col_mx8r6ao0d18ejpp2','-1008000002',493,1796104800,'The lowest spring tide of the year uncovered a ledge of anemones below the old harbour wall',351,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (59,59,'col_mx8r6ao0d18ejpp2','-1008000002',492,1796101200,'Our count of limpets on the north ledge is up by a third since the spring survey 📈',344,2,0,0,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (60,60,'col_mx8r6ao0d18ejpp2','-1008000002',491,1796097600,'Buy our handmade tide tables, printed on heavy paper and shipped to your door this week',337,0,0,0,'[]',0,'[]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (61,61,'col_mx8r6ao0d18ejpp2','-1008000002',490,1796094000,'Forwarded from a neighbour: two seals rested on the rocks next to the lifeboat slip',90,1,1,1,'[]','none','[{"kind":"custom","id":"77","count":1}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (62,62,'col_mx8r6ao0d18ejpp2','-1008000002',489,1796090400,'Странная история о причале, о которой модель предпочитает ничего не говорить вообще',323,2,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (63,63,'col_mx8r6ao0d18ejpp2','-1008000002',488,1796086800,'Сегодня мы просто гуляли по берегу и смотрели на волны, ничего особенного не заметили',316,0,0,0,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (64,64,'col_mx8r6ao0d18ejpp2','-1008000004',500,1796130000,'Completely unrelated: the football results of the village league from last Saturday',400,0,0,1,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (65,65,'col_mx8r6ao0d18ejpp2','-1008000004',499,1796126400,'Сегодня мы просто гуляли по берегу и смотрели на волны, ничего особенного не заметили',393,1,0,0,'[]',0,'[]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (66,66,'col_mx8r6ao0d18ejpp2','-1008000004',498,1796122800,'صور جميلة من رحلة الأمس إلى الشاطئ مع الأصدقاء والعائلة والقهوة',386,2,0,0,'[]','none','[{"kind":"custom","id":"77","count":1}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (67,67,'col_mxa6m5c03qcrc293','-1008000001',500,1796216400,'The lowest spring tide of the year uncovered a ledge of anemones below the harbour wall',400,0,0,1,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (68,68,'col_mxa6m5c03qcrc293','-1008000001',499,1796212800,'امروز آب دریا به پایین‌ترین اندازه رسید و حوضچه‌های سنگی کنار موج‌شکن پر از خرچنگ بود 🦀',393,1,0,0,'[]',0,'[]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (69,69,'col_mxa6m5c03qcrc293','-1008000001',498,1796209200,'Во время отлива на камнях у маяка нашли колонию мидий, которой ещё весной здесь не было',386,2,0,0,'[]','none','[{"kind":"custom","id":"77","count":1}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (70,70,'col_mxa6m5c03qcrc293','-1008000001',497,1796205600,'La marea bajó más de lo habitual y aparecieron pozas llenas de anémonas y cangrejos ermitaños',379,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (71,71,'col_mxa6m5c03qcrc293','-1008000001',496,1796202000,'سجل مقياس المد في الميناء انخفاضاً غير معتاد هذا الصباح وظهرت الصخور المغطاة بالمحار',372,1,0,0,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (72,72,'col_mxa6m5c03qcrc293','-1008000001',495,1796198400,'',365,2,0,1,'[]',0,'[]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (73,73,'col_mxa6m5c03qcrc293','-1008000001',494,1796194800,'Morning',358,0,0,0,'[]','none','[{"kind":"custom","id":"77","count":1}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (74,74,'col_mxa6m5c03qcrc293','-1008000001',493,1796191200,'🌊🦀🐚',351,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (75,75,'col_mxa6m5c03qcrc293','-1008000001',492,1796187600,'https://example.org/tides/monday',344,2,0,0,'["https://example.org/tides/monday"]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (76,76,'col_mxa6m5c03qcrc293','-1008000001',491,1796184000,'Giveaway! Subscribe to our channel and win a new pair of waterproof boots today',337,0,0,0,'[]',0,'[]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (77,77,'col_mxa6m5c03qcrc293','-1008000001',490,1796180400,'Somebody posted a very odd story about the pier that the model would rather not judge',330,1,0,1,'[]','none','[{"kind":"custom","id":"77","count":1}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (78,78,'col_mxa6m5c03qcrc293','-1008000001',489,1796176800,'I still think rock pools are the best thing about winter walks, whatever anybody says',323,2,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (79,79,'col_mxa6m5c03qcrc293','-1008000001',488,1796173200,'Completely unrelated: the football results of the village league from last Saturday',316,0,0,0,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (80,80,'col_mxd1huo05peypcoa','-1008000001',500,1796389200,'The lowest spring tide of the year uncovered a ledge of anemones below the harbour wall',400,0,0,1,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (81,81,'col_mxd1huo05peypcoa','-1008000001',499,1796385600,'امروز آب دریا به پایین‌ترین اندازه رسید و حوضچه‌های سنگی کنار موج‌شکن پر از خرچنگ بود 🦀',393,1,0,0,'[]',0,'[]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (82,82,'col_mxd1huo05peypcoa','-1008000001',498,1796382000,'Во время отлива на камнях у маяка нашли колонию мидий, которой ещё весной здесь не было',386,2,0,0,'[]','none','[{"kind":"custom","id":"77","count":1}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (83,83,'col_mxd1huo05peypcoa','-1008000001',497,1796378400,'La marea bajó más de lo habitual y aparecieron pozas llenas de anémonas y cangrejos ermitaños',379,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (84,84,'col_mxd1huo05peypcoa','-1008000001',496,1796374800,'سجل مقياس المد في الميناء انخفاضاً غير معتاد هذا الصباح وظهرت الصخور المغطاة بالمحار',372,1,0,0,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (85,85,'col_mxd1huo05peypcoa','-1008000001',495,1796371200,'',365,2,0,1,'[]',0,'[]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (86,86,'col_mxd1huo05peypcoa','-1008000001',494,1796367600,'Morning',358,0,0,0,'[]','none','[{"kind":"custom","id":"77","count":1}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (87,87,'col_mxd1huo05peypcoa','-1008000001',493,1796364000,'🌊🦀🐚',351,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (88,88,'col_mxd1huo05peypcoa','-1008000001',492,1796360400,'https://example.org/tides/monday',344,2,0,0,'["https://example.org/tides/monday"]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (89,89,'col_mxd1huo05peypcoa','-1008000001',491,1796356800,'Giveaway! Subscribe to our channel and win a new pair of waterproof boots today',337,0,0,0,'[]',0,'[]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (90,90,'col_mxd1huo05peypcoa','-1008000001',490,1796353200,'Somebody posted a very odd story about the pier that the model would rather not judge',330,1,0,1,'[]','none','[{"kind":"custom","id":"77","count":1}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (91,91,'col_mxd1huo05peypcoa','-1008000001',489,1796349600,'I still think rock pools are the best thing about winter walks, whatever anybody says',323,2,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (92,92,'col_mxd1huo05peypcoa','-1008000001',488,1796346000,'Completely unrelated: the football results of the village league from last Saturday',316,0,0,0,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (93,93,'col_mxd1huo05peypcoa','-1008000002',500,1796389200,'Our count of limpets on the north ledge is up by a third since the spring survey 📈',400,0,0,1,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (94,94,'col_mxd1huo05peypcoa','-1008000002',499,1796385600,'پژوهشگران می‌گویند شمار شقایق‌های دریایی در این ساحل نسبت به پارسال دو برابر شده است',393,1,0,0,'[]',0,'[]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (95,95,'col_mxd1huo05peypcoa','-1008000002',498,1796382000,'Морской еж вернулся в бухту: за неделю насчитали сорок особей у старого причала',386,2,0,0,'[]','none','[{"kind":"custom","id":"77","count":1}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (96,96,'col_mxd1huo05peypcoa','-1008000002',497,1796378400,'Un informe explica por qué las lapas crecen más despacio en la zona norte del puerto',379,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (97,97,'col_mxd1huo05peypcoa','-1008000002',496,1796374800,'كشف الباحثون عن نوع من قنافذ البحر لم يسجل على هذا الساحل منذ سنوات 🌊',372,1,0,0,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (98,98,'col_mxd1huo05peypcoa','-1008000002',495,1796371200,'Під час відпливу біля хвилеріза з’явилися заводі з крабами та морськими анемонами',365,2,0,1,'[]',0,'[]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (99,99,'col_mxd1huo05peypcoa','-1008000002',494,1796367600,'Gelgit sırasında dalgakıran yanındaki kayalıklarda yeni bir midye kümesi görüldü',358,0,0,0,'[]','none','[{"kind":"custom","id":"77","count":1}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (100,100,'col_mxd1huo05peypcoa','-1008000002',493,1796364000,'The lowest spring tide of the year uncovered a ledge of anemones below the old harbour wall',351,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (101,101,'col_mxd1huo05peypcoa','-1008000002',492,1796360400,'Our count of limpets on the north ledge is up by a third since the spring survey 📈',344,2,0,0,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (102,102,'col_mxd1huo05peypcoa','-1008000002',491,1796356800,'Buy our handmade tide tables, printed on heavy paper and shipped to your door this week',337,0,0,0,'[]',0,'[]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (103,103,'col_mxd1huo05peypcoa','-1008000002',490,1796353200,'Forwarded from a neighbour: two seals rested on the rocks next to the lifeboat slip',90,1,1,1,'[]','none','[{"kind":"custom","id":"77","count":1}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (104,104,'col_mxd1huo05peypcoa','-1008000002',489,1796349600,'Странная история о причале, о которой модель предпочитает ничего не говорить вообще',323,2,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (105,105,'col_mxd1huo05peypcoa','-1008000002',488,1796346000,'Сегодня мы просто гуляли по берегу и смотрели на волны, ничего особенного не заметили',316,0,0,0,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (106,106,'col_mxd1huo05peypcoa','-1008000004',500,1796389200,'Completely unrelated: the football results of the village league from last Saturday',400,0,0,1,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (107,107,'col_mxd1huo05peypcoa','-1008000004',499,1796385600,'Сегодня мы просто гуляли по берегу и смотрели на волны, ничего особенного не заметили',393,1,0,0,'[]',0,'[]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (108,108,'col_mxd1huo05peypcoa','-1008000004',498,1796382000,'صور جميلة من رحلة الأمس إلى الشاطئ مع الأصدقاء والعائلة والقهوة',386,2,0,0,'[]','none','[{"kind":"custom","id":"77","count":1}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (109,109,'col_mxd1huo05peypcoa','7301',500,1796389200,'Волонтери рахують молюсків на камінні: цього місяця їх помітно побільшало 🐚',400,0,0,1,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (110,110,'col_mxd1huo05peypcoa','7301',499,1796385600,'Bu yıl kıyıdaki deniz kestanelerinin sayısı geçen yıla göre oldukça azaldı 🐡',393,1,0,0,'[]',0,'[]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (111,111,'col_mxd1huo05peypcoa','7301',498,1796382000,'El sábado habrá una caminata por la orilla, traed botas y muchas ganas de mirar piedras',386,2,0,0,'[]','none','[{"kind":"custom","id":"77","count":1}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (112,112,'col_mxd1huo05peypcoa','7301',497,1796378400,'صور جميلة من رحلة الأمس إلى الشاطئ مع الأصدقاء والعائلة والقهوة',379,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (113,113,'col_mxd1huo05peypcoa','7301',496,1796374800,'به نظر من کناره‌های سنگی بندر در زمستان زیباتر است، هوا سرد ولی دلپذیر است',372,1,0,0,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (114,114,'col_mxd1huo05peypcoa','7301',495,1796371200,'A long note on how shore crabs hide in the weed while the water drains from the pool',365,2,0,1,'[]',0,'[]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (115,115,'col_mxd1huo05peypcoa','7301',494,1796367600,'The meeting room has changed for this month, please look at the door before going in',358,0,0,0,'[]','none','[{"kind":"custom","id":"77","count":1}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (116,116,'col_mxd1huo05peypcoa','7301',493,1796364000,'Скидка и промокод на резиновые сапоги только сегодня, не пропустите свой шанс',351,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (117,117,'col_mxlm4yo095ou9vr8','-1008000001',500,1796907600,'The lowest spring tide of the year uncovered a ledge of anemones below the harbour wall',400,0,0,1,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (118,118,'col_mxlm4yo095ou9vr8','-1008000001',499,1796904000,'امروز آب دریا به پایین‌ترین اندازه رسید و حوضچه‌های سنگی کنار موج‌شکن پر از خرچنگ بود 🦀',393,1,0,0,'[]',0,'[]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (119,119,'col_mxlm4yo095ou9vr8','-1008000001',498,1796900400,'Во время отлива на камнях у маяка нашли колонию мидий, которой ещё весной здесь не было',386,2,0,0,'[]','none','[{"kind":"custom","id":"77","count":1}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (120,120,'col_mxlm4yo095ou9vr8','-1008000001',497,1796896800,'La marea bajó más de lo habitual y aparecieron pozas llenas de anémonas y cangrejos ermitaños',379,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (121,121,'col_mxlm4yo095ou9vr8','-1008000001',496,1796893200,'سجل مقياس المد في الميناء انخفاضاً غير معتاد هذا الصباح وظهرت الصخور المغطاة بالمحار',372,1,0,0,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (122,122,'col_mxlm4yo095ou9vr8','-1008000001',495,1796889600,'',365,2,0,1,'[]',0,'[]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (123,123,'col_mxlm4yo095ou9vr8','-1008000001',494,1796886000,'Morning',358,0,0,0,'[]','none','[{"kind":"custom","id":"77","count":1}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (124,124,'col_mxlm4yo095ou9vr8','-1008000001',493,1796882400,'🌊🦀🐚',351,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (125,125,'col_mxlm4yo095ou9vr8','-1008000001',492,1796878800,'https://example.org/tides/monday',344,2,0,0,'["https://example.org/tides/monday"]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (126,126,'col_mxlm4yo095ou9vr8','-1008000001',491,1796875200,'Giveaway! Subscribe to our channel and win a new pair of waterproof boots today',337,0,0,0,'[]',0,'[]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (127,127,'col_mxlm4yo095ou9vr8','-1008000001',490,1796871600,'Somebody posted a very odd story about the pier that the model would rather not judge',330,1,0,1,'[]','none','[{"kind":"custom","id":"77","count":1}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (128,128,'col_mxlm4yo095ou9vr8','-1008000001',489,1796868000,'I still think rock pools are the best thing about winter walks, whatever anybody says',323,2,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (129,129,'col_mxlm4yo095ou9vr8','-1008000001',488,1796864400,'Completely unrelated: the football results of the village league from last Saturday',316,0,0,0,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (130,130,'col_mxlm4yo095ou9vr8','-1008000002',500,1796907600,'Our count of limpets on the north ledge is up by a third since the spring survey 📈',400,0,0,1,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (131,131,'col_mxlm4yo095ou9vr8','-1008000002',499,1796904000,'پژوهشگران می‌گویند شمار شقایق‌های دریایی در این ساحل نسبت به پارسال دو برابر شده است',393,1,0,0,'[]',0,'[]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (132,132,'col_mxlm4yo095ou9vr8','-1008000002',498,1796900400,'Морской еж вернулся в бухту: за неделю насчитали сорок особей у старого причала',386,2,0,0,'[]','none','[{"kind":"custom","id":"77","count":1}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (133,133,'col_mxlm4yo095ou9vr8','-1008000002',497,1796896800,'Un informe explica por qué las lapas crecen más despacio en la zona norte del puerto',379,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (134,134,'col_mxlm4yo095ou9vr8','-1008000002',496,1796893200,'كشف الباحثون عن نوع من قنافذ البحر لم يسجل على هذا الساحل منذ سنوات 🌊',372,1,0,0,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (135,135,'col_mxlm4yo095ou9vr8','-1008000002',495,1796889600,'Під час відпливу біля хвилеріза з’явилися заводі з крабами та морськими анемонами',365,2,0,1,'[]',0,'[]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (136,136,'col_mxlm4yo095ou9vr8','-1008000002',494,1796886000,'Gelgit sırasında dalgakıran yanındaki kayalıklarda yeni bir midye kümesi görüldü',358,0,0,0,'[]','none','[{"kind":"custom","id":"77","count":1}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (137,137,'col_mxlm4yo095ou9vr8','-1008000002',493,1796882400,'The lowest spring tide of the year uncovered a ledge of anemones below the old harbour wall',351,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (138,138,'col_mxlm4yo095ou9vr8','-1008000002',492,1796878800,'Our count of limpets on the north ledge is up by a third since the spring survey 📈',344,2,0,0,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (139,139,'col_mxlm4yo095ou9vr8','-1008000002',491,1796875200,'Buy our handmade tide tables, printed on heavy paper and shipped to your door this week',337,0,0,0,'[]',0,'[]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (140,140,'col_mxlm4yo095ou9vr8','-1008000002',490,1796871600,'Forwarded from a neighbour: two seals rested on the rocks next to the lifeboat slip',90,1,1,1,'[]','none','[{"kind":"custom","id":"77","count":1}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (141,141,'col_mxlm4yo095ou9vr8','-1008000002',489,1796868000,'Странная история о причале, о которой модель предпочитает ничего не говорить вообще',323,2,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (142,142,'col_mxlm4yo095ou9vr8','-1008000002',488,1796864400,'Сегодня мы просто гуляли по берегу и смотрели на волны, ничего особенного не заметили',316,0,0,0,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (143,143,'col_mxlm4yo095ou9vr8','-1008000004',500,1796907600,'Completely unrelated: the football results of the village league from last Saturday',400,0,0,1,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (144,144,'col_mxlm4yo095ou9vr8','-1008000004',499,1796904000,'Сегодня мы просто гуляли по берегу и смотрели на волны, ничего особенного не заметили',393,1,0,0,'[]',0,'[]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (145,145,'col_mxlm4yo095ou9vr8','-1008000004',498,1796900400,'صور جميلة من رحلة الأمس إلى الشاطئ مع الأصدقاء والعائلة والقهوة',386,2,0,0,'[]','none','[{"kind":"custom","id":"77","count":1}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (146,146,'col_mxlm4yo095ou9vr8','7301',500,1796907600,'Волонтери рахують молюсків на камінні: цього місяця їх помітно побільшало 🐚',400,0,0,1,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (147,147,'col_mxlm4yo095ou9vr8','7301',499,1796904000,'Bu yıl kıyıdaki deniz kestanelerinin sayısı geçen yıla göre oldukça azaldı 🐡',393,1,0,0,'[]',0,'[]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (148,148,'col_mxlm4yo095ou9vr8','7301',498,1796900400,'El sábado habrá una caminata por la orilla, traed botas y muchas ganas de mirar piedras',386,2,0,0,'[]','none','[{"kind":"custom","id":"77","count":1}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (149,149,'col_mxlm4yo095ou9vr8','7301',497,1796896800,'صور جميلة من رحلة الأمس إلى الشاطئ مع الأصدقاء والعائلة والقهوة',379,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (150,150,'col_mxlm4yo095ou9vr8','7301',496,1796893200,'به نظر من کناره‌های سنگی بندر در زمستان زیباتر است، هوا سرد ولی دلپذیر است',372,1,0,0,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (151,151,'col_mxlm4yo095ou9vr8','7301',495,1796889600,'A long note on how shore crabs hide in the weed while the water drains from the pool',365,2,0,1,'[]',0,'[]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (152,152,'col_mxlm4yo095ou9vr8','7301',494,1796886000,'The meeting room has changed for this month, please look at the door before going in',358,0,0,0,'[]','none','[{"kind":"custom","id":"77","count":1}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (153,153,'col_mxlm4yo095ou9vr8','7301',493,1796882400,'Скидка и промокод на резиновые сапоги только сегодня, не пропустите свой шанс',351,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (154,154,'col_mxn1ktc0lorvg62v','-1008000001',500,1796994000,'The lowest spring tide of the year uncovered a ledge of anemones below the harbour wall',400,0,0,1,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (155,155,'col_mxn1ktc0lorvg62v','-1008000001',499,1796990400,'امروز آب دریا به پایین‌ترین اندازه رسید و حوضچه‌های سنگی کنار موج‌شکن پر از خرچنگ بود 🦀',393,1,0,0,'[]',0,'[]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (156,156,'col_mxn1ktc0lorvg62v','-1008000001',498,1796986800,'Во время отлива на камнях у маяка нашли колонию мидий, которой ещё весной здесь не было',386,2,0,0,'[]','none','[{"kind":"custom","id":"77","count":1}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (157,157,'col_mxn1ktc0lorvg62v','-1008000001',497,1796983200,'La marea bajó más de lo habitual y aparecieron pozas llenas de anémonas y cangrejos ermitaños',379,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (158,158,'col_mxn1ktc0lorvg62v','-1008000001',496,1796979600,'سجل مقياس المد في الميناء انخفاضاً غير معتاد هذا الصباح وظهرت الصخور المغطاة بالمحار',372,1,0,0,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (159,159,'col_mxn1ktc0lorvg62v','-1008000001',495,1796976000,'',365,2,0,1,'[]',0,'[]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (160,160,'col_mxn1ktc0lorvg62v','-1008000001',494,1796972400,'Morning',358,0,0,0,'[]','none','[{"kind":"custom","id":"77","count":1}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (161,161,'col_mxn1ktc0lorvg62v','-1008000001',493,1796968800,'🌊🦀🐚',351,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (162,162,'col_mxn1ktc0lorvg62v','-1008000001',492,1796965200,'https://example.org/tides/monday',344,2,0,0,'["https://example.org/tides/monday"]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (163,163,'col_mxn1ktc0lorvg62v','-1008000001',491,1796961600,'Giveaway! Subscribe to our channel and win a new pair of waterproof boots today',337,0,0,0,'[]',0,'[]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (164,164,'col_mxn1ktc0lorvg62v','-1008000001',490,1796958000,'Somebody posted a very odd story about the pier that the model would rather not judge',330,1,0,1,'[]','none','[{"kind":"custom","id":"77","count":1}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (165,165,'col_mxn1ktc0lorvg62v','-1008000001',489,1796954400,'I still think rock pools are the best thing about winter walks, whatever anybody says',323,2,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (166,166,'col_mxn1ktc0lorvg62v','-1008000001',488,1796950800,'Completely unrelated: the football results of the village league from last Saturday',316,0,0,0,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO selections (rowid,id,collection_id,status,snapshot,created_at,name,made_name) VALUES (1,'sel_mx7bqg00gd984309','col_mx7bqg00jpk8mb3z','finished','{"version":2,"wording":{"origin":"recorded","recorded":1},"dropKinds":{"origin":"recorded","recorded":["promotion","off_topic"]},"startedFrom":{"origin":"recorded","recorded":null},"criteria":{"topicStatement":{"origin":"recorded","recorded":"Life in rock pools at low tide"},"coverage":{"origin":"recorded","recorded":["Tides","Shore animals"]},"filterRules":{"origin":"recorded","recorded":["Drop posts that sell something"]}},"thresholds":{"relevanceThreshold":{"origin":"recorded","recorded":0.55},"minSignal":{"origin":"recorded","recorded":0.35}},"prefilter":{"minTextLength":{"origin":"recorded","recorded":40},"minViews":{"origin":"recorded","recorded":0},"dropForwards":{"origin":"recorded","recorded":false},"dropLinkOnly":{"origin":"recorded","recorded":true},"dropAdPatterns":{"origin":"recorded","recorded":true},"adPatterns":{"origin":"recorded","recorded":["(?i)\\b(розыгрыш|giveaway|конкурс|разыгрываем)\\b","(?i)\\b(скидка|промокод|promo ?code)\\b","(?i)\\b(подпишись|подпишитесь|subscribe)\\b.{0,40}\\b(канал|channel)\\b","(?i)\\b(реклама|advert|спонсор|sponsored)\\b","(?i)\\b(заработок|инвестиц|крипт|airdrop)\\b.{0,30}\\b(доход|прибыль|profit)\\b"]},"nearDuplicateThreshold":{"origin":"recorded","recorded":0.78},"languages":{"origin":"recorded","recorded":[]},"linkOnlyMinLetters":{"origin":"recorded","recorded":12},"scriptMinLetters":{"origin":"recorded","recorded":8},"scriptMinShare":{"origin":"recorded","recorded":0.6},"simhashBits":{"origin":"recorded","recorded":64},"shingles":{"origin":"recorded","recorded":[{"minWords":6,"size":3},{"minWords":3,"size":2}]},"languageScripts":{"origin":"recorded","recorded":{"ru":"cyrillic","uk":"cyrillic","be":"cyrillic","bg":"cyrillic","sr":"cyrillic","en":"latin","de":"latin","fr":"latin","es":"latin","it":"latin","pt":"latin","pl":"latin","nl":"latin","tr":"latin"}}},"jev":{"enabled":{"origin":"recorded","recorded":true},"model":{"origin":"recorded","recorded":"invented/jev"},"maxCharsPerPost":{"origin":"recorded","recorded":900},"maxPostsPerRequest":{"origin":"recorded","recorded":8},"maxCharsPerRequest":{"origin":"recorded","recorded":18000},"askKind":{"origin":"recorded","recorded":true}}}','2026-12-03T09:00:00.000Z','Everything about the pools',NULL);
INSERT INTO selections (rowid,id,collection_id,status,snapshot,created_at,name,made_name) VALUES (2,'sel_mx8r6ao04vpxse09','col_mx8r6ao0d18ejpp2','incomplete','{"version":2,"wording":{"origin":"recorded","recorded":1},"dropKinds":{"origin":"recorded","recorded":["promotion","off_topic"]},"startedFrom":{"origin":"recorded","recorded":null},"criteria":{"topicStatement":{"origin":"recorded","recorded":"Life in rock pools at low tide"},"coverage":{"origin":"recorded","recorded":["Tides","Shore animals"]},"filterRules":{"origin":"recorded","recorded":["Drop posts that sell something"]}},"thresholds":{"relevanceThreshold":{"origin":"recorded","recorded":0.55},"minSignal":{"origin":"recorded","recorded":0.35}},"prefilter":{"minTextLength":{"origin":"recorded","recorded":40},"minViews":{"origin":"recorded","recorded":0},"dropForwards":{"origin":"recorded","recorded":false},"dropLinkOnly":{"origin":"recorded","recorded":true},"dropAdPatterns":{"origin":"recorded","recorded":true},"adPatterns":{"origin":"recorded","recorded":["(?i)\\b(розыгрыш|giveaway|конкурс|разыгрываем)\\b","(?i)\\b(скидка|промокод|promo ?code)\\b","(?i)\\b(подпишись|подпишитесь|subscribe)\\b.{0,40}\\b(канал|channel)\\b","(?i)\\b(реклама|advert|спонсор|sponsored)\\b","(?i)\\b(заработок|инвестиц|крипт|airdrop)\\b.{0,30}\\b(доход|прибыль|profit)\\b"]},"nearDuplicateThreshold":{"origin":"recorded","recorded":0.78},"languages":{"origin":"recorded","recorded":[]},"linkOnlyMinLetters":{"origin":"recorded","recorded":12},"scriptMinLetters":{"origin":"recorded","recorded":8},"scriptMinShare":{"origin":"recorded","recorded":0.6},"simhashBits":{"origin":"recorded","recorded":64},"shingles":{"origin":"recorded","recorded":[{"minWords":6,"size":3},{"minWords":3,"size":2}]},"languageScripts":{"origin":"recorded","recorded":{"ru":"cyrillic","uk":"cyrillic","be":"cyrillic","bg":"cyrillic","sr":"cyrillic","en":"latin","de":"latin","fr":"latin","es":"latin","it":"latin","pt":"latin","pl":"latin","nl":"latin","tr":"latin"}}},"jev":{"enabled":{"origin":"recorded","recorded":true},"model":{"origin":"recorded","recorded":"invented/jev"},"maxCharsPerPost":{"origin":"recorded","recorded":900},"maxPostsPerRequest":{"origin":"recorded","recorded":8},"maxCharsPerRequest":{"origin":"recorded","recorded":18000},"askKind":{"origin":"recorded","recorded":true}}}','2026-12-04T09:00:00.000Z',NULL,NULL);
INSERT INTO selections (rowid,id,collection_id,status,snapshot,created_at,name,made_name) VALUES (3,'sel_mxa6m5c06mgfc68j','col_mxa6m5c03qcrc293','incomplete','{"version":2,"wording":{"origin":"recorded","recorded":1},"dropKinds":{"origin":"recorded","recorded":["promotion","off_topic"]},"startedFrom":{"origin":"recorded","recorded":null},"criteria":{"topicStatement":{"origin":"recorded","recorded":"The sea shore"},"coverage":{"origin":"recorded","recorded":["Tides"]},"filterRules":{"origin":"recorded","recorded":[]}},"thresholds":{"relevanceThreshold":{"origin":"recorded","recorded":0.55},"minSignal":{"origin":"recorded","recorded":0.35}},"prefilter":{"minTextLength":{"origin":"recorded","recorded":40},"minViews":{"origin":"recorded","recorded":0},"dropForwards":{"origin":"recorded","recorded":false},"dropLinkOnly":{"origin":"recorded","recorded":true},"dropAdPatterns":{"origin":"recorded","recorded":true},"adPatterns":{"origin":"recorded","recorded":["(?i)\\b(розыгрыш|giveaway|конкурс|разыгрываем)\\b","(?i)\\b(скидка|промокод|promo ?code)\\b","(?i)\\b(подпишись|подпишитесь|subscribe)\\b.{0,40}\\b(канал|channel)\\b","(?i)\\b(реклама|advert|спонсор|sponsored)\\b","(?i)\\b(заработок|инвестиц|крипт|airdrop)\\b.{0,30}\\b(доход|прибыль|profit)\\b"]},"nearDuplicateThreshold":{"origin":"recorded","recorded":0.78},"languages":{"origin":"recorded","recorded":[]},"linkOnlyMinLetters":{"origin":"recorded","recorded":12},"scriptMinLetters":{"origin":"recorded","recorded":8},"scriptMinShare":{"origin":"recorded","recorded":0.6},"simhashBits":{"origin":"recorded","recorded":64},"shingles":{"origin":"recorded","recorded":[{"minWords":6,"size":3},{"minWords":3,"size":2}]},"languageScripts":{"origin":"recorded","recorded":{"ru":"cyrillic","uk":"cyrillic","be":"cyrillic","bg":"cyrillic","sr":"cyrillic","en":"latin","de":"latin","fr":"latin","es":"latin","it":"latin","pt":"latin","pl":"latin","nl":"latin","tr":"latin"}}},"jev":{"enabled":{"origin":"recorded","recorded":true},"model":{"origin":"recorded","recorded":"invented/jev"},"maxCharsPerPost":{"origin":"recorded","recorded":900},"maxPostsPerRequest":{"origin":"recorded","recorded":8},"maxCharsPerRequest":{"origin":"recorded","recorded":18000},"askKind":{"origin":"recorded","recorded":true}}}','2026-12-05T09:00:00.000Z','Walk topic','Walk topic');
INSERT INTO selections (rowid,id,collection_id,status,snapshot,created_at,name,made_name) VALUES (4,'sel_mxbm2000qzrhuibl','col_mxbm20006e9sq7wb','incomplete','{"version":2,"wording":{"origin":"recorded","recorded":1},"dropKinds":{"origin":"recorded","recorded":["promotion","off_topic"]},"startedFrom":{"origin":"recorded","recorded":null},"criteria":{"topicStatement":{"origin":"recorded","recorded":"Nothing"},"coverage":{"origin":"recorded","recorded":["Tides","Shore animals"]},"filterRules":{"origin":"recorded","recorded":["Drop posts that sell something"]}},"thresholds":{"relevanceThreshold":{"origin":"recorded","recorded":0.55},"minSignal":{"origin":"recorded","recorded":0.35}},"prefilter":{"minTextLength":{"origin":"recorded","recorded":40},"minViews":{"origin":"recorded","recorded":0},"dropForwards":{"origin":"recorded","recorded":false},"dropLinkOnly":{"origin":"recorded","recorded":true},"dropAdPatterns":{"origin":"recorded","recorded":true},"adPatterns":{"origin":"recorded","recorded":["(?i)\\b(розыгрыш|giveaway|конкурс|разыгрываем)\\b","(?i)\\b(скидка|промокод|promo ?code)\\b","(?i)\\b(подпишись|подпишитесь|subscribe)\\b.{0,40}\\b(канал|channel)\\b","(?i)\\b(реклама|advert|спонсор|sponsored)\\b","(?i)\\b(заработок|инвестиц|крипт|airdrop)\\b.{0,30}\\b(доход|прибыль|profit)\\b"]},"nearDuplicateThreshold":{"origin":"recorded","recorded":0.78},"languages":{"origin":"recorded","recorded":[]},"linkOnlyMinLetters":{"origin":"recorded","recorded":12},"scriptMinLetters":{"origin":"recorded","recorded":8},"scriptMinShare":{"origin":"recorded","recorded":0.6},"simhashBits":{"origin":"recorded","recorded":64},"shingles":{"origin":"recorded","recorded":[{"minWords":6,"size":3},{"minWords":3,"size":2}]},"languageScripts":{"origin":"recorded","recorded":{"ru":"cyrillic","uk":"cyrillic","be":"cyrillic","bg":"cyrillic","sr":"cyrillic","en":"latin","de":"latin","fr":"latin","es":"latin","it":"latin","pt":"latin","pl":"latin","nl":"latin","tr":"latin"}}},"jev":{"enabled":{"origin":"recorded","recorded":true},"model":{"origin":"recorded","recorded":"invented/jev"},"maxCharsPerPost":{"origin":"recorded","recorded":900},"maxPostsPerRequest":{"origin":"recorded","recorded":8},"maxCharsPerRequest":{"origin":"recorded","recorded":18000},"askKind":{"origin":"recorded","recorded":true}}}','2026-12-06T09:00:00.000Z',NULL,NULL);
INSERT INTO selections (rowid,id,collection_id,status,snapshot,created_at,name,made_name) VALUES (5,'sel_mxd1huo0xvndmo41','col_mxd1huo05peypcoa','finished','{"version":2,"wording":{"origin":"recorded","recorded":1},"dropKinds":{"origin":"recorded","recorded":["promotion","off_topic"]},"startedFrom":{"origin":"recorded","recorded":null},"criteria":{"topicStatement":{"origin":"recorded","recorded":"The sea shore"},"coverage":{"origin":"recorded","recorded":["Tides"]},"filterRules":{"origin":"recorded","recorded":[]}},"thresholds":{"relevanceThreshold":{"origin":"recorded","recorded":0.55},"minSignal":{"origin":"recorded","recorded":0.35}},"prefilter":{"minTextLength":{"origin":"recorded","recorded":40},"minViews":{"origin":"recorded","recorded":0},"dropForwards":{"origin":"recorded","recorded":false},"dropLinkOnly":{"origin":"recorded","recorded":true},"dropAdPatterns":{"origin":"recorded","recorded":true},"adPatterns":{"origin":"recorded","recorded":["(?i)\\b(розыгрыш|giveaway|конкурс|разыгрываем)\\b","(?i)\\b(скидка|промокод|promo ?code)\\b","(?i)\\b(подпишись|подпишитесь|subscribe)\\b.{0,40}\\b(канал|channel)\\b","(?i)\\b(реклама|advert|спонсор|sponsored)\\b","(?i)\\b(заработок|инвестиц|крипт|airdrop)\\b.{0,30}\\b(доход|прибыль|profit)\\b"]},"nearDuplicateThreshold":{"origin":"recorded","recorded":0.78},"languages":{"origin":"recorded","recorded":[]},"linkOnlyMinLetters":{"origin":"recorded","recorded":12},"scriptMinLetters":{"origin":"recorded","recorded":8},"scriptMinShare":{"origin":"recorded","recorded":0.6},"simhashBits":{"origin":"recorded","recorded":64},"shingles":{"origin":"recorded","recorded":[{"minWords":6,"size":3},{"minWords":3,"size":2}]},"languageScripts":{"origin":"recorded","recorded":{"ru":"cyrillic","uk":"cyrillic","be":"cyrillic","bg":"cyrillic","sr":"cyrillic","en":"latin","de":"latin","fr":"latin","es":"latin","it":"latin","pt":"latin","pl":"latin","nl":"latin","tr":"latin"}}},"jev":{"enabled":{"origin":"recorded","recorded":true},"model":{"origin":"recorded","recorded":"invented/jev"},"maxCharsPerPost":{"origin":"recorded","recorded":900},"maxPostsPerRequest":{"origin":"recorded","recorded":8},"maxCharsPerRequest":{"origin":"recorded","recorded":18000},"askKind":{"origin":"recorded","recorded":true}}}','2026-12-07T09:00:00.000Z','Walk topic','Walk topic');
INSERT INTO selections (rowid,id,collection_id,status,snapshot,created_at,name,made_name) VALUES (6,'sel_mxd1i68o8gfkho0d','col_mxd1huo05peypcoa','finished','{"version":2,"criteria":{"topicStatement":{"origin":"recorded","recorded":"Life on harbour walls"},"coverage":{"origin":"recorded","recorded":["Tides","Shore animals"]},"filterRules":{"origin":"recorded","recorded":["Drop posts that sell something"]}},"thresholds":{"relevanceThreshold":{"origin":"recorded","recorded":0.55},"minSignal":{"origin":"recorded","recorded":0.35}},"dropKinds":{"origin":"recorded","recorded":["promotion","off_topic"]},"wording":{"origin":"recorded","recorded":1},"startedFrom":{"origin":"recorded","recorded":"sel_mxd1huo0xvndmo41"},"prefilter":{"minTextLength":{"origin":"recorded","recorded":40},"minViews":{"origin":"recorded","recorded":0},"dropForwards":{"origin":"recorded","recorded":false},"dropLinkOnly":{"origin":"recorded","recorded":true},"dropAdPatterns":{"origin":"recorded","recorded":true},"adPatterns":{"origin":"recorded","recorded":["(?i)\\b(розыгрыш|giveaway|конкурс|разыгрываем)\\b","(?i)\\b(скидка|промокод|promo ?code)\\b","(?i)\\b(подпишись|подпишитесь|subscribe)\\b.{0,40}\\b(канал|channel)\\b","(?i)\\b(реклама|advert|спонсор|sponsored)\\b","(?i)\\b(заработок|инвестиц|крипт|airdrop)\\b.{0,30}\\b(доход|прибыль|profit)\\b"]},"nearDuplicateThreshold":{"origin":"recorded","recorded":0.78},"languages":{"origin":"recorded","recorded":[]},"linkOnlyMinLetters":{"origin":"recorded","recorded":12},"scriptMinLetters":{"origin":"recorded","recorded":8},"scriptMinShare":{"origin":"recorded","recorded":0.6},"simhashBits":{"origin":"recorded","recorded":64},"shingles":{"origin":"recorded","recorded":[{"minWords":6,"size":3},{"minWords":3,"size":2}]},"languageScripts":{"origin":"recorded","recorded":{"ru":"cyrillic","uk":"cyrillic","be":"cyrillic","bg":"cyrillic","sr":"cyrillic","en":"latin","de":"latin","fr":"latin","es":"latin","it":"latin","pt":"latin","pl":"latin","nl":"latin","tr":"latin"}}},"jev":{"enabled":{"origin":"recorded","recorded":true},"model":{"origin":"recorded","recorded":"invented/jev"},"maxCharsPerPost":{"origin":"recorded","recorded":900},"maxPostsPerRequest":{"origin":"recorded","recorded":8},"maxCharsPerRequest":{"origin":"recorded","recorded":18000},"askKind":{"origin":"recorded","recorded":true}}}','2026-12-07T09:00:15.000Z',NULL,NULL);
INSERT INTO selections (rowid,id,collection_id,status,snapshot,created_at,name,made_name) VALUES (7,'sel_mxegxpc0bseh3rjm','col_mx7bqg00jpk8mb3z','finished','{"version":2,"criteria":{"topicStatement":{"origin":"recorded","recorded":"Life in rock pools at low tide"},"coverage":{"origin":"recorded","recorded":["Tides","Shore animals"]},"filterRules":{"origin":"recorded","recorded":["Drop posts that sell something"]}},"thresholds":{"relevanceThreshold":{"origin":"recorded","recorded":0.3},"minSignal":{"origin":"recorded","recorded":0.15}},"prefilter":{"minTextLength":{"origin":"recorded","recorded":40},"minViews":{"origin":"recorded","recorded":0},"dropForwards":{"origin":"recorded","recorded":false},"dropLinkOnly":{"origin":"recorded","recorded":true},"dropAdPatterns":{"origin":"recorded","recorded":true},"adPatterns":{"origin":"recorded","recorded":["(?i)\\b(розыгрыш|giveaway|конкурс|разыгрываем)\\b","(?i)\\b(скидка|промокод|promo ?code)\\b","(?i)\\b(подпишись|подпишитесь|subscribe)\\b.{0,40}\\b(канал|channel)\\b","(?i)\\b(реклама|advert|спонсор|sponsored)\\b","(?i)\\b(заработок|инвестиц|крипт|airdrop)\\b.{0,30}\\b(доход|прибыль|profit)\\b"]},"nearDuplicateThreshold":{"origin":"recorded","recorded":0.78},"languages":{"origin":"recorded","recorded":[]},"linkOnlyMinLetters":{"origin":"recorded","recorded":12},"scriptMinLetters":{"origin":"recorded","recorded":8},"scriptMinShare":{"origin":"recorded","recorded":0.6},"simhashBits":{"origin":"recorded","recorded":64},"shingles":{"origin":"recorded","recorded":[{"minWords":6,"size":3},{"minWords":3,"size":2}]},"languageScripts":{"origin":"recorded","recorded":{"ru":"cyrillic","uk":"cyrillic","be":"cyrillic","bg":"cyrillic","sr":"cyrillic","en":"latin","de":"latin","fr":"latin","es":"latin","it":"latin","pt":"latin","pl":"latin","nl":"latin","tr":"latin"}}},"jev":{"enabled":{"origin":"recorded","recorded":true},"model":{"origin":"recorded","recorded":"invented/jev"},"maxCharsPerPost":{"origin":"recorded","recorded":900},"maxPostsPerRequest":{"origin":"recorded","recorded":8},"maxCharsPerRequest":{"origin":"recorded","recorded":18000},"askKind":{"origin":"recorded","recorded":true}},"wording":{"origin":"recorded","recorded":1},"dropKinds":{"origin":"recorded","recorded":["promotion","off_topic"]},"startedFrom":{"origin":"recorded","recorded":"sel_mx7bqg00gd984309"}}','2026-12-08T09:00:00.000Z','Lower thresholds','Relevance from 0.30, Signal from 0.15');
INSERT INTO selections (rowid,id,collection_id,status,snapshot,created_at,name,made_name) VALUES (8,'sel_mxej2v408k7arim9','col_mx7bqg00jpk8mb3z','finished','{"version":2,"criteria":{"topicStatement":{"origin":"recorded","recorded":"Mussels and limpets"},"coverage":{"origin":"recorded","recorded":["Counts"]},"filterRules":{"origin":"recorded","recorded":["Drop posts that sell something","Drop posts about football"]}},"thresholds":{"relevanceThreshold":{"origin":"recorded","recorded":0.3},"minSignal":{"origin":"recorded","recorded":0.15}},"dropKinds":{"origin":"recorded","recorded":["promotion","off_topic"]},"wording":{"origin":"recorded","recorded":1},"startedFrom":{"origin":"recorded","recorded":"sel_mxegxpc0bseh3rjm"},"prefilter":{"minTextLength":{"origin":"recorded","recorded":40},"minViews":{"origin":"recorded","recorded":0},"dropForwards":{"origin":"recorded","recorded":false},"dropLinkOnly":{"origin":"recorded","recorded":true},"dropAdPatterns":{"origin":"recorded","recorded":true},"adPatterns":{"origin":"recorded","recorded":["(?i)\\b(розыгрыш|giveaway|конкурс|разыгрываем)\\b","(?i)\\b(скидка|промокод|promo ?code)\\b","(?i)\\b(подпишись|подпишитесь|subscribe)\\b.{0,40}\\b(канал|channel)\\b","(?i)\\b(реклама|advert|спонсор|sponsored)\\b","(?i)\\b(заработок|инвестиц|крипт|airdrop)\\b.{0,30}\\b(доход|прибыль|profit)\\b"]},"nearDuplicateThreshold":{"origin":"recorded","recorded":0.78},"languages":{"origin":"recorded","recorded":[]},"linkOnlyMinLetters":{"origin":"recorded","recorded":12},"scriptMinLetters":{"origin":"recorded","recorded":8},"scriptMinShare":{"origin":"recorded","recorded":0.6},"simhashBits":{"origin":"recorded","recorded":64},"shingles":{"origin":"recorded","recorded":[{"minWords":6,"size":3},{"minWords":3,"size":2}]},"languageScripts":{"origin":"recorded","recorded":{"ru":"cyrillic","uk":"cyrillic","be":"cyrillic","bg":"cyrillic","sr":"cyrillic","en":"latin","de":"latin","fr":"latin","es":"latin","it":"latin","pt":"latin","pl":"latin","nl":"latin","tr":"latin"}}},"jev":{"enabled":{"origin":"recorded","recorded":true},"model":{"origin":"recorded","recorded":"invented/jev"},"maxCharsPerPost":{"origin":"recorded","recorded":900},"maxPostsPerRequest":{"origin":"recorded","recorded":8},"maxCharsPerRequest":{"origin":"recorded","recorded":18000},"askKind":{"origin":"recorded","recorded":true}}}','2026-12-08T10:00:00.000Z','Mussels and limpets, Other coverage and 1 more','Mussels and limpets, Other coverage and 1 more');
INSERT INTO selections (rowid,id,collection_id,status,snapshot,created_at,name,made_name) VALUES (9,'sel_mxel80w055xidg0t','col_mx7bqg00jpk8mb3z','finished','{"version":2,"criteria":{"topicStatement":{"origin":"recorded","recorded":"Life in rock pools at low tide"},"coverage":{"origin":"recorded","recorded":["Tides","Shore animals"]},"filterRules":{"origin":"recorded","recorded":["Drop posts that sell something"]}},"thresholds":{"relevanceThreshold":{"origin":"recorded","recorded":0.55},"minSignal":{"origin":"recorded","recorded":0.35}},"prefilter":{"minTextLength":{"origin":"recorded","recorded":60},"minViews":{"origin":"recorded","recorded":0},"dropForwards":{"origin":"recorded","recorded":true},"dropLinkOnly":{"origin":"recorded","recorded":true},"dropAdPatterns":{"origin":"recorded","recorded":true},"adPatterns":{"origin":"recorded","recorded":["(?i)\\b(розыгрыш|giveaway|конкурс|разыгрываем)\\b","(?i)\\b(скидка|промокод|promo ?code)\\b","(?i)\\b(подпишись|подпишитесь|subscribe)\\b.{0,40}\\b(канал|channel)\\b","(?i)\\b(реклама|advert|спонсор|sponsored)\\b","(?i)\\b(заработок|инвестиц|крипт|airdrop)\\b.{0,30}\\b(доход|прибыль|profit)\\b"]},"nearDuplicateThreshold":{"origin":"recorded","recorded":0.78},"languages":{"origin":"recorded","recorded":[]},"linkOnlyMinLetters":{"origin":"recorded","recorded":12},"scriptMinLetters":{"origin":"recorded","recorded":8},"scriptMinShare":{"origin":"recorded","recorded":0.6},"simhashBits":{"origin":"recorded","recorded":64},"shingles":{"origin":"recorded","recorded":[{"minWords":6,"size":3},{"minWords":3,"size":2}]},"languageScripts":{"origin":"recorded","recorded":{"ru":"cyrillic","uk":"cyrillic","be":"cyrillic","bg":"cyrillic","sr":"cyrillic","en":"latin","de":"latin","fr":"latin","es":"latin","it":"latin","pt":"latin","pl":"latin","nl":"latin","tr":"latin"}}},"jev":{"enabled":{"origin":"recorded","recorded":true},"model":{"origin":"recorded","recorded":"invented/jev"},"maxCharsPerPost":{"origin":"recorded","recorded":900},"maxPostsPerRequest":{"origin":"recorded","recorded":8},"maxCharsPerRequest":{"origin":"recorded","recorded":18000},"askKind":{"origin":"recorded","recorded":true}},"wording":{"origin":"recorded","recorded":1},"dropKinds":{"origin":"recorded","recorded":["promotion","off_topic"]},"startedFrom":{"origin":"recorded","recorded":"sel_mx7bqg00gd984309"}}','2026-12-08T11:00:00.000Z','Prefilter: 60 letters and digits, Prefilter: forwards dropped','Prefilter: 60 letters and digits, Prefilter: forwards dropped');
INSERT INTO selections (rowid,id,collection_id,status,snapshot,created_at,name,made_name) VALUES (10,'sel_mxend6o0sarswcpo','col_mx7bqg00jpk8mb3z','incomplete','{"version":2,"criteria":{"topicStatement":{"origin":"recorded","recorded":"Seals on the slip"},"coverage":{"origin":"recorded","recorded":["Tides","Shore animals"]},"filterRules":{"origin":"recorded","recorded":["Drop posts that sell something"]}},"thresholds":{"relevanceThreshold":{"origin":"recorded","recorded":0.55},"minSignal":{"origin":"recorded","recorded":0.35}},"dropKinds":{"origin":"recorded","recorded":["promotion","off_topic"]},"wording":{"origin":"recorded","recorded":1},"startedFrom":{"origin":"recorded","recorded":"sel_mx7bqg00gd984309"},"prefilter":{"minTextLength":{"origin":"recorded","recorded":40},"minViews":{"origin":"recorded","recorded":0},"dropForwards":{"origin":"recorded","recorded":false},"dropLinkOnly":{"origin":"recorded","recorded":true},"dropAdPatterns":{"origin":"recorded","recorded":true},"adPatterns":{"origin":"recorded","recorded":["(?i)\\b(розыгрыш|giveaway|конкурс|разыгрываем)\\b","(?i)\\b(скидка|промокод|promo ?code)\\b","(?i)\\b(подпишись|подпишитесь|subscribe)\\b.{0,40}\\b(канал|channel)\\b","(?i)\\b(реклама|advert|спонсор|sponsored)\\b","(?i)\\b(заработок|инвестиц|крипт|airdrop)\\b.{0,30}\\b(доход|прибыль|profit)\\b"]},"nearDuplicateThreshold":{"origin":"recorded","recorded":0.78},"languages":{"origin":"recorded","recorded":[]},"linkOnlyMinLetters":{"origin":"recorded","recorded":12},"scriptMinLetters":{"origin":"recorded","recorded":8},"scriptMinShare":{"origin":"recorded","recorded":0.6},"simhashBits":{"origin":"recorded","recorded":64},"shingles":{"origin":"recorded","recorded":[{"minWords":6,"size":3},{"minWords":3,"size":2}]},"languageScripts":{"origin":"recorded","recorded":{"ru":"cyrillic","uk":"cyrillic","be":"cyrillic","bg":"cyrillic","sr":"cyrillic","en":"latin","de":"latin","fr":"latin","es":"latin","it":"latin","pt":"latin","pl":"latin","nl":"latin","tr":"latin"}}},"jev":{"enabled":{"origin":"recorded","recorded":true},"model":{"origin":"recorded","recorded":"invented/jev"},"maxCharsPerPost":{"origin":"recorded","recorded":900},"maxPostsPerRequest":{"origin":"recorded","recorded":8},"maxCharsPerRequest":{"origin":"recorded","recorded":18000},"askKind":{"origin":"recorded","recorded":true}}}','2026-12-08T12:00:00.000Z','Seals on the slip','Seals on the slip');
INSERT INTO selections (rowid,id,collection_id,status,snapshot,created_at,name,made_name) VALUES (12,'sel_mxixoqo0k499viih','col_mx7bqg00jpk8mb3z','finished','{"version":2,"criteria":{"topicStatement":{"origin":"recorded","recorded":"Life in rock pools at low tide"},"coverage":{"origin":"recorded","recorded":["Tides","Shore animals"]},"filterRules":{"origin":"recorded","recorded":["Drop posts that sell something"]}},"thresholds":{"relevanceThreshold":{"origin":"recorded","recorded":0.6},"minSignal":{"origin":"recorded","recorded":0.35}},"prefilter":{"minTextLength":{"origin":"recorded","recorded":40},"minViews":{"origin":"recorded","recorded":0},"dropForwards":{"origin":"recorded","recorded":false},"dropLinkOnly":{"origin":"recorded","recorded":true},"dropAdPatterns":{"origin":"recorded","recorded":true},"adPatterns":{"origin":"recorded","recorded":["(?i)\\b(розыгрыш|giveaway|конкурс|разыгрываем)\\b","(?i)\\b(скидка|промокод|promo ?code)\\b","(?i)\\b(подпишись|подпишитесь|subscribe)\\b.{0,40}\\b(канал|channel)\\b","(?i)\\b(реклама|advert|спонсор|sponsored)\\b","(?i)\\b(заработок|инвестиц|крипт|airdrop)\\b.{0,30}\\b(доход|прибыль|profit)\\b"]},"nearDuplicateThreshold":{"origin":"recorded","recorded":0.78},"languages":{"origin":"recorded","recorded":[]},"linkOnlyMinLetters":{"origin":"recorded","recorded":12},"scriptMinLetters":{"origin":"recorded","recorded":8},"scriptMinShare":{"origin":"recorded","recorded":0.6},"simhashBits":{"origin":"recorded","recorded":64},"shingles":{"origin":"recorded","recorded":[{"minWords":6,"size":3},{"minWords":3,"size":2}]},"languageScripts":{"origin":"recorded","recorded":{"ru":"cyrillic","uk":"cyrillic","be":"cyrillic","bg":"cyrillic","sr":"cyrillic","en":"latin","de":"latin","fr":"latin","es":"latin","it":"latin","pt":"latin","pl":"latin","nl":"latin","tr":"latin"}}},"jev":{"enabled":{"origin":"recorded","recorded":true},"model":{"origin":"recorded","recorded":"invented/jev"},"maxCharsPerPost":{"origin":"recorded","recorded":900},"maxPostsPerRequest":{"origin":"recorded","recorded":8},"maxCharsPerRequest":{"origin":"recorded","recorded":18000},"askKind":{"origin":"recorded","recorded":true}},"wording":{"origin":"recorded","recorded":1},"dropKinds":{"origin":"recorded","recorded":["promotion","off_topic"]},"startedFrom":{"origin":"recorded","recorded":"sel_mxivjkw00vs66ddz"}}','2026-12-11T12:00:00.000Z','Made from a deleted one','Relevance from 0.60');
INSERT INTO selections (rowid,id,collection_id,status,snapshot,created_at,name,made_name) VALUES (13,'sel_mxk6p400dpe53n2c','col_mx8r6ao0d18ejpp2','finished','{"version":2,"criteria":{"topicStatement":{"origin":"recorded","recorded":"Life in rock pools at low tide"},"coverage":{"origin":"recorded","recorded":["Tides","Shore animals"]},"filterRules":{"origin":"recorded","recorded":["Drop posts that sell something"]}},"thresholds":{"relevanceThreshold":{"origin":"recorded","recorded":0.55},"minSignal":{"origin":"recorded","recorded":0.35}},"dropKinds":{"origin":"recorded","recorded":["promotion","off_topic"]},"wording":{"origin":"recorded","recorded":1},"startedFrom":{"origin":"recorded","recorded":"sel_mx8r6ao04vpxse09"},"prefilter":{"minTextLength":{"origin":"recorded","recorded":40},"minViews":{"origin":"recorded","recorded":0},"dropForwards":{"origin":"recorded","recorded":false},"dropLinkOnly":{"origin":"recorded","recorded":true},"dropAdPatterns":{"origin":"recorded","recorded":true},"adPatterns":{"origin":"recorded","recorded":["(?i)\\b(розыгрыш|giveaway|конкурс|разыгрываем)\\b","(?i)\\b(скидка|промокод|promo ?code)\\b","(?i)\\b(подпишись|подпишитесь|subscribe)\\b.{0,40}\\b(канал|channel)\\b","(?i)\\b(реклама|advert|спонсор|sponsored)\\b","(?i)\\b(заработок|инвестиц|крипт|airdrop)\\b.{0,30}\\b(доход|прибыль|profit)\\b"]},"nearDuplicateThreshold":{"origin":"recorded","recorded":0.78},"languages":{"origin":"recorded","recorded":[]},"linkOnlyMinLetters":{"origin":"recorded","recorded":12},"scriptMinLetters":{"origin":"recorded","recorded":8},"scriptMinShare":{"origin":"recorded","recorded":0.6},"simhashBits":{"origin":"recorded","recorded":64},"shingles":{"origin":"recorded","recorded":[{"minWords":6,"size":3},{"minWords":3,"size":2}]},"languageScripts":{"origin":"recorded","recorded":{"ru":"cyrillic","uk":"cyrillic","be":"cyrillic","bg":"cyrillic","sr":"cyrillic","en":"latin","de":"latin","fr":"latin","es":"latin","it":"latin","pt":"latin","pl":"latin","nl":"latin","tr":"latin"}}},"jev":{"enabled":{"origin":"recorded","recorded":true},"model":{"origin":"recorded","recorded":"invented/jev"},"maxCharsPerPost":{"origin":"recorded","recorded":900},"maxPostsPerRequest":{"origin":"recorded","recorded":8},"maxCharsPerRequest":{"origin":"recorded","recorded":18000},"askKind":{"origin":"recorded","recorded":true}}}','2026-12-12T09:00:00.000Z','Asked again','Asked again');
INSERT INTO selections (rowid,id,collection_id,status,snapshot,created_at,name,made_name) VALUES (14,'sel_mxlm4yo0oj9mycqq','col_mxlm4yo095ou9vr8','finished','{"version":2,"wording":{"origin":"recorded","recorded":1},"dropKinds":{"origin":"recorded","recorded":["promotion","off_topic"]},"startedFrom":{"origin":"recorded","recorded":null},"criteria":{"topicStatement":{"origin":"recorded","recorded":"Life in rock pools at low tide"},"coverage":{"origin":"recorded","recorded":["Tides","Shore animals"]},"filterRules":{"origin":"recorded","recorded":["Drop posts that sell something"]}},"thresholds":{"relevanceThreshold":{"origin":"recorded","recorded":0.55},"minSignal":{"origin":"recorded","recorded":0.35}},"prefilter":{"minTextLength":{"origin":"recorded","recorded":40},"minViews":{"origin":"recorded","recorded":0},"dropForwards":{"origin":"recorded","recorded":false},"dropLinkOnly":{"origin":"recorded","recorded":true},"dropAdPatterns":{"origin":"recorded","recorded":true},"adPatterns":{"origin":"recorded","recorded":["(?i)\\b(розыгрыш|giveaway|конкурс|разыгрываем)\\b","(?i)\\b(скидка|промокод|promo ?code)\\b","(?i)\\b(подпишись|подпишитесь|subscribe)\\b.{0,40}\\b(канал|channel)\\b","(?i)\\b(реклама|advert|спонсор|sponsored)\\b","(?i)\\b(заработок|инвестиц|крипт|airdrop)\\b.{0,30}\\b(доход|прибыль|profit)\\b"]},"nearDuplicateThreshold":{"origin":"recorded","recorded":0.78},"languages":{"origin":"recorded","recorded":[]},"linkOnlyMinLetters":{"origin":"recorded","recorded":12},"scriptMinLetters":{"origin":"recorded","recorded":8},"scriptMinShare":{"origin":"recorded","recorded":0.6},"simhashBits":{"origin":"recorded","recorded":64},"shingles":{"origin":"recorded","recorded":[{"minWords":6,"size":3},{"minWords":3,"size":2}]},"languageScripts":{"origin":"recorded","recorded":{"ru":"cyrillic","uk":"cyrillic","be":"cyrillic","bg":"cyrillic","sr":"cyrillic","en":"latin","de":"latin","fr":"latin","es":"latin","it":"latin","pt":"latin","pl":"latin","nl":"latin","tr":"latin"}}},"jev":{"enabled":{"origin":"recorded","recorded":false},"model":{"origin":"recorded","recorded":"invented/jev"},"maxCharsPerPost":{"origin":"recorded","recorded":900},"maxPostsPerRequest":{"origin":"recorded","recorded":8},"maxCharsPerRequest":{"origin":"recorded","recorded":18000},"askKind":{"origin":"recorded","recorded":true}}}','2026-12-13T09:00:00.000Z',NULL,NULL);
INSERT INTO selections (rowid,id,collection_id,status,snapshot,created_at,name,made_name) VALUES (15,'sel_mxn1ktc0tulahqjk','col_mxn1ktc0lorvg62v','being_made','{"version":2,"wording":{"origin":"recorded","recorded":1},"dropKinds":{"origin":"recorded","recorded":["promotion","off_topic"]},"startedFrom":{"origin":"recorded","recorded":null},"criteria":{"topicStatement":{"origin":"recorded","recorded":"Life under the lamps"},"coverage":{"origin":"recorded","recorded":["Tides","Shore animals"]},"filterRules":{"origin":"recorded","recorded":["Drop posts that sell something"]}},"thresholds":{"relevanceThreshold":{"origin":"recorded","recorded":0.55},"minSignal":{"origin":"recorded","recorded":0.35}},"prefilter":{"minTextLength":{"origin":"recorded","recorded":40},"minViews":{"origin":"recorded","recorded":0},"dropForwards":{"origin":"recorded","recorded":false},"dropLinkOnly":{"origin":"recorded","recorded":true},"dropAdPatterns":{"origin":"recorded","recorded":true},"adPatterns":{"origin":"recorded","recorded":["(?i)\\b(розыгрыш|giveaway|конкурс|разыгрываем)\\b","(?i)\\b(скидка|промокод|promo ?code)\\b","(?i)\\b(подпишись|подпишитесь|subscribe)\\b.{0,40}\\b(канал|channel)\\b","(?i)\\b(реклама|advert|спонсор|sponsored)\\b","(?i)\\b(заработок|инвестиц|крипт|airdrop)\\b.{0,30}\\b(доход|прибыль|profit)\\b"]},"nearDuplicateThreshold":{"origin":"recorded","recorded":0.78},"languages":{"origin":"recorded","recorded":[]},"linkOnlyMinLetters":{"origin":"recorded","recorded":12},"scriptMinLetters":{"origin":"recorded","recorded":8},"scriptMinShare":{"origin":"recorded","recorded":0.6},"simhashBits":{"origin":"recorded","recorded":64},"shingles":{"origin":"recorded","recorded":[{"minWords":6,"size":3},{"minWords":3,"size":2}]},"languageScripts":{"origin":"recorded","recorded":{"ru":"cyrillic","uk":"cyrillic","be":"cyrillic","bg":"cyrillic","sr":"cyrillic","en":"latin","de":"latin","fr":"latin","es":"latin","it":"latin","pt":"latin","pl":"latin","nl":"latin","tr":"latin"}}},"jev":{"enabled":{"origin":"recorded","recorded":true},"model":{"origin":"recorded","recorded":"invented/jev"},"maxCharsPerPost":{"origin":"recorded","recorded":900},"maxPostsPerRequest":{"origin":"recorded","recorded":8},"maxCharsPerRequest":{"origin":"recorded","recorded":18000},"askKind":{"origin":"recorded","recorded":true}}}','2026-12-14T09:00:00.000Z',NULL,NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00gd984309',1,'keep',NULL,'{"relevance":0.96,"signal":0.9666666666666667,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00gd984309',2,'keep',NULL,'{"relevance":0.93,"signal":0.8666666666666667,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00gd984309',3,'keep',NULL,'{"relevance":0.9,"signal":0.7666666666666666,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00gd984309',4,'keep',NULL,'{"relevance":0.94,"signal":0.9333333333333332,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00gd984309',5,'keep',NULL,'{"relevance":0.91,"signal":0.7999999999999999,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00gd984309',6,'drop','no_text',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00gd984309',7,'drop','too_short',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00gd984309',8,'drop','emoji_or_punctuation_only',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00gd984309',9,'drop','link_only',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00gd984309',10,'drop','ad_pattern',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00gd984309',11,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_refusal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00gd984309',12,'keep',NULL,'{"relevance":0.54,"signal":0.43333333333333335,"kind":"opinion","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00gd984309',13,'keep',NULL,'{"relevance":0.12,"signal":0.4666666666666666,"kind":"off_topic","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00gd984309',14,'keep',NULL,'{"relevance":0.81,"signal":0.7333333333333334,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00gd984309',15,'keep',NULL,'{"relevance":0.86,"signal":0.7000000000000001,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00gd984309',16,'keep',NULL,'{"relevance":0.79,"signal":0.6333333333333333,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00gd984309',17,'keep',NULL,'{"relevance":0.72,"signal":0.6,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00gd984309',18,'keep',NULL,'{"relevance":0.88,"signal":0.9,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00gd984309',19,'keep',NULL,'{"relevance":0.89,"signal":0.7333333333333334,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00gd984309',20,'keep',NULL,'{"relevance":0.83,"signal":0.6666666666666666,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00gd984309',21,'drop','near_duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00gd984309',22,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00gd984309',23,'keep',NULL,'{"relevance":0.7,"signal":0.5333333333333333,"kind":"promotion","keep":false,"reason":"jev_promotion"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00gd984309',24,'keep',NULL,'{"relevance":0.62,"signal":0.5,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00gd984309',25,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_refusal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00gd984309',26,'keep',NULL,'{"relevance":0.3,"signal":0.19999999999999998,"kind":"other","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00gd984309',27,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00gd984309',28,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00gd984309',29,'keep',NULL,'{"relevance":0.22,"signal":0.26666666666666666,"kind":"other","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00gd984309',30,'keep',NULL,'{"relevance":0.67,"signal":0.5666666666666667,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00gd984309',31,'keep',NULL,'{"relevance":0.55,"signal":0.35000000000000003,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00gd984309',32,'keep',NULL,'{"relevance":0.57,"signal":0.3,"kind":"announcement","keep":false,"reason":"jev_low_signal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00gd984309',33,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00gd984309',34,'keep',NULL,'{"relevance":0.41,"signal":0.39999999999999997,"kind":"opinion","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00gd984309',35,'keep',NULL,'{"relevance":0.56,"signal":0.3333333333333333,"kind":"analysis","keep":false,"reason":"jev_low_signal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00gd984309',36,'keep',NULL,'{"relevance":0.6,"signal":0.06666666666666667,"kind":"announcement","keep":false,"reason":"jev_low_signal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00gd984309',37,'drop','ad_pattern',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx8r6ao04vpxse09',38,'keep',NULL,'{"relevance":0.96,"signal":0.9666666666666667,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx8r6ao04vpxse09',39,'keep',NULL,'{"relevance":0.93,"signal":0.8666666666666667,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx8r6ao04vpxse09',40,'keep',NULL,'{"relevance":0.9,"signal":0.7666666666666666,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx8r6ao04vpxse09',41,'keep',NULL,'{"relevance":0.94,"signal":0.9333333333333332,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx8r6ao04vpxse09',42,'keep',NULL,'{"relevance":0.91,"signal":0.7999999999999999,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx8r6ao04vpxse09',43,'drop','no_text',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx8r6ao04vpxse09',44,'drop','too_short',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx8r6ao04vpxse09',45,'drop','emoji_or_punctuation_only',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx8r6ao04vpxse09',46,'drop','link_only',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx8r6ao04vpxse09',47,'drop','ad_pattern',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx8r6ao04vpxse09',48,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_refusal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx8r6ao04vpxse09',49,'keep',NULL,'{"relevance":0.54,"signal":0.43333333333333335,"kind":"opinion","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx8r6ao04vpxse09',50,'keep',NULL,'{"relevance":0.12,"signal":0.4666666666666666,"kind":"off_topic","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx8r6ao04vpxse09',51,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx8r6ao04vpxse09',52,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx8r6ao04vpxse09',53,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx8r6ao04vpxse09',54,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx8r6ao04vpxse09',55,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx8r6ao04vpxse09',56,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx8r6ao04vpxse09',57,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx8r6ao04vpxse09',58,'drop','near_duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx8r6ao04vpxse09',59,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx8r6ao04vpxse09',60,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx8r6ao04vpxse09',61,'keep',NULL,'{"relevance":0.62,"signal":0.5,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx8r6ao04vpxse09',62,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_refusal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx8r6ao04vpxse09',63,'keep',NULL,'{"relevance":0.3,"signal":0.19999999999999998,"kind":"other","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx8r6ao04vpxse09',64,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx8r6ao04vpxse09',65,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx8r6ao04vpxse09',66,'keep',NULL,'{"relevance":0.22,"signal":0.26666666666666666,"kind":"other","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxa6m5c06mgfc68j',67,'keep',NULL,'{"relevance":0.96,"signal":0.9666666666666667,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxa6m5c06mgfc68j',68,'keep',NULL,'{"relevance":0.93,"signal":0.8666666666666667,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxa6m5c06mgfc68j',69,'keep',NULL,'{"relevance":0.9,"signal":0.7666666666666666,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxa6m5c06mgfc68j',70,'keep',NULL,'{"relevance":0.94,"signal":0.9333333333333332,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxa6m5c06mgfc68j',71,'keep',NULL,'{"relevance":0.91,"signal":0.7999999999999999,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxa6m5c06mgfc68j',72,'drop','no_text',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxa6m5c06mgfc68j',73,'drop','too_short',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxa6m5c06mgfc68j',74,'drop','emoji_or_punctuation_only',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxa6m5c06mgfc68j',75,'drop','link_only',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxa6m5c06mgfc68j',76,'drop','ad_pattern',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxa6m5c06mgfc68j',77,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_refusal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxa6m5c06mgfc68j',78,'keep',NULL,'{"relevance":0.54,"signal":0.43333333333333335,"kind":"opinion","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxa6m5c06mgfc68j',79,'keep',NULL,'{"relevance":0.12,"signal":0.4666666666666666,"kind":"off_topic","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1huo0xvndmo41',80,'keep',NULL,'{"relevance":0.96,"signal":0.9666666666666667,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1huo0xvndmo41',81,'keep',NULL,'{"relevance":0.93,"signal":0.8666666666666667,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1huo0xvndmo41',82,'keep',NULL,'{"relevance":0.9,"signal":0.7666666666666666,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1huo0xvndmo41',83,'keep',NULL,'{"relevance":0.94,"signal":0.9333333333333332,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1huo0xvndmo41',84,'keep',NULL,'{"relevance":0.91,"signal":0.7999999999999999,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1huo0xvndmo41',85,'drop','no_text',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1huo0xvndmo41',86,'drop','too_short',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1huo0xvndmo41',87,'drop','emoji_or_punctuation_only',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1huo0xvndmo41',88,'drop','link_only',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1huo0xvndmo41',89,'drop','ad_pattern',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1huo0xvndmo41',90,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_refusal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1huo0xvndmo41',91,'keep',NULL,'{"relevance":0.54,"signal":0.43333333333333335,"kind":"opinion","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1huo0xvndmo41',92,'keep',NULL,'{"relevance":0.12,"signal":0.4666666666666666,"kind":"off_topic","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1huo0xvndmo41',93,'keep',NULL,'{"relevance":0.81,"signal":0.7333333333333334,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1huo0xvndmo41',94,'keep',NULL,'{"relevance":0.86,"signal":0.7000000000000001,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1huo0xvndmo41',95,'keep',NULL,'{"relevance":0.79,"signal":0.6333333333333333,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1huo0xvndmo41',96,'keep',NULL,'{"relevance":0.72,"signal":0.6,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1huo0xvndmo41',97,'keep',NULL,'{"relevance":0.88,"signal":0.9,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1huo0xvndmo41',98,'keep',NULL,'{"relevance":0.89,"signal":0.7333333333333334,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1huo0xvndmo41',99,'keep',NULL,'{"relevance":0.83,"signal":0.6666666666666666,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1huo0xvndmo41',100,'drop','near_duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1huo0xvndmo41',101,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1huo0xvndmo41',102,'keep',NULL,'{"relevance":0.7,"signal":0.5333333333333333,"kind":"promotion","keep":false,"reason":"jev_promotion"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1huo0xvndmo41',103,'keep',NULL,'{"relevance":0.62,"signal":0.5,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1huo0xvndmo41',104,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_refusal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1huo0xvndmo41',105,'keep',NULL,'{"relevance":0.3,"signal":0.19999999999999998,"kind":"other","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1huo0xvndmo41',106,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1huo0xvndmo41',107,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1huo0xvndmo41',108,'keep',NULL,'{"relevance":0.22,"signal":0.26666666666666666,"kind":"other","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1huo0xvndmo41',109,'keep',NULL,'{"relevance":0.67,"signal":0.5666666666666667,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1huo0xvndmo41',110,'keep',NULL,'{"relevance":0.55,"signal":0.35000000000000003,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1huo0xvndmo41',111,'keep',NULL,'{"relevance":0.57,"signal":0.3,"kind":"announcement","keep":false,"reason":"jev_low_signal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1huo0xvndmo41',112,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1huo0xvndmo41',113,'keep',NULL,'{"relevance":0.41,"signal":0.39999999999999997,"kind":"opinion","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1huo0xvndmo41',114,'keep',NULL,'{"relevance":0.56,"signal":0.3333333333333333,"kind":"analysis","keep":false,"reason":"jev_low_signal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1huo0xvndmo41',115,'keep',NULL,'{"relevance":0.6,"signal":0.06666666666666667,"kind":"announcement","keep":false,"reason":"jev_low_signal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1huo0xvndmo41',116,'drop','ad_pattern',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1i68o8gfkho0d',80,'keep',NULL,'{"relevance":0.96,"signal":0.9666666666666667,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1i68o8gfkho0d',81,'keep',NULL,'{"relevance":0.93,"signal":0.8666666666666667,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1i68o8gfkho0d',82,'keep',NULL,'{"relevance":0.9,"signal":0.7666666666666666,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1i68o8gfkho0d',83,'keep',NULL,'{"relevance":0.94,"signal":0.9333333333333332,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1i68o8gfkho0d',84,'keep',NULL,'{"relevance":0.91,"signal":0.7999999999999999,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1i68o8gfkho0d',85,'drop','no_text',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1i68o8gfkho0d',86,'drop','too_short',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1i68o8gfkho0d',87,'drop','emoji_or_punctuation_only',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1i68o8gfkho0d',88,'drop','link_only',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1i68o8gfkho0d',89,'drop','ad_pattern',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1i68o8gfkho0d',90,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_refusal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1i68o8gfkho0d',91,'keep',NULL,'{"relevance":0.54,"signal":0.43333333333333335,"kind":"opinion","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1i68o8gfkho0d',92,'keep',NULL,'{"relevance":0.12,"signal":0.4666666666666666,"kind":"off_topic","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1i68o8gfkho0d',93,'keep',NULL,'{"relevance":0.81,"signal":0.7333333333333334,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1i68o8gfkho0d',94,'keep',NULL,'{"relevance":0.86,"signal":0.7000000000000001,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1i68o8gfkho0d',95,'keep',NULL,'{"relevance":0.79,"signal":0.6333333333333333,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1i68o8gfkho0d',96,'keep',NULL,'{"relevance":0.72,"signal":0.6,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1i68o8gfkho0d',97,'keep',NULL,'{"relevance":0.88,"signal":0.9,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1i68o8gfkho0d',98,'keep',NULL,'{"relevance":0.89,"signal":0.7333333333333334,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1i68o8gfkho0d',99,'keep',NULL,'{"relevance":0.83,"signal":0.6666666666666666,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1i68o8gfkho0d',100,'drop','near_duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1i68o8gfkho0d',101,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1i68o8gfkho0d',102,'keep',NULL,'{"relevance":0.7,"signal":0.5333333333333333,"kind":"promotion","keep":false,"reason":"jev_promotion"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1i68o8gfkho0d',103,'keep',NULL,'{"relevance":0.62,"signal":0.5,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1i68o8gfkho0d',104,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_refusal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1i68o8gfkho0d',105,'keep',NULL,'{"relevance":0.3,"signal":0.19999999999999998,"kind":"other","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1i68o8gfkho0d',106,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1i68o8gfkho0d',107,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1i68o8gfkho0d',108,'keep',NULL,'{"relevance":0.22,"signal":0.26666666666666666,"kind":"other","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1i68o8gfkho0d',109,'keep',NULL,'{"relevance":0.67,"signal":0.5666666666666667,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1i68o8gfkho0d',110,'keep',NULL,'{"relevance":0.55,"signal":0.35000000000000003,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1i68o8gfkho0d',111,'keep',NULL,'{"relevance":0.57,"signal":0.3,"kind":"announcement","keep":false,"reason":"jev_low_signal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1i68o8gfkho0d',112,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1i68o8gfkho0d',113,'keep',NULL,'{"relevance":0.41,"signal":0.39999999999999997,"kind":"opinion","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1i68o8gfkho0d',114,'keep',NULL,'{"relevance":0.56,"signal":0.3333333333333333,"kind":"analysis","keep":false,"reason":"jev_low_signal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1i68o8gfkho0d',115,'keep',NULL,'{"relevance":0.6,"signal":0.06666666666666667,"kind":"announcement","keep":false,"reason":"jev_low_signal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd1i68o8gfkho0d',116,'drop','ad_pattern',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc0bseh3rjm',1,'keep',NULL,'{"relevance":0.96,"signal":0.9666666666666667,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc0bseh3rjm',2,'keep',NULL,'{"relevance":0.93,"signal":0.8666666666666667,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc0bseh3rjm',3,'keep',NULL,'{"relevance":0.9,"signal":0.7666666666666666,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc0bseh3rjm',4,'keep',NULL,'{"relevance":0.94,"signal":0.9333333333333332,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc0bseh3rjm',5,'keep',NULL,'{"relevance":0.91,"signal":0.7999999999999999,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc0bseh3rjm',6,'drop','no_text',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc0bseh3rjm',7,'drop','too_short',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc0bseh3rjm',8,'drop','emoji_or_punctuation_only',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc0bseh3rjm',9,'drop','link_only',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc0bseh3rjm',10,'drop','ad_pattern',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc0bseh3rjm',11,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_refusal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc0bseh3rjm',12,'keep',NULL,'{"relevance":0.54,"signal":0.43333333333333335,"kind":"opinion","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc0bseh3rjm',13,'keep',NULL,'{"relevance":0.12,"signal":0.4666666666666666,"kind":"off_topic","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc0bseh3rjm',14,'keep',NULL,'{"relevance":0.81,"signal":0.7333333333333334,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc0bseh3rjm',15,'keep',NULL,'{"relevance":0.86,"signal":0.7000000000000001,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc0bseh3rjm',16,'keep',NULL,'{"relevance":0.79,"signal":0.6333333333333333,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc0bseh3rjm',17,'keep',NULL,'{"relevance":0.72,"signal":0.6,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc0bseh3rjm',18,'keep',NULL,'{"relevance":0.88,"signal":0.9,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc0bseh3rjm',19,'keep',NULL,'{"relevance":0.89,"signal":0.7333333333333334,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc0bseh3rjm',20,'keep',NULL,'{"relevance":0.83,"signal":0.6666666666666666,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc0bseh3rjm',21,'drop','near_duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc0bseh3rjm',22,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc0bseh3rjm',23,'keep',NULL,'{"relevance":0.7,"signal":0.5333333333333333,"kind":"promotion","keep":false,"reason":"jev_promotion"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc0bseh3rjm',24,'keep',NULL,'{"relevance":0.62,"signal":0.5,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc0bseh3rjm',25,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_refusal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc0bseh3rjm',26,'keep',NULL,'{"relevance":0.3,"signal":0.19999999999999998,"kind":"other","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc0bseh3rjm',27,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc0bseh3rjm',28,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc0bseh3rjm',29,'keep',NULL,'{"relevance":0.22,"signal":0.26666666666666666,"kind":"other","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc0bseh3rjm',30,'keep',NULL,'{"relevance":0.67,"signal":0.5666666666666667,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc0bseh3rjm',31,'keep',NULL,'{"relevance":0.55,"signal":0.35000000000000003,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc0bseh3rjm',32,'keep',NULL,'{"relevance":0.57,"signal":0.3,"kind":"announcement","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc0bseh3rjm',33,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc0bseh3rjm',34,'keep',NULL,'{"relevance":0.41,"signal":0.39999999999999997,"kind":"opinion","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc0bseh3rjm',35,'keep',NULL,'{"relevance":0.56,"signal":0.3333333333333333,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc0bseh3rjm',36,'keep',NULL,'{"relevance":0.6,"signal":0.06666666666666667,"kind":"announcement","keep":false,"reason":"jev_low_signal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc0bseh3rjm',37,'drop','ad_pattern',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxej2v408k7arim9',1,'keep',NULL,'{"relevance":0.96,"signal":0.9666666666666667,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxej2v408k7arim9',2,'keep',NULL,'{"relevance":0.93,"signal":0.8666666666666667,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxej2v408k7arim9',3,'keep',NULL,'{"relevance":0.9,"signal":0.7666666666666666,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxej2v408k7arim9',4,'keep',NULL,'{"relevance":0.94,"signal":0.9333333333333332,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxej2v408k7arim9',5,'keep',NULL,'{"relevance":0.91,"signal":0.7999999999999999,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxej2v408k7arim9',6,'drop','no_text',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxej2v408k7arim9',7,'drop','too_short',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxej2v408k7arim9',8,'drop','emoji_or_punctuation_only',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxej2v408k7arim9',9,'drop','link_only',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxej2v408k7arim9',10,'drop','ad_pattern',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxej2v408k7arim9',11,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_refusal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxej2v408k7arim9',12,'keep',NULL,'{"relevance":0.54,"signal":0.43333333333333335,"kind":"opinion","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxej2v408k7arim9',13,'keep',NULL,'{"relevance":0.12,"signal":0.4666666666666666,"kind":"off_topic","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxej2v408k7arim9',14,'keep',NULL,'{"relevance":0.81,"signal":0.7333333333333334,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxej2v408k7arim9',15,'keep',NULL,'{"relevance":0.86,"signal":0.7000000000000001,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxej2v408k7arim9',16,'keep',NULL,'{"relevance":0.79,"signal":0.6333333333333333,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxej2v408k7arim9',17,'keep',NULL,'{"relevance":0.72,"signal":0.6,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxej2v408k7arim9',18,'keep',NULL,'{"relevance":0.88,"signal":0.9,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxej2v408k7arim9',19,'keep',NULL,'{"relevance":0.89,"signal":0.7333333333333334,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxej2v408k7arim9',20,'keep',NULL,'{"relevance":0.83,"signal":0.6666666666666666,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxej2v408k7arim9',21,'drop','near_duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxej2v408k7arim9',22,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxej2v408k7arim9',23,'keep',NULL,'{"relevance":0.7,"signal":0.5333333333333333,"kind":"promotion","keep":false,"reason":"jev_promotion"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxej2v408k7arim9',24,'keep',NULL,'{"relevance":0.62,"signal":0.5,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxej2v408k7arim9',25,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_refusal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxej2v408k7arim9',26,'keep',NULL,'{"relevance":0.3,"signal":0.19999999999999998,"kind":"other","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxej2v408k7arim9',27,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxej2v408k7arim9',28,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxej2v408k7arim9',29,'keep',NULL,'{"relevance":0.22,"signal":0.26666666666666666,"kind":"other","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxej2v408k7arim9',30,'keep',NULL,'{"relevance":0.67,"signal":0.5666666666666667,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxej2v408k7arim9',31,'keep',NULL,'{"relevance":0.55,"signal":0.35000000000000003,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxej2v408k7arim9',32,'keep',NULL,'{"relevance":0.57,"signal":0.3,"kind":"announcement","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxej2v408k7arim9',33,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxej2v408k7arim9',34,'keep',NULL,'{"relevance":0.41,"signal":0.39999999999999997,"kind":"opinion","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxej2v408k7arim9',35,'keep',NULL,'{"relevance":0.56,"signal":0.3333333333333333,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxej2v408k7arim9',36,'keep',NULL,'{"relevance":0.6,"signal":0.06666666666666667,"kind":"announcement","keep":false,"reason":"jev_low_signal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxej2v408k7arim9',37,'drop','ad_pattern',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxel80w055xidg0t',1,'keep',NULL,'{"relevance":0.96,"signal":0.9666666666666667,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxel80w055xidg0t',2,'keep',NULL,'{"relevance":0.93,"signal":0.8666666666666667,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxel80w055xidg0t',3,'keep',NULL,'{"relevance":0.9,"signal":0.7666666666666666,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxel80w055xidg0t',4,'keep',NULL,'{"relevance":0.94,"signal":0.9333333333333332,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxel80w055xidg0t',5,'keep',NULL,'{"relevance":0.91,"signal":0.7999999999999999,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxel80w055xidg0t',6,'drop','no_text',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxel80w055xidg0t',7,'drop','too_short',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxel80w055xidg0t',8,'drop','emoji_or_punctuation_only',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxel80w055xidg0t',9,'drop','link_only',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxel80w055xidg0t',10,'drop','ad_pattern',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxel80w055xidg0t',11,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_refusal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxel80w055xidg0t',12,'keep',NULL,'{"relevance":0.54,"signal":0.43333333333333335,"kind":"opinion","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxel80w055xidg0t',13,'keep',NULL,'{"relevance":0.12,"signal":0.4666666666666666,"kind":"off_topic","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxel80w055xidg0t',14,'keep',NULL,'{"relevance":0.81,"signal":0.7333333333333334,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxel80w055xidg0t',15,'keep',NULL,'{"relevance":0.86,"signal":0.7000000000000001,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxel80w055xidg0t',16,'keep',NULL,'{"relevance":0.79,"signal":0.6333333333333333,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxel80w055xidg0t',17,'keep',NULL,'{"relevance":0.72,"signal":0.6,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxel80w055xidg0t',18,'drop','too_short',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxel80w055xidg0t',19,'keep',NULL,'{"relevance":0.89,"signal":0.7333333333333334,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxel80w055xidg0t',20,'keep',NULL,'{"relevance":0.83,"signal":0.6666666666666666,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxel80w055xidg0t',21,'drop','near_duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxel80w055xidg0t',22,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxel80w055xidg0t',23,'keep',NULL,'{"relevance":0.7,"signal":0.5333333333333333,"kind":"promotion","keep":false,"reason":"jev_promotion"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxel80w055xidg0t',24,'drop','forward',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxel80w055xidg0t',25,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_refusal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxel80w055xidg0t',26,'keep',NULL,'{"relevance":0.3,"signal":0.19999999999999998,"kind":"other","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxel80w055xidg0t',27,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxel80w055xidg0t',28,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxel80w055xidg0t',29,'drop','too_short',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxel80w055xidg0t',30,'keep',NULL,'{"relevance":0.67,"signal":0.5666666666666667,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxel80w055xidg0t',31,'keep',NULL,'{"relevance":0.55,"signal":0.35000000000000003,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxel80w055xidg0t',32,'keep',NULL,'{"relevance":0.57,"signal":0.3,"kind":"announcement","keep":false,"reason":"jev_low_signal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxel80w055xidg0t',33,'drop','too_short',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxel80w055xidg0t',34,'drop','too_short',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxel80w055xidg0t',35,'keep',NULL,'{"relevance":0.56,"signal":0.3333333333333333,"kind":"analysis","keep":false,"reason":"jev_low_signal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxel80w055xidg0t',36,'keep',NULL,'{"relevance":0.6,"signal":0.06666666666666667,"kind":"announcement","keep":false,"reason":"jev_low_signal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxel80w055xidg0t',37,'drop','ad_pattern',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxend6o0sarswcpo',1,'keep',NULL,'{"relevance":0.96,"signal":0.9666666666666667,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxend6o0sarswcpo',2,'keep',NULL,'{"relevance":0.93,"signal":0.8666666666666667,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxend6o0sarswcpo',3,'keep',NULL,'{"relevance":0.9,"signal":0.7666666666666666,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxend6o0sarswcpo',4,'keep',NULL,'{"relevance":0.94,"signal":0.9333333333333332,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxend6o0sarswcpo',5,'keep',NULL,'{"relevance":0.91,"signal":0.7999999999999999,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxend6o0sarswcpo',6,'drop','no_text',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxend6o0sarswcpo',7,'drop','too_short',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxend6o0sarswcpo',8,'drop','emoji_or_punctuation_only',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxend6o0sarswcpo',9,'drop','link_only',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxend6o0sarswcpo',10,'drop','ad_pattern',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxend6o0sarswcpo',11,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_refusal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxend6o0sarswcpo',12,'keep',NULL,'{"relevance":0.54,"signal":0.43333333333333335,"kind":"opinion","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxend6o0sarswcpo',13,'keep',NULL,'{"relevance":0.12,"signal":0.4666666666666666,"kind":"off_topic","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxend6o0sarswcpo',14,'keep',NULL,'{"relevance":0.81,"signal":0.7333333333333334,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxend6o0sarswcpo',15,'keep',NULL,'{"relevance":0.86,"signal":0.7000000000000001,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxend6o0sarswcpo',16,'keep',NULL,'{"relevance":0.79,"signal":0.6333333333333333,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxend6o0sarswcpo',17,'keep',NULL,'{"relevance":0.72,"signal":0.6,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxend6o0sarswcpo',18,'keep',NULL,'{"relevance":0.88,"signal":0.9,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxend6o0sarswcpo',19,'keep',NULL,'{"relevance":0.89,"signal":0.7333333333333334,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxend6o0sarswcpo',20,'keep',NULL,'{"relevance":0.83,"signal":0.6666666666666666,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxend6o0sarswcpo',21,'drop','near_duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxend6o0sarswcpo',22,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxend6o0sarswcpo',23,'keep',NULL,'{"relevance":0.7,"signal":0.5333333333333333,"kind":"promotion","keep":false,"reason":"jev_promotion"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxend6o0sarswcpo',24,'keep',NULL,'{"relevance":0.62,"signal":0.5,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxend6o0sarswcpo',25,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_refusal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxend6o0sarswcpo',26,'keep',NULL,'{"relevance":0.3,"signal":0.19999999999999998,"kind":"other","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxend6o0sarswcpo',27,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxend6o0sarswcpo',28,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxend6o0sarswcpo',29,'keep',NULL,'{"relevance":0.22,"signal":0.26666666666666666,"kind":"other","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxend6o0sarswcpo',30,'keep',NULL,'{"relevance":0.67,"signal":0.5666666666666667,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxend6o0sarswcpo',31,'keep',NULL,'{"relevance":0.55,"signal":0.35000000000000003,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxend6o0sarswcpo',32,'keep',NULL,'{"relevance":0.57,"signal":0.3,"kind":"announcement","keep":false,"reason":"jev_low_signal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxend6o0sarswcpo',33,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxend6o0sarswcpo',34,'keep',NULL,'{"relevance":0.41,"signal":0.39999999999999997,"kind":"opinion","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxend6o0sarswcpo',35,'keep',NULL,'{"relevance":0.56,"signal":0.3333333333333333,"kind":"analysis","keep":false,"reason":"jev_low_signal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxend6o0sarswcpo',36,'keep',NULL,'{"relevance":0.6,"signal":0.06666666666666667,"kind":"announcement","keep":false,"reason":"jev_low_signal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxend6o0sarswcpo',37,'drop','ad_pattern',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxixoqo0k499viih',1,'keep',NULL,'{"relevance":0.96,"signal":0.9666666666666667,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxixoqo0k499viih',2,'keep',NULL,'{"relevance":0.93,"signal":0.8666666666666667,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxixoqo0k499viih',3,'keep',NULL,'{"relevance":0.9,"signal":0.7666666666666666,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxixoqo0k499viih',4,'keep',NULL,'{"relevance":0.94,"signal":0.9333333333333332,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxixoqo0k499viih',5,'keep',NULL,'{"relevance":0.91,"signal":0.7999999999999999,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxixoqo0k499viih',6,'drop','no_text',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxixoqo0k499viih',7,'drop','too_short',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxixoqo0k499viih',8,'drop','emoji_or_punctuation_only',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxixoqo0k499viih',9,'drop','link_only',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxixoqo0k499viih',10,'drop','ad_pattern',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxixoqo0k499viih',11,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_refusal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxixoqo0k499viih',12,'keep',NULL,'{"relevance":0.54,"signal":0.43333333333333335,"kind":"opinion","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxixoqo0k499viih',13,'keep',NULL,'{"relevance":0.12,"signal":0.4666666666666666,"kind":"off_topic","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxixoqo0k499viih',14,'keep',NULL,'{"relevance":0.81,"signal":0.7333333333333334,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxixoqo0k499viih',15,'keep',NULL,'{"relevance":0.86,"signal":0.7000000000000001,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxixoqo0k499viih',16,'keep',NULL,'{"relevance":0.79,"signal":0.6333333333333333,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxixoqo0k499viih',17,'keep',NULL,'{"relevance":0.72,"signal":0.6,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxixoqo0k499viih',18,'keep',NULL,'{"relevance":0.88,"signal":0.9,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxixoqo0k499viih',19,'keep',NULL,'{"relevance":0.89,"signal":0.7333333333333334,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxixoqo0k499viih',20,'keep',NULL,'{"relevance":0.83,"signal":0.6666666666666666,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxixoqo0k499viih',21,'drop','near_duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxixoqo0k499viih',22,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxixoqo0k499viih',23,'keep',NULL,'{"relevance":0.7,"signal":0.5333333333333333,"kind":"promotion","keep":false,"reason":"jev_promotion"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxixoqo0k499viih',24,'keep',NULL,'{"relevance":0.62,"signal":0.5,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxixoqo0k499viih',25,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_refusal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxixoqo0k499viih',26,'keep',NULL,'{"relevance":0.3,"signal":0.19999999999999998,"kind":"other","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxixoqo0k499viih',27,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxixoqo0k499viih',28,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxixoqo0k499viih',29,'keep',NULL,'{"relevance":0.22,"signal":0.26666666666666666,"kind":"other","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxixoqo0k499viih',30,'keep',NULL,'{"relevance":0.67,"signal":0.5666666666666667,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxixoqo0k499viih',31,'keep',NULL,'{"relevance":0.55,"signal":0.35000000000000003,"kind":"news","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxixoqo0k499viih',32,'keep',NULL,'{"relevance":0.57,"signal":0.3,"kind":"announcement","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxixoqo0k499viih',33,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxixoqo0k499viih',34,'keep',NULL,'{"relevance":0.41,"signal":0.39999999999999997,"kind":"opinion","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxixoqo0k499viih',35,'keep',NULL,'{"relevance":0.56,"signal":0.3333333333333333,"kind":"analysis","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxixoqo0k499viih',36,'keep',NULL,'{"relevance":0.6,"signal":0.06666666666666667,"kind":"announcement","keep":false,"reason":"jev_low_signal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxixoqo0k499viih',37,'drop','ad_pattern',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxk6p400dpe53n2c',38,'keep',NULL,'{"relevance":0.96,"signal":0.9666666666666667,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxk6p400dpe53n2c',39,'keep',NULL,'{"relevance":0.93,"signal":0.8666666666666667,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxk6p400dpe53n2c',40,'keep',NULL,'{"relevance":0.9,"signal":0.7666666666666666,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxk6p400dpe53n2c',41,'keep',NULL,'{"relevance":0.94,"signal":0.9333333333333332,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxk6p400dpe53n2c',42,'keep',NULL,'{"relevance":0.91,"signal":0.7999999999999999,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxk6p400dpe53n2c',43,'drop','no_text',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxk6p400dpe53n2c',44,'drop','too_short',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxk6p400dpe53n2c',45,'drop','emoji_or_punctuation_only',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxk6p400dpe53n2c',46,'drop','link_only',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxk6p400dpe53n2c',47,'drop','ad_pattern',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxk6p400dpe53n2c',48,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_refusal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxk6p400dpe53n2c',49,'keep',NULL,'{"relevance":0.54,"signal":0.43333333333333335,"kind":"opinion","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxk6p400dpe53n2c',50,'keep',NULL,'{"relevance":0.12,"signal":0.4666666666666666,"kind":"off_topic","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxk6p400dpe53n2c',51,'keep',NULL,'{"relevance":0.81,"signal":0.7333333333333334,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxk6p400dpe53n2c',52,'keep',NULL,'{"relevance":0.86,"signal":0.7000000000000001,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxk6p400dpe53n2c',53,'keep',NULL,'{"relevance":0.79,"signal":0.6333333333333333,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxk6p400dpe53n2c',54,'keep',NULL,'{"relevance":0.72,"signal":0.6,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxk6p400dpe53n2c',55,'keep',NULL,'{"relevance":0.88,"signal":0.9,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxk6p400dpe53n2c',56,'keep',NULL,'{"relevance":0.89,"signal":0.7333333333333334,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxk6p400dpe53n2c',57,'keep',NULL,'{"relevance":0.83,"signal":0.6666666666666666,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxk6p400dpe53n2c',58,'drop','near_duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxk6p400dpe53n2c',59,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxk6p400dpe53n2c',60,'keep',NULL,'{"relevance":0.7,"signal":0.5333333333333333,"kind":"promotion","keep":false,"reason":"jev_promotion"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxk6p400dpe53n2c',61,'keep',NULL,'{"relevance":0.62,"signal":0.5,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxk6p400dpe53n2c',62,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_refusal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxk6p400dpe53n2c',63,'keep',NULL,'{"relevance":0.3,"signal":0.19999999999999998,"kind":"other","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxk6p400dpe53n2c',64,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxk6p400dpe53n2c',65,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxk6p400dpe53n2c',66,'keep',NULL,'{"relevance":0.22,"signal":0.26666666666666666,"kind":"other","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxlm4yo0oj9mycqq',117,'keep',NULL,'{"relevance":1,"signal":1,"kind":null,"keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxlm4yo0oj9mycqq',118,'keep',NULL,'{"relevance":1,"signal":1,"kind":null,"keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxlm4yo0oj9mycqq',119,'keep',NULL,'{"relevance":1,"signal":1,"kind":null,"keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxlm4yo0oj9mycqq',120,'keep',NULL,'{"relevance":1,"signal":1,"kind":null,"keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxlm4yo0oj9mycqq',121,'keep',NULL,'{"relevance":1,"signal":1,"kind":null,"keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxlm4yo0oj9mycqq',122,'drop','no_text',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxlm4yo0oj9mycqq',123,'drop','too_short',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxlm4yo0oj9mycqq',124,'drop','emoji_or_punctuation_only',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxlm4yo0oj9mycqq',125,'drop','link_only',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxlm4yo0oj9mycqq',126,'drop','ad_pattern',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxlm4yo0oj9mycqq',127,'keep',NULL,'{"relevance":1,"signal":1,"kind":null,"keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxlm4yo0oj9mycqq',128,'keep',NULL,'{"relevance":1,"signal":1,"kind":null,"keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxlm4yo0oj9mycqq',129,'keep',NULL,'{"relevance":1,"signal":1,"kind":null,"keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxlm4yo0oj9mycqq',130,'keep',NULL,'{"relevance":1,"signal":1,"kind":null,"keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxlm4yo0oj9mycqq',131,'keep',NULL,'{"relevance":1,"signal":1,"kind":null,"keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxlm4yo0oj9mycqq',132,'keep',NULL,'{"relevance":1,"signal":1,"kind":null,"keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxlm4yo0oj9mycqq',133,'keep',NULL,'{"relevance":1,"signal":1,"kind":null,"keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxlm4yo0oj9mycqq',134,'keep',NULL,'{"relevance":1,"signal":1,"kind":null,"keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxlm4yo0oj9mycqq',135,'keep',NULL,'{"relevance":1,"signal":1,"kind":null,"keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxlm4yo0oj9mycqq',136,'keep',NULL,'{"relevance":1,"signal":1,"kind":null,"keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxlm4yo0oj9mycqq',137,'drop','near_duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxlm4yo0oj9mycqq',138,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxlm4yo0oj9mycqq',139,'keep',NULL,'{"relevance":1,"signal":1,"kind":null,"keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxlm4yo0oj9mycqq',140,'keep',NULL,'{"relevance":1,"signal":1,"kind":null,"keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxlm4yo0oj9mycqq',141,'keep',NULL,'{"relevance":1,"signal":1,"kind":null,"keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxlm4yo0oj9mycqq',142,'keep',NULL,'{"relevance":1,"signal":1,"kind":null,"keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxlm4yo0oj9mycqq',143,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxlm4yo0oj9mycqq',144,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxlm4yo0oj9mycqq',145,'keep',NULL,'{"relevance":1,"signal":1,"kind":null,"keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxlm4yo0oj9mycqq',146,'keep',NULL,'{"relevance":1,"signal":1,"kind":null,"keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxlm4yo0oj9mycqq',147,'keep',NULL,'{"relevance":1,"signal":1,"kind":null,"keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxlm4yo0oj9mycqq',148,'keep',NULL,'{"relevance":1,"signal":1,"kind":null,"keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxlm4yo0oj9mycqq',149,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxlm4yo0oj9mycqq',150,'keep',NULL,'{"relevance":1,"signal":1,"kind":null,"keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxlm4yo0oj9mycqq',151,'keep',NULL,'{"relevance":1,"signal":1,"kind":null,"keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxlm4yo0oj9mycqq',152,'keep',NULL,'{"relevance":1,"signal":1,"kind":null,"keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxlm4yo0oj9mycqq',153,'drop','ad_pattern',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxn1ktc0tulahqjk',154,'keep',NULL,'{"relevance":0.96,"signal":0.9666666666666667,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxn1ktc0tulahqjk',155,'keep',NULL,'{"relevance":0.93,"signal":0.8666666666666667,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxn1ktc0tulahqjk',156,'keep',NULL,'{"relevance":0.9,"signal":0.7666666666666666,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxn1ktc0tulahqjk',157,'keep',NULL,'{"relevance":0.94,"signal":0.9333333333333332,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxn1ktc0tulahqjk',158,'keep',NULL,'{"relevance":0.91,"signal":0.7999999999999999,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxn1ktc0tulahqjk',159,'drop','no_text',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxn1ktc0tulahqjk',160,'drop','too_short',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxn1ktc0tulahqjk',161,'drop','emoji_or_punctuation_only',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxn1ktc0tulahqjk',162,'drop','link_only',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxn1ktc0tulahqjk',163,'drop','ad_pattern',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxn1ktc0tulahqjk',164,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_refusal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxn1ktc0tulahqjk',165,'keep',NULL,'{"relevance":0.54,"signal":0.43333333333333335,"kind":"opinion","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxn1ktc0tulahqjk',166,'keep',NULL,'{"relevance":0.12,"signal":0.4666666666666666,"kind":"off_topic","keep":false,"reason":"jev_off_topic"}');
INSERT INTO analyses (rowid,id,selection_id,kind,status,created_at,snapshot,answer,made_from_id) VALUES (1,'ana_mx7bqt48isxiap4r','sel_mx7bqg00gd984309','digest','done','2026-12-03T09:00:17.000Z','{"version":2,"projectName":{"origin":"recorded","recorded":"Rock pools"},"topicStatement":{"origin":"recorded","recorded":"Life in rock pools at low tide"},"coverage":{"origin":"recorded","recorded":["Tides","Shore animals"]},"filterRules":{"origin":"recorded","recorded":["Drop posts that sell something"]},"criteriaFromProject":{"origin":"recorded","recorded":[]},"sections":{"origin":"recorded","recorded":["What happened","Signals","Notable"]},"sourceNote":{"origin":"recorded","recorded":"Hobby observers."},"language":{"origin":"recorded","recorded":"en"},"reasoningEffort":{"origin":"recorded","recorded":"medium"},"window":{"sinceUnix":{"origin":"recorded","recorded":1795683600},"untilUnix":{"origin":"recorded","recorded":1796288415}},"models":{"writer":{"origin":"recorded","recorded":"invented/writer"},"filter":{"origin":"recorded","recorded":"invented/filter"},"proofread":{"origin":"recorded","recorded":"invented/filter"},"jev":{"origin":"recorded","recorded":"invented/jev"}},"proofreading":{"origin":"recorded","recorded":true},"wording":{"origin":"recorded","recorded":1},"limits":{"filterStage":{"origin":"recorded","recorded":"always"},"autoSkipFilterMaxChars":{"origin":"recorded","recorded":12000},"filterInputCap":{"origin":"recorded","recorded":400},"filterBatchPosts":{"origin":"recorded","recorded":20},"filterPostChars":{"origin":"recorded","recorded":900},"filterTemperature":{"origin":"recorded","recorded":0.1},"writerMaxInputChars":{"origin":"recorded","recorded":60000},"postOverheadChars":{"origin":"recorded","recorded":160},"mechanicalGistChars":{"origin":"recorded","recorded":160},"maxItemsForWriter":{"origin":"recorded","recorded":60},"writerPostChars":{"origin":"recorded","recorded":420},"writerMaxChannels":{"origin":"recorded","recorded":40},"writerMaxTokens":{"origin":"recorded","recorded":16000},"temperature":{"origin":"recorded","recorded":0.2},"sectionIds":{"origin":"recorded","recorded":["what_happened","signals","notable_posts"]}}}',NULL,NULL);
INSERT INTO analyses (rowid,id,selection_id,kind,status,created_at,snapshot,answer,made_from_id) VALUES (2,'ana_mx8r6kp4wt0npy9r','sel_mx8r6ao04vpxse09','digest','done','2026-12-04T09:00:13.000Z','{"version":2,"projectName":{"origin":"recorded","recorded":"Rock pools"},"topicStatement":{"origin":"recorded","recorded":"Life in rock pools at low tide"},"coverage":{"origin":"recorded","recorded":["Tides","Shore animals"]},"filterRules":{"origin":"recorded","recorded":["Drop posts that sell something"]},"criteriaFromProject":{"origin":"recorded","recorded":[]},"sections":{"origin":"recorded","recorded":["What happened","Signals","Notable"]},"sourceNote":{"origin":"recorded","recorded":"Hobby observers."},"language":{"origin":"recorded","recorded":"en"},"reasoningEffort":{"origin":"recorded","recorded":"medium"},"window":{"sinceUnix":{"origin":"recorded","recorded":1795770000},"untilUnix":{"origin":"recorded","recorded":1796374811}},"models":{"writer":{"origin":"recorded","recorded":"invented/writer"},"filter":{"origin":"recorded","recorded":"invented/filter"},"proofread":{"origin":"recorded","recorded":"invented/filter"},"jev":{"origin":"recorded","recorded":"invented/jev"}},"proofreading":{"origin":"recorded","recorded":true},"wording":{"origin":"recorded","recorded":1},"limits":{"filterStage":{"origin":"recorded","recorded":"always"},"autoSkipFilterMaxChars":{"origin":"recorded","recorded":12000},"filterInputCap":{"origin":"recorded","recorded":400},"filterBatchPosts":{"origin":"recorded","recorded":20},"filterPostChars":{"origin":"recorded","recorded":900},"filterTemperature":{"origin":"recorded","recorded":0.1},"writerMaxInputChars":{"origin":"recorded","recorded":60000},"postOverheadChars":{"origin":"recorded","recorded":160},"mechanicalGistChars":{"origin":"recorded","recorded":160},"maxItemsForWriter":{"origin":"recorded","recorded":60},"writerPostChars":{"origin":"recorded","recorded":420},"writerMaxChannels":{"origin":"recorded","recorded":40},"writerMaxTokens":{"origin":"recorded","recorded":16000},"temperature":{"origin":"recorded","recorded":0.2},"sectionIds":{"origin":"recorded","recorded":["what_happened","signals","notable_posts"]}}}',NULL,NULL);
INSERT INTO analyses (rowid,id,selection_id,kind,status,created_at,snapshot,answer,made_from_id) VALUES (3,'ana_mxd1idygxo402m1y','sel_mxd1i68o8gfkho0d','digest','done','2026-12-07T09:00:25.000Z','{"version":2,"projectName":{"origin":"recorded","recorded":"Night trains"},"topicStatement":{"origin":"recorded","recorded":"Life on harbour walls"},"coverage":{"origin":"recorded","recorded":["Tides","Shore animals"]},"filterRules":{"origin":"recorded","recorded":["Drop posts that sell something"]},"criteriaFromProject":{"origin":"recorded","recorded":[]},"sections":{"origin":"recorded","recorded":["What happened","Signals","Notable"]},"sourceNote":{"origin":"recorded","recorded":"Hobby observers."},"language":{"origin":"recorded","recorded":"en"},"reasoningEffort":{"origin":"recorded","recorded":"medium"},"window":{"sinceUnix":{"origin":"recorded","recorded":1796029200},"untilUnix":{"origin":"recorded","recorded":1796634015}},"models":{"writer":{"origin":"recorded","recorded":"invented/writer"},"filter":{"origin":"recorded","recorded":"invented/filter"},"proofread":{"origin":"recorded","recorded":"invented/filter"},"jev":{"origin":"recorded","recorded":"invented/jev"}},"proofreading":{"origin":"recorded","recorded":true},"wording":{"origin":"recorded","recorded":1},"limits":{"filterStage":{"origin":"recorded","recorded":"always"},"autoSkipFilterMaxChars":{"origin":"recorded","recorded":12000},"filterInputCap":{"origin":"recorded","recorded":400},"filterBatchPosts":{"origin":"recorded","recorded":20},"filterPostChars":{"origin":"recorded","recorded":900},"filterTemperature":{"origin":"recorded","recorded":0.1},"writerMaxInputChars":{"origin":"recorded","recorded":60000},"postOverheadChars":{"origin":"recorded","recorded":160},"mechanicalGistChars":{"origin":"recorded","recorded":160},"maxItemsForWriter":{"origin":"recorded","recorded":60},"writerPostChars":{"origin":"recorded","recorded":420},"writerMaxChannels":{"origin":"recorded","recorded":40},"writerMaxTokens":{"origin":"recorded","recorded":16000},"temperature":{"origin":"recorded","recorded":0.2},"sectionIds":{"origin":"recorded","recorded":["what_happened","signals","notable_posts"]}}}',NULL,NULL);
INSERT INTO analyses (rowid,id,selection_id,kind,status,created_at,snapshot,answer,made_from_id) VALUES (4,'ana_mxfwdljkm97a15b2','sel_mxegxpc0bseh3rjm','digest','done','2026-12-09T09:00:02.000Z','{"version":2,"projectName":{"origin":"recorded","recorded":"Rock pools"},"topicStatement":{"origin":"recorded","recorded":"Life in rock pools at low tide"},"coverage":{"origin":"recorded","recorded":["Tides","Shore animals"]},"filterRules":{"origin":"recorded","recorded":["Drop posts that sell something"]},"criteriaFromProject":{"origin":"recorded","recorded":[]},"sections":{"origin":"recorded","recorded":["What happened","Signals","Notable"]},"sourceNote":{"origin":"recorded","recorded":"Hobby observers."},"language":{"origin":"recorded","recorded":"en"},"reasoningEffort":{"origin":"recorded","recorded":"medium"},"window":{"sinceUnix":{"origin":"recorded","recorded":1795683600},"untilUnix":{"origin":"recorded","recorded":1796288415}},"models":{"writer":{"origin":"recorded","recorded":"invented/writer"},"filter":{"origin":"recorded","recorded":"invented/filter"},"proofread":{"origin":"recorded","recorded":"invented/filter"},"jev":{"origin":"recorded","recorded":"invented/jev"}},"proofreading":{"origin":"recorded","recorded":true},"wording":{"origin":"recorded","recorded":1},"limits":{"filterStage":{"origin":"recorded","recorded":"always"},"autoSkipFilterMaxChars":{"origin":"recorded","recorded":12000},"filterInputCap":{"origin":"recorded","recorded":400},"filterBatchPosts":{"origin":"recorded","recorded":20},"filterPostChars":{"origin":"recorded","recorded":900},"filterTemperature":{"origin":"recorded","recorded":0.1},"writerMaxInputChars":{"origin":"recorded","recorded":60000},"postOverheadChars":{"origin":"recorded","recorded":160},"mechanicalGistChars":{"origin":"recorded","recorded":160},"maxItemsForWriter":{"origin":"recorded","recorded":60},"writerPostChars":{"origin":"recorded","recorded":420},"writerMaxChannels":{"origin":"recorded","recorded":40},"writerMaxTokens":{"origin":"recorded","recorded":16000},"temperature":{"origin":"recorded","recorded":0.2},"sectionIds":{"origin":"recorded","recorded":["what_happened","signals","notable_posts"]}}}',NULL,NULL);
INSERT INTO analyses (rowid,id,selection_id,kind,status,created_at,snapshot,answer,made_from_id) VALUES (5,'ana_mxfyirbk8xy8z6vo','sel_mxej2v408k7arim9','digest','digest_deleted','2026-12-09T10:00:02.000Z','{"version":2,"projectName":{"origin":"recorded","recorded":"Rock pools"},"topicStatement":{"origin":"recorded","recorded":"Mussels and limpets"},"coverage":{"origin":"recorded","recorded":["Counts"]},"filterRules":{"origin":"recorded","recorded":["Drop posts that sell something","Drop posts about football"]},"criteriaFromProject":{"origin":"recorded","recorded":[]},"sections":{"origin":"recorded","recorded":["What happened","Signals","Notable"]},"sourceNote":{"origin":"recorded","recorded":"Hobby observers."},"language":{"origin":"recorded","recorded":"en"},"reasoningEffort":{"origin":"recorded","recorded":"medium"},"window":{"sinceUnix":{"origin":"recorded","recorded":1795683600},"untilUnix":{"origin":"recorded","recorded":1796288415}},"models":{"writer":{"origin":"recorded","recorded":"invented/writer"},"filter":{"origin":"recorded","recorded":"invented/filter"},"proofread":{"origin":"recorded","recorded":"invented/filter"},"jev":{"origin":"recorded","recorded":"invented/jev"}},"proofreading":{"origin":"recorded","recorded":true},"wording":{"origin":"recorded","recorded":1},"limits":{"filterStage":{"origin":"recorded","recorded":"always"},"autoSkipFilterMaxChars":{"origin":"recorded","recorded":12000},"filterInputCap":{"origin":"recorded","recorded":400},"filterBatchPosts":{"origin":"recorded","recorded":20},"filterPostChars":{"origin":"recorded","recorded":900},"filterTemperature":{"origin":"recorded","recorded":0.1},"writerMaxInputChars":{"origin":"recorded","recorded":60000},"postOverheadChars":{"origin":"recorded","recorded":160},"mechanicalGistChars":{"origin":"recorded","recorded":160},"maxItemsForWriter":{"origin":"recorded","recorded":60},"writerPostChars":{"origin":"recorded","recorded":420},"writerMaxChannels":{"origin":"recorded","recorded":40},"writerMaxTokens":{"origin":"recorded","recorded":16000},"temperature":{"origin":"recorded","recorded":0.2},"sectionIds":{"origin":"recorded","recorded":["what_happened","signals","notable_posts"]}}}',NULL,NULL);
INSERT INTO analyses (rowid,id,selection_id,kind,status,created_at,snapshot,answer,made_from_id) VALUES (6,'ana_mxg0nx3kh7rre475','sel_mxel80w055xidg0t','digest','unfinished','2026-12-09T11:00:02.000Z','{"version":2,"projectName":{"origin":"recorded","recorded":"Rock pools"},"topicStatement":{"origin":"recorded","recorded":"Life in rock pools at low tide"},"coverage":{"origin":"recorded","recorded":["Tides","Shore animals"]},"filterRules":{"origin":"recorded","recorded":["Drop posts that sell something"]},"criteriaFromProject":{"origin":"recorded","recorded":[]},"sections":{"origin":"recorded","recorded":["What happened","Signals","Notable"]},"sourceNote":{"origin":"recorded","recorded":"Hobby observers."},"language":{"origin":"recorded","recorded":"en"},"reasoningEffort":{"origin":"recorded","recorded":"medium"},"window":{"sinceUnix":{"origin":"recorded","recorded":1795683600},"untilUnix":{"origin":"recorded","recorded":1796288415}},"models":{"writer":{"origin":"recorded","recorded":"invented/writer"},"filter":{"origin":"recorded","recorded":"invented/filter"},"proofread":{"origin":"recorded","recorded":"invented/filter"},"jev":{"origin":"recorded","recorded":"invented/jev"}},"proofreading":{"origin":"recorded","recorded":true},"wording":{"origin":"recorded","recorded":1},"limits":{"filterStage":{"origin":"recorded","recorded":"always"},"autoSkipFilterMaxChars":{"origin":"recorded","recorded":12000},"filterInputCap":{"origin":"recorded","recorded":400},"filterBatchPosts":{"origin":"recorded","recorded":20},"filterPostChars":{"origin":"recorded","recorded":900},"filterTemperature":{"origin":"recorded","recorded":0.1},"writerMaxInputChars":{"origin":"recorded","recorded":60000},"postOverheadChars":{"origin":"recorded","recorded":160},"mechanicalGistChars":{"origin":"recorded","recorded":160},"maxItemsForWriter":{"origin":"recorded","recorded":60},"writerPostChars":{"origin":"recorded","recorded":420},"writerMaxChannels":{"origin":"recorded","recorded":40},"writerMaxTokens":{"origin":"recorded","recorded":16000},"temperature":{"origin":"recorded","recorded":0.2},"sectionIds":{"origin":"recorded","recorded":["what_happened","signals","notable_posts"]}}}',NULL,NULL);
INSERT INTO analyses (rowid,id,selection_id,kind,status,created_at,snapshot,answer,made_from_id) VALUES (7,'ana_mxk8ubbkwxxlkz4b','sel_mxk6p400dpe53n2c','digest','unfinished','2026-12-12T10:00:02.000Z','{"version":2,"projectName":{"origin":"recorded","recorded":"Rock pools"},"topicStatement":{"origin":"recorded","recorded":"Life in rock pools at low tide"},"coverage":{"origin":"recorded","recorded":["Tides","Shore animals"]},"filterRules":{"origin":"recorded","recorded":["Drop posts that sell something"]},"criteriaFromProject":{"origin":"recorded","recorded":[]},"sections":{"origin":"recorded","recorded":["What happened","Signals","Notable"]},"sourceNote":{"origin":"recorded","recorded":"Hobby observers."},"language":{"origin":"recorded","recorded":"en"},"reasoningEffort":{"origin":"recorded","recorded":"medium"},"window":{"sinceUnix":{"origin":"recorded","recorded":1795770000},"untilUnix":{"origin":"recorded","recorded":1796374811}},"models":{"writer":{"origin":"recorded","recorded":"invented/writer"},"filter":{"origin":"recorded","recorded":"invented/filter"},"proofread":{"origin":"recorded","recorded":"invented/filter"},"jev":{"origin":"recorded","recorded":"invented/jev"}},"proofreading":{"origin":"recorded","recorded":true},"wording":{"origin":"recorded","recorded":1},"limits":{"filterStage":{"origin":"recorded","recorded":"always"},"autoSkipFilterMaxChars":{"origin":"recorded","recorded":12000},"filterInputCap":{"origin":"recorded","recorded":400},"filterBatchPosts":{"origin":"recorded","recorded":20},"filterPostChars":{"origin":"recorded","recorded":900},"filterTemperature":{"origin":"recorded","recorded":0.1},"writerMaxInputChars":{"origin":"recorded","recorded":60000},"postOverheadChars":{"origin":"recorded","recorded":160},"mechanicalGistChars":{"origin":"recorded","recorded":160},"maxItemsForWriter":{"origin":"recorded","recorded":60},"writerPostChars":{"origin":"recorded","recorded":420},"writerMaxChannels":{"origin":"recorded","recorded":40},"writerMaxTokens":{"origin":"recorded","recorded":16000},"temperature":{"origin":"recorded","recorded":0.2},"sectionIds":{"origin":"recorded","recorded":["what_happened","signals","notable_posts"]}}}',NULL,NULL);
INSERT INTO analyses (rowid,id,selection_id,kind,status,created_at,snapshot,answer,made_from_id) VALUES (8,'ana_mxlm575kbbos694t','sel_mxlm4yo0oj9mycqq','digest','done','2026-12-13T09:00:11.000Z','{"version":2,"projectName":{"origin":"recorded","recorded":"Rock pools"},"topicStatement":{"origin":"recorded","recorded":"Life in rock pools at low tide"},"coverage":{"origin":"recorded","recorded":["Tides","Shore animals"]},"filterRules":{"origin":"recorded","recorded":["Drop posts that sell something"]},"criteriaFromProject":{"origin":"recorded","recorded":[]},"sections":{"origin":"recorded","recorded":["What happened","Signals","Notable"]},"sourceNote":{"origin":"recorded","recorded":"Hobby observers."},"language":{"origin":"recorded","recorded":"en"},"reasoningEffort":{"origin":"recorded","recorded":"medium"},"window":{"sinceUnix":{"origin":"recorded","recorded":1796547600},"untilUnix":{"origin":"recorded","recorded":1797152407}},"models":{"writer":{"origin":"recorded","recorded":"invented/writer"},"filter":{"origin":"recorded","recorded":"invented/filter"},"proofread":{"origin":"recorded","recorded":"invented/filter"},"jev":{"origin":"recorded","recorded":null}},"proofreading":{"origin":"recorded","recorded":true},"wording":{"origin":"recorded","recorded":1},"limits":{"filterStage":{"origin":"recorded","recorded":"always"},"autoSkipFilterMaxChars":{"origin":"recorded","recorded":12000},"filterInputCap":{"origin":"recorded","recorded":400},"filterBatchPosts":{"origin":"recorded","recorded":20},"filterPostChars":{"origin":"recorded","recorded":900},"filterTemperature":{"origin":"recorded","recorded":0.1},"writerMaxInputChars":{"origin":"recorded","recorded":60000},"postOverheadChars":{"origin":"recorded","recorded":160},"mechanicalGistChars":{"origin":"recorded","recorded":160},"maxItemsForWriter":{"origin":"recorded","recorded":60},"writerPostChars":{"origin":"recorded","recorded":420},"writerMaxChannels":{"origin":"recorded","recorded":40},"writerMaxTokens":{"origin":"recorded","recorded":16000},"temperature":{"origin":"recorded","recorded":0.2},"sectionIds":{"origin":"recorded","recorded":["what_happened","signals","notable_posts"]}}}',NULL,NULL);
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mx7bqt48isxiap4r',1,'{"keep":true,"gist":"Invented gist 0: the tide was low.","topic":"shore life","importance":1}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mx7bqt48isxiap4r',2,'{"keep":true,"gist":"Invented gist 2: the tide was low.","topic":"shore life","importance":3}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mx7bqt48isxiap4r',3,'{"keep":true,"gist":"Invented gist 5: the tide was low.","topic":"shore life","importance":1}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mx7bqt48isxiap4r',4,'{"keep":true,"gist":"Invented gist 1: the tide was low.","topic":"shore life","importance":2}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mx7bqt48isxiap4r',5,'{"keep":true,"gist":"Invented gist 4: the tide was low.","topic":"shore life","importance":5}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mx7bqt48isxiap4r',14,'{"keep":true,"gist":"Invented gist 8: the tide was low.","topic":"shore life","importance":4}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mx7bqt48isxiap4r',15,'{"keep":false,"gist":"Invented gist 7: the tide was low.","topic":"shore life","importance":3}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mx7bqt48isxiap4r',16,'{"keep":true,"gist":"Invented gist 10: the tide was low.","topic":"shore life","importance":1}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mx7bqt48isxiap4r',17,'{"keep":false,"gist":"Invented gist 11: the tide was low.","topic":"shore life","importance":2}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mx7bqt48isxiap4r',18,'{"keep":false,"gist":"Invented gist 3: the tide was low.","topic":"shore life","importance":4}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mx7bqt48isxiap4r',19,'{"keep":true,"gist":"Invented gist 6: the tide was low.","topic":"shore life","importance":2}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mx7bqt48isxiap4r',20,'{"keep":true,"gist":"Invented gist 9: the tide was low.","topic":"shore life","importance":5}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mx7bqt48isxiap4r',24,'{"keep":true,"gist":"Invented gist 13: the tide was low.","topic":"shore life","importance":4}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mx7bqt48isxiap4r',30,'{"keep":true,"gist":"Invented gist 12: the tide was low.","topic":"shore life","importance":3}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mx7bqt48isxiap4r',31,'{"keep":true,"gist":"Invented gist 14: the tide was low.","topic":"shore life","importance":5}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mx8r6kp4wt0npy9r',38,'{"keep":true,"gist":"Invented gist 0: the tide was low.","topic":"shore life","importance":1}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mx8r6kp4wt0npy9r',39,'{"keep":true,"gist":"Invented gist 2: the tide was low.","topic":"shore life","importance":3}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mx8r6kp4wt0npy9r',40,'{"keep":true,"gist":"Invented gist 4: the tide was low.","topic":"shore life","importance":5}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mx8r6kp4wt0npy9r',41,'{"keep":true,"gist":"Invented gist 1: the tide was low.","topic":"shore life","importance":2}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mx8r6kp4wt0npy9r',42,'{"keep":false,"gist":"Invented gist 3: the tide was low.","topic":"shore life","importance":4}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mx8r6kp4wt0npy9r',61,'{"keep":true,"gist":"Invented gist 5: the tide was low.","topic":"shore life","importance":1}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxd1idygxo402m1y',80,'{"keep":true,"gist":"Invented gist 0: the tide was low.","topic":"shore life","importance":1}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxd1idygxo402m1y',81,'{"keep":true,"gist":"Invented gist 2: the tide was low.","topic":"shore life","importance":3}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxd1idygxo402m1y',82,'{"keep":true,"gist":"Invented gist 5: the tide was low.","topic":"shore life","importance":1}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxd1idygxo402m1y',83,'{"keep":true,"gist":"Invented gist 1: the tide was low.","topic":"shore life","importance":2}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxd1idygxo402m1y',84,'{"keep":true,"gist":"Invented gist 4: the tide was low.","topic":"shore life","importance":5}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxd1idygxo402m1y',93,'{"keep":true,"gist":"Invented gist 8: the tide was low.","topic":"shore life","importance":4}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxd1idygxo402m1y',94,'{"keep":false,"gist":"Invented gist 7: the tide was low.","topic":"shore life","importance":3}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxd1idygxo402m1y',95,'{"keep":true,"gist":"Invented gist 10: the tide was low.","topic":"shore life","importance":1}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxd1idygxo402m1y',96,'{"keep":false,"gist":"Invented gist 11: the tide was low.","topic":"shore life","importance":2}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxd1idygxo402m1y',97,'{"keep":false,"gist":"Invented gist 3: the tide was low.","topic":"shore life","importance":4}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxd1idygxo402m1y',98,'{"keep":true,"gist":"Invented gist 6: the tide was low.","topic":"shore life","importance":2}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxd1idygxo402m1y',99,'{"keep":true,"gist":"Invented gist 9: the tide was low.","topic":"shore life","importance":5}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxd1idygxo402m1y',103,'{"keep":true,"gist":"Invented gist 13: the tide was low.","topic":"shore life","importance":4}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxd1idygxo402m1y',109,'{"keep":true,"gist":"Invented gist 12: the tide was low.","topic":"shore life","importance":3}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxd1idygxo402m1y',110,'{"keep":true,"gist":"Invented gist 14: the tide was low.","topic":"shore life","importance":5}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxfwdljkm97a15b2',1,'{"keep":true,"gist":"Invented gist 0: the tide was low.","topic":"shore life","importance":1}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxfwdljkm97a15b2',2,'{"keep":true,"gist":"Invented gist 2: the tide was low.","topic":"shore life","importance":3}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxfwdljkm97a15b2',3,'{"keep":true,"gist":"Invented gist 5: the tide was low.","topic":"shore life","importance":1}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxfwdljkm97a15b2',4,'{"keep":true,"gist":"Invented gist 1: the tide was low.","topic":"shore life","importance":2}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxfwdljkm97a15b2',5,'{"keep":true,"gist":"Invented gist 4: the tide was low.","topic":"shore life","importance":5}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxfwdljkm97a15b2',12,'{"keep":true,"gist":"Invented gist 14: the tide was low.","topic":"shore life","importance":5}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxfwdljkm97a15b2',14,'{"keep":true,"gist":"Invented gist 8: the tide was low.","topic":"shore life","importance":4}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxfwdljkm97a15b2',15,'{"keep":false,"gist":"Invented gist 7: the tide was low.","topic":"shore life","importance":3}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxfwdljkm97a15b2',16,'{"keep":true,"gist":"Invented gist 10: the tide was low.","topic":"shore life","importance":1}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxfwdljkm97a15b2',17,'{"keep":false,"gist":"Invented gist 11: the tide was low.","topic":"shore life","importance":2}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxfwdljkm97a15b2',18,'{"keep":false,"gist":"Invented gist 3: the tide was low.","topic":"shore life","importance":4}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxfwdljkm97a15b2',19,'{"keep":true,"gist":"Invented gist 6: the tide was low.","topic":"shore life","importance":2}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxfwdljkm97a15b2',20,'{"keep":true,"gist":"Invented gist 9: the tide was low.","topic":"shore life","importance":5}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxfwdljkm97a15b2',24,'{"keep":true,"gist":"Invented gist 13: the tide was low.","topic":"shore life","importance":4}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxfwdljkm97a15b2',26,'{"keep":false,"gist":"Invented gist 19: the tide was low.","topic":"shore life","importance":5}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxfwdljkm97a15b2',30,'{"keep":true,"gist":"Invented gist 12: the tide was low.","topic":"shore life","importance":3}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxfwdljkm97a15b2',31,'{"keep":false,"gist":"Invented gist 15: the tide was low.","topic":"shore life","importance":1}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxfwdljkm97a15b2',32,'{"keep":true,"gist":"Invented gist 17: the tide was low.","topic":"shore life","importance":3}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxfwdljkm97a15b2',34,'{"keep":true,"gist":"Invented gist 18: the tide was low.","topic":"shore life","importance":4}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxfwdljkm97a15b2',35,'{"keep":true,"gist":"Invented gist 16: the tide was low.","topic":"shore life","importance":2}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxfyirbk8xy8z6vo',1,'{"keep":true,"gist":"Invented gist 0: the tide was low.","topic":"shore life","importance":1}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxfyirbk8xy8z6vo',2,'{"keep":true,"gist":"Invented gist 2: the tide was low.","topic":"shore life","importance":3}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxfyirbk8xy8z6vo',3,'{"keep":true,"gist":"Invented gist 5: the tide was low.","topic":"shore life","importance":1}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxfyirbk8xy8z6vo',4,'{"keep":true,"gist":"Invented gist 1: the tide was low.","topic":"shore life","importance":2}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxfyirbk8xy8z6vo',5,'{"keep":true,"gist":"Invented gist 4: the tide was low.","topic":"shore life","importance":5}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxfyirbk8xy8z6vo',12,'{"keep":true,"gist":"Invented gist 14: the tide was low.","topic":"shore life","importance":5}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxfyirbk8xy8z6vo',14,'{"keep":true,"gist":"Invented gist 8: the tide was low.","topic":"shore life","importance":4}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxfyirbk8xy8z6vo',15,'{"keep":false,"gist":"Invented gist 7: the tide was low.","topic":"shore life","importance":3}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxfyirbk8xy8z6vo',16,'{"keep":true,"gist":"Invented gist 10: the tide was low.","topic":"shore life","importance":1}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxfyirbk8xy8z6vo',17,'{"keep":false,"gist":"Invented gist 11: the tide was low.","topic":"shore life","importance":2}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxfyirbk8xy8z6vo',18,'{"keep":false,"gist":"Invented gist 3: the tide was low.","topic":"shore life","importance":4}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxfyirbk8xy8z6vo',19,'{"keep":true,"gist":"Invented gist 6: the tide was low.","topic":"shore life","importance":2}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxfyirbk8xy8z6vo',20,'{"keep":true,"gist":"Invented gist 9: the tide was low.","topic":"shore life","importance":5}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxfyirbk8xy8z6vo',24,'{"keep":true,"gist":"Invented gist 13: the tide was low.","topic":"shore life","importance":4}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxfyirbk8xy8z6vo',26,'{"keep":false,"gist":"Invented gist 19: the tide was low.","topic":"shore life","importance":5}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxfyirbk8xy8z6vo',30,'{"keep":true,"gist":"Invented gist 12: the tide was low.","topic":"shore life","importance":3}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxfyirbk8xy8z6vo',31,'{"keep":false,"gist":"Invented gist 15: the tide was low.","topic":"shore life","importance":1}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxfyirbk8xy8z6vo',32,'{"keep":true,"gist":"Invented gist 17: the tide was low.","topic":"shore life","importance":3}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxfyirbk8xy8z6vo',34,'{"keep":true,"gist":"Invented gist 18: the tide was low.","topic":"shore life","importance":4}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxfyirbk8xy8z6vo',35,'{"keep":true,"gist":"Invented gist 16: the tide was low.","topic":"shore life","importance":2}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxg0nx3kh7rre475',1,'{"keep":true,"gist":"Invented gist 0: the tide was low.","topic":"shore life","importance":1}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxg0nx3kh7rre475',2,'{"keep":true,"gist":"Invented gist 2: the tide was low.","topic":"shore life","importance":3}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxg0nx3kh7rre475',3,'{"keep":true,"gist":"Invented gist 4: the tide was low.","topic":"shore life","importance":5}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxg0nx3kh7rre475',4,'{"keep":true,"gist":"Invented gist 1: the tide was low.","topic":"shore life","importance":2}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxg0nx3kh7rre475',5,'{"keep":false,"gist":"Invented gist 3: the tide was low.","topic":"shore life","importance":4}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxg0nx3kh7rre475',14,'{"keep":false,"gist":"Invented gist 7: the tide was low.","topic":"shore life","importance":3}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxg0nx3kh7rre475',15,'{"keep":true,"gist":"Invented gist 6: the tide was low.","topic":"shore life","importance":2}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxg0nx3kh7rre475',16,'{"keep":true,"gist":"Invented gist 9: the tide was low.","topic":"shore life","importance":5}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxg0nx3kh7rre475',17,'{"keep":true,"gist":"Invented gist 10: the tide was low.","topic":"shore life","importance":1}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxg0nx3kh7rre475',19,'{"keep":true,"gist":"Invented gist 5: the tide was low.","topic":"shore life","importance":1}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxg0nx3kh7rre475',20,'{"keep":true,"gist":"Invented gist 8: the tide was low.","topic":"shore life","importance":4}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxg0nx3kh7rre475',30,'{"keep":false,"gist":"Invented gist 11: the tide was low.","topic":"shore life","importance":2}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxg0nx3kh7rre475',31,'{"keep":true,"gist":"Invented gist 12: the tide was low.","topic":"shore life","importance":3}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxk8ubbkwxxlkz4b',38,'{"keep":true,"gist":"Invented gist 0: the tide was low.","topic":"shore life","importance":1}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxk8ubbkwxxlkz4b',39,'{"keep":true,"gist":"Invented gist 2: the tide was low.","topic":"shore life","importance":3}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxk8ubbkwxxlkz4b',40,'{"keep":true,"gist":"Invented gist 5: the tide was low.","topic":"shore life","importance":1}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxk8ubbkwxxlkz4b',41,'{"keep":true,"gist":"Invented gist 1: the tide was low.","topic":"shore life","importance":2}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxk8ubbkwxxlkz4b',42,'{"keep":true,"gist":"Invented gist 4: the tide was low.","topic":"shore life","importance":5}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxk8ubbkwxxlkz4b',51,'{"keep":true,"gist":"Invented gist 8: the tide was low.","topic":"shore life","importance":4}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxk8ubbkwxxlkz4b',52,'{"keep":false,"gist":"Invented gist 7: the tide was low.","topic":"shore life","importance":3}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxk8ubbkwxxlkz4b',53,'{"keep":true,"gist":"Invented gist 10: the tide was low.","topic":"shore life","importance":1}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxk8ubbkwxxlkz4b',54,'{"keep":false,"gist":"Invented gist 11: the tide was low.","topic":"shore life","importance":2}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxk8ubbkwxxlkz4b',55,'{"keep":false,"gist":"Invented gist 3: the tide was low.","topic":"shore life","importance":4}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxk8ubbkwxxlkz4b',56,'{"keep":true,"gist":"Invented gist 6: the tide was low.","topic":"shore life","importance":2}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxk8ubbkwxxlkz4b',57,'{"keep":true,"gist":"Invented gist 9: the tide was low.","topic":"shore life","importance":5}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxk8ubbkwxxlkz4b',61,'{"keep":true,"gist":"Invented gist 12: the tide was low.","topic":"shore life","importance":3}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxlm575kbbos694t',117,'{"keep":true,"gist":"Invented gist 0: the tide was low.","topic":"shore life","importance":1}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxlm575kbbos694t',118,'{"keep":false,"gist":"Invented gist 3: the tide was low.","topic":"shore life","importance":4}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxlm575kbbos694t',119,'{"keep":true,"gist":"Invented gist 6: the tide was low.","topic":"shore life","importance":2}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxlm575kbbos694t',120,'{"keep":true,"gist":"Invented gist 10: the tide was low.","topic":"shore life","importance":1}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxlm575kbbos694t',121,'{"keep":true,"gist":"Invented gist 12: the tide was low.","topic":"shore life","importance":3}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxlm575kbbos694t',127,'{"keep":true,"gist":"Invented gist 0: the tide was low.","topic":"shore life","importance":1}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxlm575kbbos694t',128,'{"keep":true,"gist":"Invented gist 1: the tide was low.","topic":"shore life","importance":2}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxlm575kbbos694t',129,'{"keep":false,"gist":"Invented gist 3: the tide was low.","topic":"shore life","importance":4}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxlm575kbbos694t',130,'{"keep":true,"gist":"Invented gist 1: the tide was low.","topic":"shore life","importance":2}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxlm575kbbos694t',131,'{"keep":true,"gist":"Invented gist 4: the tide was low.","topic":"shore life","importance":5}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxlm575kbbos694t',132,'{"keep":false,"gist":"Invented gist 7: the tide was low.","topic":"shore life","importance":3}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxlm575kbbos694t',133,'{"keep":false,"gist":"Invented gist 11: the tide was low.","topic":"shore life","importance":2}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxlm575kbbos694t',134,'{"keep":true,"gist":"Invented gist 13: the tide was low.","topic":"shore life","importance":4}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxlm575kbbos694t',135,'{"keep":false,"gist":"Invented gist 15: the tide was low.","topic":"shore life","importance":1}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxlm575kbbos694t',136,'{"keep":true,"gist":"Invented gist 17: the tide was low.","topic":"shore life","importance":3}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxlm575kbbos694t',139,'{"keep":false,"gist":"Invented gist 19: the tide was low.","topic":"shore life","importance":5}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxlm575kbbos694t',140,'{"keep":true,"gist":"Invented gist 5: the tide was low.","topic":"shore life","importance":1}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxlm575kbbos694t',141,'{"keep":true,"gist":"Invented gist 2: the tide was low.","topic":"shore life","importance":3}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxlm575kbbos694t',142,'{"keep":true,"gist":"Invented gist 4: the tide was low.","topic":"shore life","importance":5}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxlm575kbbos694t',145,'{"keep":true,"gist":"Invented gist 8: the tide was low.","topic":"shore life","importance":4}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxlm575kbbos694t',146,'{"keep":true,"gist":"Invented gist 2: the tide was low.","topic":"shore life","importance":3}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxlm575kbbos694t',147,'{"keep":true,"gist":"Invented gist 5: the tide was low.","topic":"shore life","importance":1}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxlm575kbbos694t',148,'{"keep":true,"gist":"Invented gist 9: the tide was low.","topic":"shore life","importance":5}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxlm575kbbos694t',150,'{"keep":true,"gist":"Invented gist 14: the tide was low.","topic":"shore life","importance":5}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxlm575kbbos694t',151,'{"keep":true,"gist":"Invented gist 16: the tide was low.","topic":"shore life","importance":2}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxlm575kbbos694t',152,'{"keep":true,"gist":"Invented gist 18: the tide was low.","topic":"shore life","importance":4}');
INSERT INTO run_posts (rowid,run_id) VALUES (1,NULL);
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at,collection_id,selection_id,analysis_id,kind,from_selection_id,comment_set_id) VALUES (1,'run_mx7bqg00431bhe7k','prj_mx5u5fk011fm9ynu','done','done','{"funnel":{"channelsDiscovered":4,"channelsFetched":4,"channelsExpanded":2,"channelsGatedOut":1,"postsFetched":37,"postsAfterPrefilter":26,"postsAfterJev":15,"postsAfterLlm":12,"postsInDigest":12},"cost":{"jevCalls":4,"jevInputTokens":2800,"jevCostUsd":0.0008,"chatCalls":3,"chatInputTokens":2100,"chatOutputTokens":270,"chatCostUsd":0.0006000000000000001,"totalUsd":0.0014000000000000002},"depthReached":2,"startedAt":"2026-12-03T09:00:00.000Z","finishedAt":"2026-12-03T09:00:21.000Z","durationMs":21000,"llmFilterUsed":true,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"lookbackHours":168,"appVersion":"0.5.0"}',NULL,'dig_mx7bqw7c25wezjke','2026-12-03T09:00:00.000Z','2026-12-03T09:00:21.000Z','col_mx7bqg00jpk8mb3z','sel_mx7bqg00gd984309','ana_mx7bqt48isxiap4r','walk',NULL,NULL);
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at,collection_id,selection_id,analysis_id,kind,from_selection_id,comment_set_id) VALUES (2,'run_mx8r6ao0horunsfu','prj_mx5u5fk011fm9ynu','done','done','{"funnel":{"channelsDiscovered":3,"channelsFetched":3,"channelsExpanded":1,"channelsGatedOut":2,"postsFetched":29,"postsAfterPrefilter":20,"postsAfterJev":6,"postsAfterLlm":5,"postsInDigest":5},"cost":{"jevCalls":2,"jevInputTokens":1400,"jevCostUsd":0.0004,"chatCalls":3,"chatInputTokens":2100,"chatOutputTokens":270,"chatCostUsd":0.0006000000000000001,"totalUsd":0.001},"depthReached":1,"startedAt":"2026-12-04T09:00:00.000Z","finishedAt":"2026-12-04T09:00:17.000Z","durationMs":17000,"llmFilterUsed":true,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"lookbackHours":168,"appVersion":"0.5.0"}',NULL,'dig_mx8r6ns8dihglbc3','2026-12-04T09:00:00.000Z','2026-12-04T09:00:17.000Z','col_mx8r6ao0d18ejpp2','sel_mx8r6ao04vpxse09','ana_mx8r6kp4wt0npy9r','walk',NULL,NULL);
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at,collection_id,selection_id,analysis_id,kind,from_selection_id,comment_set_id) VALUES (3,'run_mxa6m5c0ouma4svy','prj_mx5walc09lmzpitg','cancelled','cancelled','{"funnel":{"channelsDiscovered":1,"channelsFetched":1,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":13,"postsAfterPrefilter":8,"postsAfterJev":5,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":1,"jevInputTokens":700,"jevCostUsd":0.0002,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0002},"depthReached":0,"startedAt":"2026-12-05T09:00:00.000Z","finishedAt":"2026-12-05T09:00:04.000Z","durationMs":4000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"lookbackHours":168,"appVersion":"0.5.0","walkTopic":{"selectionId":"sel_mxa6m5c06mgfc68j"}}',NULL,NULL,'2026-12-05T09:00:00.000Z','2026-12-05T09:00:04.000Z','col_mxa6m5c03qcrc293','sel_mxa6m5c06mgfc68j',NULL,'walk',NULL,NULL);
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at,collection_id,selection_id,analysis_id,kind,from_selection_id,comment_set_id) VALUES (4,'run_mxbm20002ljlvncn','prj_mxbjwu80kr24ozmk','failed','failed','{"funnel":{"channelsDiscovered":0,"channelsFetched":0,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":0,"jevInputTokens":0,"jevCostUsd":0,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0},"depthReached":0,"startedAt":"2026-12-06T09:00:00.000Z","finishedAt":"2026-12-06T09:00:01.000Z","durationMs":1000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"lookbackHours":168,"appVersion":"0.5.0"}','None of the seed channels could be resolved.',NULL,'2026-12-06T09:00:00.000Z','2026-12-06T09:00:01.000Z','col_mxbm20006e9sq7wb','sel_mxbm2000qzrhuibl',NULL,'walk',NULL,NULL);
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at,collection_id,selection_id,analysis_id,kind,from_selection_id,comment_set_id) VALUES (5,'run_mxd1huo0g8z6ym4v','prj_mx5walc09lmzpitg','done','done','{"funnel":{"channelsDiscovered":4,"channelsFetched":4,"channelsExpanded":2,"channelsGatedOut":1,"postsFetched":37,"postsAfterPrefilter":26,"postsAfterJev":15,"postsAfterLlm":12,"postsInDigest":12},"cost":{"jevCalls":8,"jevInputTokens":5600,"jevCostUsd":0.0016000000000000003,"chatCalls":3,"chatInputTokens":2100,"chatOutputTokens":270,"chatCostUsd":0.0006000000000000001,"totalUsd":0.0022000000000000006},"depthReached":2,"startedAt":"2026-12-07T09:00:00.000Z","finishedAt":"2026-12-07T09:00:29.000Z","durationMs":29000,"llmFilterUsed":true,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"lookbackHours":168,"appVersion":"0.5.0","walkTopic":{"selectionId":"sel_mxd1huo0xvndmo41","asked":{"kept":15,"jevCalls":4,"jevInputTokens":2800,"jevCostUsd":0.0008}},"estimate":{"posts":26,"requests":4,"reused":0,"costUsd":0.00034318}}',NULL,'dig_mxd1ih1kgq4burkp','2026-12-07T09:00:00.000Z','2026-12-07T09:00:29.000Z','col_mxd1huo05peypcoa','sel_mxd1i68o8gfkho0d','ana_mxd1idygxo402m1y','walk','sel_mxd1huo0xvndmo41',NULL);
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at,collection_id,selection_id,analysis_id,kind,from_selection_id,comment_set_id) VALUES (6,'run_mxegxpc0nmywctmm','prj_mx5u5fk011fm9ynu','done','done','{"funnel":{"channelsDiscovered":0,"channelsFetched":0,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":37,"postsAfterPrefilter":26,"postsAfterJev":20,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":0,"jevInputTokens":0,"jevCostUsd":0,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0},"depthReached":0,"startedAt":"2026-12-08T09:00:00.000Z","finishedAt":"2026-12-08T09:00:00.000Z","durationMs":0,"llmFilterUsed":false,"models":{"planner":"","filter":"","writer":"","jev":"invented/jev"},"appVersion":"0.5.0"}',NULL,NULL,'2026-12-08T09:00:00.000Z','2026-12-08T09:00:00.000Z','col_mx7bqg00jpk8mb3z','sel_mxegxpc0bseh3rjm',NULL,'selection','sel_mx7bqg00gd984309',NULL);
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at,collection_id,selection_id,analysis_id,kind,from_selection_id,comment_set_id) VALUES (7,'run_mxej2v40c94j5vyh','prj_mx5u5fk011fm9ynu','done','done','{"funnel":{"channelsDiscovered":0,"channelsFetched":0,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":37,"postsAfterPrefilter":26,"postsAfterJev":20,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":4,"jevInputTokens":2800,"jevCostUsd":0.0008,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0008},"depthReached":0,"startedAt":"2026-12-08T10:00:00.000Z","finishedAt":"2026-12-08T10:00:08.000Z","durationMs":8000,"llmFilterUsed":false,"models":{"planner":"","filter":"","writer":"","jev":"invented/jev"},"appVersion":"0.5.0","estimate":{"posts":26,"requests":4,"reused":0,"costUsd":0.00034358333333333333}}',NULL,NULL,'2026-12-08T10:00:00.000Z','2026-12-08T10:00:08.000Z','col_mx7bqg00jpk8mb3z','sel_mxej2v408k7arim9',NULL,'selection','sel_mxegxpc0bseh3rjm',NULL);
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at,collection_id,selection_id,analysis_id,kind,from_selection_id,comment_set_id) VALUES (8,'run_mxel80w0d2y9qj2x','prj_mx5u5fk011fm9ynu','done','done','{"funnel":{"channelsDiscovered":0,"channelsFetched":0,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":37,"postsAfterPrefilter":22,"postsAfterJev":13,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":0,"jevInputTokens":0,"jevCostUsd":0,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0},"depthReached":0,"startedAt":"2026-12-08T11:00:00.000Z","finishedAt":"2026-12-08T11:00:00.000Z","durationMs":0,"llmFilterUsed":false,"models":{"planner":"","filter":"","writer":"","jev":"invented/jev"},"appVersion":"0.5.0"}',NULL,NULL,'2026-12-08T11:00:00.000Z','2026-12-08T11:00:00.000Z','col_mx7bqg00jpk8mb3z','sel_mxel80w055xidg0t',NULL,'selection','sel_mx7bqg00gd984309',NULL);
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at,collection_id,selection_id,analysis_id,kind,from_selection_id,comment_set_id) VALUES (9,'run_mxend6o07fr4ktmk','prj_mx5u5fk011fm9ynu','cancelled','cancelled','{"funnel":{"channelsDiscovered":0,"channelsFetched":0,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":4,"jevInputTokens":2800,"jevCostUsd":0.0008,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0008},"depthReached":0,"startedAt":"2026-12-08T12:00:00.000Z","finishedAt":"2026-12-08T12:00:08.000Z","durationMs":8000,"llmFilterUsed":false,"models":{"planner":"","filter":"","writer":"","jev":"invented/jev"},"appVersion":"0.5.0","estimate":{"posts":26,"requests":4,"reused":0,"costUsd":0.0003430333333333333}}',NULL,NULL,'2026-12-08T12:00:00.000Z','2026-12-08T12:00:08.000Z','col_mx7bqg00jpk8mb3z','sel_mxend6o0sarswcpo',NULL,'selection','sel_mx7bqg00gd984309',NULL);
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at,collection_id,selection_id,analysis_id,kind,from_selection_id,comment_set_id) VALUES (10,'run_mxfwdk00c5lbdxsh','prj_mx5u5fk011fm9ynu','done','done','{"funnel":{"channelsDiscovered":4,"channelsFetched":4,"channelsExpanded":2,"channelsGatedOut":1,"postsFetched":37,"postsAfterPrefilter":26,"postsAfterJev":20,"postsAfterLlm":15,"postsInDigest":15},"cost":{"jevCalls":0,"jevInputTokens":0,"jevCostUsd":0,"chatCalls":3,"chatInputTokens":2100,"chatOutputTokens":270,"chatCostUsd":0.0006000000000000001,"totalUsd":0.0006000000000000001},"depthReached":2,"startedAt":"2026-12-09T09:00:00.000Z","finishedAt":"2026-12-09T09:00:06.000Z","durationMs":6000,"llmFilterUsed":true,"models":{"planner":"","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.5.0"}',NULL,'dig_mxfwdomoounp7x0w','2026-12-09T09:00:00.000Z','2026-12-09T09:00:06.000Z','col_mx7bqg00jpk8mb3z','sel_mxegxpc0bseh3rjm','ana_mxfwdljkm97a15b2','digest',NULL,NULL);
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at,collection_id,selection_id,analysis_id,kind,from_selection_id,comment_set_id) VALUES (11,'run_mxfyips0kl4p0cvi','prj_mx5u5fk011fm9ynu','done','done','{"funnel":{"channelsDiscovered":4,"channelsFetched":4,"channelsExpanded":2,"channelsGatedOut":1,"postsFetched":37,"postsAfterPrefilter":26,"postsAfterJev":20,"postsAfterLlm":15,"postsInDigest":15},"cost":{"jevCalls":0,"jevInputTokens":0,"jevCostUsd":0,"chatCalls":3,"chatInputTokens":2100,"chatOutputTokens":270,"chatCostUsd":0.0006000000000000001,"totalUsd":0.0006000000000000001},"depthReached":2,"startedAt":"2026-12-09T10:00:00.000Z","finishedAt":"2026-12-09T10:00:06.000Z","durationMs":6000,"llmFilterUsed":true,"models":{"planner":"","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.5.0"}',NULL,'dig_mxfyiueog2nd08u6','2026-12-09T10:00:00.000Z','2026-12-09T10:00:06.000Z','col_mx7bqg00jpk8mb3z','sel_mxej2v408k7arim9','ana_mxfyirbk8xy8z6vo','digest',NULL,NULL);
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at,collection_id,selection_id,analysis_id,kind,from_selection_id,comment_set_id) VALUES (12,'run_mxg0nvk0fu8vbur7','prj_mx5u5fk011fm9ynu','failed','failed','{"funnel":{"channelsDiscovered":4,"channelsFetched":4,"channelsExpanded":2,"channelsGatedOut":1,"postsFetched":37,"postsAfterPrefilter":22,"postsAfterJev":13,"postsAfterLlm":10,"postsInDigest":0},"cost":{"jevCalls":0,"jevInputTokens":0,"jevCostUsd":0,"chatCalls":1,"chatInputTokens":700,"chatOutputTokens":90,"chatCostUsd":0.0002,"totalUsd":0.0002},"depthReached":2,"startedAt":"2026-12-09T11:00:00.000Z","finishedAt":"2026-12-09T11:00:04.000Z","durationMs":4000,"llmFilterUsed":true,"models":{"planner":"","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.5.0"}','The writer model is down.',NULL,'2026-12-09T11:00:00.000Z','2026-12-09T11:00:04.000Z','col_mx7bqg00jpk8mb3z','sel_mxel80w055xidg0t','ana_mxg0nx3kh7rre475','digest',NULL,NULL);
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at,collection_id,selection_id,analysis_id,kind,from_selection_id,comment_set_id) VALUES (13,'run_mxir99c030hjedcd','prj_mx5u5fk011fm9ynu','done','done','{"funnel":{"channelsDiscovered":4,"channelsFetched":4,"channelsExpanded":2,"channelsGatedOut":1,"postsFetched":37,"postsAfterPrefilter":26,"postsAfterJev":15,"postsAfterLlm":12,"postsInDigest":12},"cost":{"jevCalls":4,"jevInputTokens":2800,"jevCostUsd":0.0008,"chatCalls":3,"chatInputTokens":2100,"chatOutputTokens":270,"chatCostUsd":0.0006000000000000001,"totalUsd":0.0014000000000000002},"depthReached":2,"startedAt":"2026-12-11T09:00:00.000Z","finishedAt":"2026-12-11T09:00:21.000Z","durationMs":21000,"llmFilterUsed":true,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"lookbackHours":168,"appVersion":"0.5.0"}',NULL,'dig_mxir9pjc6ky4dvnw','2026-12-11T09:00:00.000Z','2026-12-11T09:00:21.000Z',NULL,NULL,NULL,'walk',NULL,NULL);
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at,collection_id,selection_id,analysis_id,kind,from_selection_id,comment_set_id) VALUES (14,'run_mxitef40e4m7n3ct','prj_mx5u5fk011fm9ynu','done','done','{"funnel":{"channelsDiscovered":0,"channelsFetched":0,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":37,"postsAfterPrefilter":26,"postsAfterJev":17,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":0,"jevInputTokens":0,"jevCostUsd":0,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0},"depthReached":0,"startedAt":"2026-12-11T10:00:00.000Z","finishedAt":"2026-12-11T10:00:00.000Z","durationMs":0,"llmFilterUsed":false,"models":{"planner":"","filter":"","writer":"","jev":"invented/jev"},"appVersion":"0.5.0"}',NULL,NULL,'2026-12-11T10:00:00.000Z','2026-12-11T10:00:00.000Z',NULL,NULL,NULL,'selection','sel_mxir99c0cs88wf2l',NULL);
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at,collection_id,selection_id,analysis_id,kind,from_selection_id,comment_set_id) VALUES (15,'run_mxivjkw02uj924ue','prj_mx5u5fk011fm9ynu','done','done','{"funnel":{"channelsDiscovered":0,"channelsFetched":0,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":37,"postsAfterPrefilter":26,"postsAfterJev":16,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":0,"jevInputTokens":0,"jevCostUsd":0,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0},"depthReached":0,"startedAt":"2026-12-11T11:00:00.000Z","finishedAt":"2026-12-11T11:00:00.000Z","durationMs":0,"llmFilterUsed":false,"models":{"planner":"","filter":"","writer":"","jev":"invented/jev"},"appVersion":"0.5.0"}',NULL,NULL,'2026-12-11T11:00:00.000Z','2026-12-11T11:00:00.000Z','col_mx7bqg00jpk8mb3z',NULL,NULL,'selection','sel_mx7bqg00gd984309',NULL);
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at,collection_id,selection_id,analysis_id,kind,from_selection_id,comment_set_id) VALUES (16,'run_mxixoqo0rz6gx15d','prj_mx5u5fk011fm9ynu','done','done','{"funnel":{"channelsDiscovered":0,"channelsFetched":0,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":37,"postsAfterPrefilter":26,"postsAfterJev":14,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":0,"jevInputTokens":0,"jevCostUsd":0,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0},"depthReached":0,"startedAt":"2026-12-11T12:00:00.000Z","finishedAt":"2026-12-11T12:00:00.000Z","durationMs":0,"llmFilterUsed":false,"models":{"planner":"","filter":"","writer":"","jev":"invented/jev"},"appVersion":"0.5.0"}',NULL,NULL,'2026-12-11T12:00:00.000Z','2026-12-11T12:00:00.000Z','col_mx7bqg00jpk8mb3z','sel_mxixoqo0k499viih',NULL,'selection','sel_mxivjkw00vs66ddz',NULL);
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at,collection_id,selection_id,analysis_id,kind,from_selection_id,comment_set_id) VALUES (17,'run_mxk6p400svjy5hut','prj_mx5u5fk011fm9ynu','done','done','{"funnel":{"channelsDiscovered":0,"channelsFetched":0,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":29,"postsAfterPrefilter":20,"postsAfterJev":13,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":2,"jevInputTokens":1400,"jevCostUsd":0.0004,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0004},"depthReached":0,"startedAt":"2026-12-12T09:00:00.000Z","finishedAt":"2026-12-12T09:00:04.000Z","durationMs":4000,"llmFilterUsed":false,"models":{"planner":"","filter":"","writer":"","jev":"invented/jev"},"appVersion":"0.5.0","estimate":{"posts":10,"requests":2,"reused":10,"costUsd":0.00013322083333333333}}',NULL,NULL,'2026-12-12T09:00:00.000Z','2026-12-12T09:00:04.000Z','col_mx8r6ao0d18ejpp2','sel_mxk6p400dpe53n2c',NULL,'selection','sel_mx8r6ao04vpxse09',NULL);
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at,collection_id,selection_id,analysis_id,kind,from_selection_id,comment_set_id) VALUES (18,'run_mxk8u9s0z91iba2j','prj_mx5u5fk011fm9ynu','cancelled','cancelled','{"funnel":{"channelsDiscovered":3,"channelsFetched":3,"channelsExpanded":1,"channelsGatedOut":2,"postsFetched":29,"postsAfterPrefilter":20,"postsAfterJev":13,"postsAfterLlm":10,"postsInDigest":0},"cost":{"jevCalls":0,"jevInputTokens":0,"jevCostUsd":0,"chatCalls":1,"chatInputTokens":700,"chatOutputTokens":90,"chatCostUsd":0.0002,"totalUsd":0.0002},"depthReached":1,"startedAt":"2026-12-12T10:00:00.000Z","finishedAt":"2026-12-12T10:00:02.000Z","durationMs":2000,"llmFilterUsed":true,"models":{"planner":"","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.5.0"}',NULL,NULL,'2026-12-12T10:00:00.000Z','2026-12-12T10:00:02.000Z','col_mx8r6ao0d18ejpp2','sel_mxk6p400dpe53n2c','ana_mxk8ubbkwxxlkz4b','digest',NULL,NULL);
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at,collection_id,selection_id,analysis_id,kind,from_selection_id,comment_set_id) VALUES (19,'run_mxlm4yo0fv9drsh6','prj_mx5u5fk011fm9ynu','done','done','{"funnel":{"channelsDiscovered":4,"channelsFetched":4,"channelsExpanded":2,"channelsGatedOut":1,"postsFetched":37,"postsAfterPrefilter":26,"postsAfterJev":26,"postsAfterLlm":20,"postsInDigest":20},"cost":{"jevCalls":0,"jevInputTokens":0,"jevCostUsd":0,"chatCalls":4,"chatInputTokens":2800,"chatOutputTokens":360,"chatCostUsd":0.0008,"totalUsd":0.0008},"depthReached":2,"startedAt":"2026-12-13T09:00:00.000Z","finishedAt":"2026-12-13T09:00:15.000Z","durationMs":15000,"llmFilterUsed":true,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"lookbackHours":168,"appVersion":"0.5.0"}',NULL,'dig_mxlm5a8otj0pi3t4','2026-12-13T09:00:00.000Z','2026-12-13T09:00:15.000Z','col_mxlm4yo095ou9vr8','sel_mxlm4yo0oj9mycqq','ana_mxlm575kbbos694t','walk',NULL,NULL);
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at,collection_id,selection_id,analysis_id,kind,from_selection_id,comment_set_id) VALUES (20,'run_mxn1ktc0u7yu8twz','prj_mxmzfnk0pgse2clj','running','crawl','{"funnel":{"channelsDiscovered":3,"channelsFetched":1,"channelsExpanded":1,"channelsGatedOut":0,"postsFetched":13,"postsAfterPrefilter":8,"postsAfterJev":5,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":1,"jevInputTokens":700,"jevCostUsd":0.0002,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0002},"depthReached":0,"startedAt":"2026-12-14T09:00:00.000Z","finishedAt":null,"durationMs":null,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"lookbackHours":168,"appVersion":"0.5.0"}',NULL,NULL,'2026-12-14T09:00:00.000Z','2026-12-14T09:00:05.000Z','col_mxn1ktc0lorvg62v','sel_mxn1ktc0tulahqjk',NULL,'walk',NULL,NULL);
ALTER TABLE run_posts ADD COLUMN prefilter GENERATED ALWAYS AS (json_extract('{}', 'This database was made or converted by Digestgram 0.4.0 or newer. Start that version. To go back after a conversion, move this database into another folder, together with its -wal and -shm files, and copy the *.backup.sqlite file to where the database was.')) VIRTUAL;
DELETE FROM sqlite_sequence;
INSERT INTO sqlite_sequence (name,seq) VALUES ('run_events',308);
COMMIT;
PRAGMA user_version = 6;
