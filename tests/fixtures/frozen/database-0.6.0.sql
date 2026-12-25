-- Made by scripts/make-frozen-db-0.6.0.ts with the code of v0.6.0. Invented data only. Frozen.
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
    , walk_topic_json TEXT);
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
    , collection_id TEXT REFERENCES collections(id), selection_id TEXT REFERENCES selections(id), analysis_id TEXT REFERENCES analyses(id), kind TEXT NOT NULL DEFAULT 'walk' CHECK (kind IN ('walk', 'selection', 'digest', 'question', 'trial')), from_selection_id TEXT);
CREATE INDEX runs_project_idx ON runs(project_id, created_at DESC);
CREATE INDEX runs_collection_idx ON runs(collection_id);
CREATE INDEX runs_selection_idx ON runs(selection_id);
CREATE INDEX runs_analysis_idx ON runs(analysis_id);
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
    excluded_reason TEXT,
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
INSERT INTO projects (rowid,id,name,brief_json,seeds_json,settings_json,created_at,updated_at,walk_topic_json) VALUES (1,'prj_mx5u5fk011fm9ynu','Rock pools','{"description":"Rock pools: invented","answers":[],"keywords":["tide"],"topicStatement":"Life in rock pools at low tide","coverage":["Tides","Shore animals"],"sections":["What happened","Signals","Notable"],"filterRules":["Drop posts that sell something"],"sourceNote":"Hobby observers."}','[{"tgId":"-1008000001","username":"pool_watch","title":"pool watch","participants":411}]','{"depth":2,"lookbackHours":168,"postsPerChannel":100,"maxChannelsTotal":40,"maxSimilarPerChannel":10,"language":"en"}','2026-12-02T08:00:00.000Z','2026-12-02T08:00:00.000Z',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1,1,'run_mx7bqg002uj924ue',1796288400000,'phase','info','Resolving seed channels','{"phase":"resolve_seeds"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2,2,'run_mx7bqg002uj924ue',1796288401000,'channel','info','pool watch — queued','{"tgId":"-1008000001","title":"pool watch","username":"pool_watch","depth":0,"status":"queued","score":null,"reason":null,"stats":{"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (3,3,'run_mx7bqg002uj924ue',1796288401000,'phase','info','Walking the bubble','{"phase":"crawl"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (4,4,'run_mx7bqg002uj924ue',1796288401000,'log','info','Depth 0: 1 channel(s) to read.',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (5,5,'run_mx7bqg002uj924ue',1796288402000,'channel','info','pool watch — fetched','{"tgId":"-1008000001","title":"pool watch","username":"pool_watch","depth":0,"status":"fetched","score":null,"reason":null,"stats":{"postsFetched":13,"postsAfterPrefilter":8,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (6,6,'run_mx7bqg002uj924ue',1796288402000,'posts','info','pool watch: 13 posts, 8 after prefilter','{"tgId":"-1008000001","title":"pool watch","fetched":13,"kept":8}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (7,7,'run_mx7bqg002uj924ue',1796288402000,'phase','info','Classifying posts with Jev','{"phase":"jev"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (8,8,'run_mx7bqg002uj924ue',1796288404000,'jev','info','Jev batch 1/1: 8 posts classified','{"batch":1,"total":1,"posts":8}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (9,9,'run_mx7bqg002uj924ue',1796288404000,'jev','success','Jev kept 5 of 8 posts so far, 1 without an answer','{"kept":5,"considered":8,"costUsd":0.0002,"withoutAnswer":1}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (10,10,'run_mx7bqg002uj924ue',1796288405000,'channel','info','tide notes — queued','{"tgId":"-1008000002","title":"tide notes","username":"tide_notes","depth":1,"status":"queued","score":null,"reason":null,"stats":{"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":522}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (11,11,'run_mx7bqg002uj924ue',1796288405000,'channel','info','quiet cove — queued','{"tgId":"-1008000004","title":"quiet cove","username":"quiet_cove","depth":1,"status":"queued","score":null,"reason":null,"stats":{"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":744}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (12,12,'run_mx7bqg002uj924ue',1796288405000,'channel','info','pool watch — expanded','{"tgId":"-1008000001","title":"pool watch","username":"pool_watch","depth":0,"status":"expanded","score":0.728,"reason":null,"stats":{"postsFetched":13,"postsAfterPrefilter":8,"postsAfterJev":5,"meanRelevance":0.6625,"meanSignal":0.6541666666666667,"keptRatio":0.38461538461538464},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (13,13,'run_mx7bqg002uj924ue',1796288405000,'expand','info','pool watch → 2 new similar channel(s)','{"tgId":"-1008000001","title":"pool watch","added":2,"suggested":2,"score":0.728}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (14,14,'run_mx7bqg002uj924ue',1796288405000,'phase','info','Walking the bubble','{"phase":"crawl"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (15,15,'run_mx7bqg002uj924ue',1796288405000,'log','info','Depth 1: 2 channel(s) to read.',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (16,16,'run_mx7bqg002uj924ue',1796288406000,'channel','info','tide notes — fetched','{"tgId":"-1008000002","title":"tide notes","username":"tide_notes","depth":1,"status":"fetched","score":null,"reason":null,"stats":{"postsFetched":13,"postsAfterPrefilter":11,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":522}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (17,17,'run_mx7bqg002uj924ue',1796288406000,'posts','info','tide notes: 13 posts, 11 after prefilter','{"tgId":"-1008000002","title":"tide notes","fetched":13,"kept":11}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (18,18,'run_mx7bqg002uj924ue',1796288407000,'channel','info','quiet cove — fetched','{"tgId":"-1008000004","title":"quiet cove","username":"quiet_cove","depth":1,"status":"fetched","score":null,"reason":null,"stats":{"postsFetched":3,"postsAfterPrefilter":1,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":744}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (19,19,'run_mx7bqg002uj924ue',1796288407000,'posts','info','quiet cove: 3 posts, 1 after prefilter','{"tgId":"-1008000004","title":"quiet cove","fetched":3,"kept":1}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (20,20,'run_mx7bqg002uj924ue',1796288407000,'phase','info','Classifying posts with Jev','{"phase":"jev"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (21,21,'run_mx7bqg002uj924ue',1796288411000,'jev','info','Jev batch 1/2: 8 posts classified','{"batch":1,"total":2,"posts":8}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (22,22,'run_mx7bqg002uj924ue',1796288411000,'jev','info','Jev batch 2/2: 4 posts classified','{"batch":2,"total":2,"posts":4}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (23,23,'run_mx7bqg002uj924ue',1796288411000,'jev','success','Jev kept 13 of 12 posts so far, 2 without an answer','{"kept":13,"considered":12,"costUsd":0.0006000000000000001,"withoutAnswer":2}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (24,24,'run_mx7bqg002uj924ue',1796288412000,'channel','info','shore diary — queued','{"tgId":"7301","title":"shore diary","username":"shore_diary","depth":2,"status":"queued","score":null,"reason":null,"stats":{"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (25,25,'run_mx7bqg002uj924ue',1796288412000,'channel','info','tide notes — expanded','{"tgId":"-1008000002","title":"tide notes","username":"tide_notes","depth":1,"status":"expanded","score":0.705,"reason":null,"stats":{"postsFetched":13,"postsAfterPrefilter":11,"postsAfterJev":8,"meanRelevance":0.6727272727272727,"meanSignal":0.5636363636363637,"keptRatio":0.6153846153846154},"participants":522}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (26,26,'run_mx7bqg002uj924ue',1796288412000,'expand','info','tide notes → 1 new similar channel(s)','{"tgId":"-1008000002","title":"tide notes","added":1,"suggested":1,"score":0.705}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (27,27,'run_mx7bqg002uj924ue',1796288412000,'channel','info','quiet cove — gated_out','{"tgId":"-1008000004","title":"quiet cove","username":"quiet_cove","depth":1,"status":"gated_out","score":0.19,"reason":"only 0 surviving post(s), needs 2","stats":{"postsFetched":3,"postsAfterPrefilter":1,"postsAfterJev":0,"meanRelevance":0.22,"meanSignal":0.26666666666666666,"keptRatio":0},"participants":744}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (28,28,'run_mx7bqg002uj924ue',1796288412000,'phase','info','Walking the bubble','{"phase":"crawl"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (29,29,'run_mx7bqg002uj924ue',1796288412000,'log','info','Depth 2: 1 channel(s) to read.',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (30,30,'run_mx7bqg002uj924ue',1796288413000,'channel','info','shore diary — fetched','{"tgId":"7301","title":"shore diary","username":"shore_diary","depth":2,"status":"fetched","score":null,"reason":null,"stats":{"postsFetched":8,"postsAfterPrefilter":6,"postsAfterJev":0,"meanRelevance":0,"meanSignal":0,"keptRatio":0},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (31,31,'run_mx7bqg002uj924ue',1796288413000,'posts','info','shore diary: 8 posts, 6 after prefilter','{"tgId":"7301","title":"shore diary","fetched":8,"kept":6}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (32,32,'run_mx7bqg002uj924ue',1796288413000,'phase','info','Classifying posts with Jev','{"phase":"jev"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (33,33,'run_mx7bqg002uj924ue',1796288415000,'jev','info','Jev batch 1/1: 6 posts classified','{"batch":1,"total":1,"posts":6}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (34,34,'run_mx7bqg002uj924ue',1796288415000,'jev','success','Jev kept 15 of 6 posts so far, 2 without an answer','{"kept":15,"considered":6,"costUsd":0.0008,"withoutAnswer":2}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (35,35,'run_mx7bqg002uj924ue',1796288415000,'channel','info','shore diary — fetched','{"tgId":"7301","title":"shore diary","username":"shore_diary","depth":2,"status":"fetched","score":0.481,"reason":null,"stats":{"postsFetched":8,"postsAfterPrefilter":6,"postsAfterJev":2,"meanRelevance":0.56,"meanSignal":0.3361111111111111,"keptRatio":0.25},"participants":411}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (36,36,'run_mx7bqg002uj924ue',1796288415000,'phase','info','Reading the posts','{"phase":"read"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (37,37,'run_mx7bqg002uj924ue',1796288415000,'llm','info','Reading 15 posts in 1 part with invented/reader',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (38,38,'run_mx7bqg002uj924ue',1796288417000,'llm','info','Part 1 of 1: 15 posts read',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (39,39,'run_mx7bqg002uj924ue',1796288417000,'phase','info','Writing the digest','{"phase":"write"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (40,40,'run_mx7bqg002uj924ue',1796288419000,'llm','success','Digest written by invented/writer','{"model":"invented/writer","posts":15,"gists":0,"costUsd":0.0002}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (41,41,'run_mx7bqg002uj924ue',1796288419000,'phase','info','Proofreading the digest','{"phase":"proofread"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (42,42,'run_mx7bqg002uj924ue',1796288421000,'llm','success','Digest proofread by invented/filter','{"model":"invented/filter","costUsd":0.0002}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (43,43,'run_mx7bqg002uj924ue',1796288421000,'phase','info','Rendering the document','{"phase":"render"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (44,44,'run_mx7bqg002uj924ue',1796288421000,'cost','info','Total cost $0.00140','{"cost":{"jevCalls":4,"jevInputTokens":2800,"jevCostUsd":0.0008,"chatCalls":3,"chatInputTokens":2100,"chatOutputTokens":270,"chatCostUsd":0.0006000000000000001,"totalUsd":0.0014000000000000002}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (45,45,'run_mx7bqg002uj924ue',1796288421000,'done','success','Digest ready (15 posts from 4 channels)','{"digestId":"dig_mx7bqw7csvjy5hut","stats":{"funnel":{"channelsDiscovered":4,"channelsFetched":4,"channelsExpanded":2,"channelsGatedOut":1,"postsFetched":37,"postsAfterPrefilter":26,"postsAfterJev":15,"postsAfterLlm":15,"postsInDigest":15,"postsInFull":15,"postsAsGist":0},"cost":{"jevCalls":4,"jevInputTokens":2800,"jevCostUsd":0.0008,"chatCalls":3,"chatInputTokens":2100,"chatOutputTokens":270,"chatCostUsd":0.0006000000000000001,"totalUsd":0.0014000000000000002},"depthReached":2,"startedAt":"2026-12-03T09:00:00.000Z","finishedAt":"2026-12-03T09:00:21.000Z","durationMs":21000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev","reader":"invented/reader"},"lookbackHours":168,"appVersion":"0.6.0","reading":{"posts":15,"postsRead":15,"parts":1,"partsFailed":0,"findings":0}}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (46,46,'run_mx8r6ao0dpe53n2c',1796374800000,'phase','info','Reading the posts','{"phase":"read"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (47,47,'run_mx8r6ao0dpe53n2c',1796374800000,'llm','info','Reading 15 posts in 1 request with invented/reader',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (48,48,'run_mx8r6ao0dpe53n2c',1796374802000,'llm','info','Part 1 of 1: 15 findings',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (49,49,'run_mx8r6ao0dpe53n2c',1796374802000,'phase','info','Writing the answer','{"phase":"reconcile"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (50,50,'run_mx8r6ao0dpe53n2c',1796374802000,'llm','info','Writing the answer from 3 findings with invented/reconciler',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (51,51,'run_mx8r6ao0dpe53n2c',1796374806000,'llm','warn','A request of the reconciler about groups got no usable answer, and what it was about goes on as it is: The reconciler’s answer couldn’t be read, also after asking again: groups: Invalid input: expected array, received undefined.',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (52,52,'run_mx8r6ao0dpe53n2c',1796374808000,'cost','info','Total cost $0.00080','{"cost":{"jevCalls":0,"jevInputTokens":0,"jevCostUsd":0,"chatCalls":3,"chatInputTokens":2800,"chatOutputTokens":360,"chatCostUsd":0.0008,"totalUsd":0.0008}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (53,53,'run_mx8r6ao0dpe53n2c',1796374808000,'done','success','15 of 15 posts read, 15 findings','{"digestId":null,"stats":{"funnel":{"channelsDiscovered":0,"channelsFetched":0,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":15,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":0,"jevInputTokens":0,"jevCostUsd":0,"chatCalls":3,"chatInputTokens":2800,"chatOutputTokens":360,"chatCostUsd":0.0008,"totalUsd":0.0008},"depthReached":0,"startedAt":"2026-12-04T09:00:00.000Z","finishedAt":"2026-12-04T09:00:08.000Z","durationMs":8000,"llmFilterUsed":false,"models":{"planner":"","filter":"","writer":"","jev":"","reader":"invented/reader","reconciler":"invented/reconciler"},"appVersion":"0.6.0","estimate":{"posts":15,"requests":1,"reused":0,"costUsd":0.0026227614,"costHighUsd":0.0104527},"reading":{"posts":15,"postsRead":15,"parts":1,"partsFailed":0,"findings":15}}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (54,54,'run_mx8tbgg0wxxlkz4b',1796378400000,'phase','info','Reading the posts','{"phase":"read"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (55,55,'run_mx8tbgg0wxxlkz4b',1796378400000,'llm','info','Reading 15 posts in 1 request with invented/reader',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (56,56,'run_mx8tbgg0wxxlkz4b',1796378402000,'llm','info','Part 1 of 1: 15 findings',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (57,57,'run_mx8tbgg0wxxlkz4b',1796378402000,'phase','info','Writing the answer','{"phase":"reconcile"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (58,58,'run_mx8tbgg0wxxlkz4b',1796378402000,'llm','info','Writing the answer from 3 findings with invented/reconciler',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (59,59,'run_mx8tbgg0wxxlkz4b',1796378406000,'llm','warn','A request of the reconciler about groups got no usable answer, and what it was about goes on as it is: The reconciler’s answer couldn’t be read, also after asking again: groups: Invalid input: expected array, received undefined.',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (60,60,'run_mx8tbgg0wxxlkz4b',1796378408000,'cost','info','Total cost $0.00080','{"cost":{"jevCalls":0,"jevInputTokens":0,"jevCostUsd":0,"chatCalls":3,"chatInputTokens":2800,"chatOutputTokens":360,"chatCostUsd":0.0008,"totalUsd":0.0008}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (61,61,'run_mx8tbgg0wxxlkz4b',1796378408000,'done','success','15 of 15 posts read, 15 findings','{"digestId":null,"stats":{"funnel":{"channelsDiscovered":0,"channelsFetched":0,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":15,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":0,"jevInputTokens":0,"jevCostUsd":0,"chatCalls":3,"chatInputTokens":2800,"chatOutputTokens":360,"chatCostUsd":0.0008,"totalUsd":0.0008},"depthReached":0,"startedAt":"2026-12-04T10:00:00.000Z","finishedAt":"2026-12-04T10:00:08.000Z","durationMs":8000,"llmFilterUsed":false,"models":{"planner":"","filter":"","writer":"","jev":"","reader":"invented/reader","reconciler":"invented/reconciler"},"appVersion":"0.6.0","estimate":{"posts":15,"requests":1,"reused":0,"costUsd":0.0022869194000000002,"costHighUsd":0.009165996000000001},"reading":{"posts":15,"postsRead":15,"parts":1,"partsFailed":0,"findings":15}}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (62,62,'run_mxa6m5c095ou9vr8',1796461200000,'phase','info','Reading the posts','{"phase":"read"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (63,63,'run_mxa6m5c095ou9vr8',1796461200000,'llm','info','Reading 15 posts in 1 request with invented/reader',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (64,64,'run_mxa6m5c095ou9vr8',1796461202000,'llm','info','Part 1 of 1: 15 findings',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (65,65,'run_mxa6m5c095ou9vr8',1796461202000,'cost','info','Total cost $0.00020','{"cost":{"jevCalls":0,"jevInputTokens":0,"jevCostUsd":0,"chatCalls":1,"chatInputTokens":700,"chatOutputTokens":90,"chatCostUsd":0.0002,"totalUsd":0.0002}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (66,66,'run_mxa6m5c095ou9vr8',1796461202000,'done','success','15 of 15 posts read, 15 findings','{"digestId":null,"stats":{"funnel":{"channelsDiscovered":0,"channelsFetched":0,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":15,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":0,"jevInputTokens":0,"jevCostUsd":0,"chatCalls":1,"chatInputTokens":700,"chatOutputTokens":90,"chatCostUsd":0.0002,"totalUsd":0.0002},"depthReached":0,"startedAt":"2026-12-05T09:00:00.000Z","finishedAt":"2026-12-05T09:00:02.000Z","durationMs":2000,"llmFilterUsed":false,"models":{"planner":"","filter":"","writer":"","jev":"","reader":"invented/reader"},"appVersion":"0.6.0","estimate":{"posts":15,"requests":1,"reused":0,"costUsd":0.0006012214000000001,"costHighUsd":0.00226574},"reading":{"posts":15,"postsRead":15,"parts":1,"partsFailed":0,"findings":15}}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (67,67,'run_mxbm2000bbos694t',1796547600000,'phase','info','Reading the posts','{"phase":"read"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (68,68,'run_mxbm2000bbos694t',1796547600000,'llm','info','Reading 15 posts in 1 part with invented/reader',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (69,69,'run_mxbm2000bbos694t',1796547602000,'llm','info','Part 1 of 1: 15 posts read',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (70,70,'run_mxbm2000bbos694t',1796547602000,'phase','info','Writing the digest','{"phase":"write"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (71,71,'run_mxbm2000bbos694t',1796547604000,'llm','success','Digest written by invented/writer','{"model":"invented/writer","posts":15,"gists":0,"costUsd":0.0002}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (72,72,'run_mxbm2000bbos694t',1796547604000,'phase','info','Proofreading the digest','{"phase":"proofread"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (73,73,'run_mxbm2000bbos694t',1796547606000,'llm','success','Digest proofread by invented/filter','{"model":"invented/filter","costUsd":0.0002}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (74,74,'run_mxbm2000bbos694t',1796547606000,'phase','info','Rendering the document','{"phase":"render"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (75,75,'run_mxbm2000bbos694t',1796547606000,'cost','info','Total cost $0.00060','{"cost":{"jevCalls":0,"jevInputTokens":0,"jevCostUsd":0,"chatCalls":3,"chatInputTokens":2100,"chatOutputTokens":270,"chatCostUsd":0.0006000000000000001,"totalUsd":0.0006000000000000001}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (76,76,'run_mxbm2000bbos694t',1796547606000,'done','success','Digest ready (15 posts from 4 channels)','{"digestId":"dig_mxbm24modqv1ed16","stats":{"funnel":{"channelsDiscovered":4,"channelsFetched":4,"channelsExpanded":2,"channelsGatedOut":1,"postsFetched":37,"postsAfterPrefilter":26,"postsAfterJev":15,"postsAfterLlm":15,"postsInDigest":15,"postsInFull":15,"postsAsGist":0},"cost":{"jevCalls":0,"jevInputTokens":0,"jevCostUsd":0,"chatCalls":3,"chatInputTokens":2100,"chatOutputTokens":270,"chatCostUsd":0.0006000000000000001,"totalUsd":0.0006000000000000001},"depthReached":2,"startedAt":"2026-12-06T09:00:00.000Z","finishedAt":"2026-12-06T09:00:06.000Z","durationMs":6000,"llmFilterUsed":false,"models":{"planner":"","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev","reader":"invented/reader"},"appVersion":"0.6.0","reading":{"posts":15,"postsRead":15,"parts":1,"partsFailed":0,"findings":0}}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (77,77,'run_mxd5s680lorvg62v',1796641200000,'phase','info','Reading the posts','{"phase":"read"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (78,78,'run_mxd5s680lorvg62v',1796641200000,'llm','info','Reading 1 post in 1 request with invented/reader',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (79,79,'run_mxd5s680lorvg62v',1796641202000,'llm','info','Part 1 of 1: 1 finding',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (80,80,'run_mxd5s680lorvg62v',1796641202000,'phase','info','Writing the answer','{"phase":"reconcile"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (81,81,'run_mxd5s680lorvg62v',1796641202000,'llm','info','Writing the answer from 1 finding with invented/reconciler',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (82,82,'run_mxd5s680lorvg62v',1796641204000,'cost','info','Total cost $0.00040','{"cost":{"jevCalls":0,"jevInputTokens":0,"jevCostUsd":0,"chatCalls":2,"chatInputTokens":1400,"chatOutputTokens":180,"chatCostUsd":0.0004,"totalUsd":0.0004}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (83,83,'run_mxd5s680lorvg62v',1796641204000,'done','success','1 of 1 posts read, 1 findings','{"digestId":null,"stats":{"funnel":{"channelsDiscovered":0,"channelsFetched":0,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":1,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":0,"jevInputTokens":0,"jevCostUsd":0,"chatCalls":2,"chatInputTokens":1400,"chatOutputTokens":180,"chatCostUsd":0.0004,"totalUsd":0.0004},"depthReached":0,"startedAt":"2026-12-07T11:00:00.000Z","finishedAt":"2026-12-07T11:00:04.000Z","durationMs":4000,"llmFilterUsed":false,"models":{"planner":"","filter":"","writer":"","jev":"","reader":"invented/reader","reconciler":"invented/reconciler"},"appVersion":"0.6.0","estimate":{"posts":1,"requests":1,"reused":0,"costUsd":0.0012205016000000001,"costHighUsd":0.0050271152000000005},"reading":{"posts":1,"postsRead":1,"parts":1,"partsFailed":0,"findings":1}}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (84,84,'run_mxegxpc0duvdzfmb',1796720400000,'phase','info','Judging the stored posts','{"phase":"select"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (85,85,'run_mxegxpc0duvdzfmb',1796720400000,'phase','info','Classifying posts with Jev','{"phase":"jev"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (86,86,'run_mxegxpc0duvdzfmb',1796720400000,'log','info','Asking Jev about 26 posts; 0 stored answers are used again.',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (87,87,'run_mxegxpc0duvdzfmb',1796720408000,'jev','warn','Jev batch 1/4 failed: OpenRouter couldn’t be reached or took too long. Its posts are without an answer.','{"batch":1,"total":4}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (88,88,'run_mxegxpc0duvdzfmb',1796720408000,'jev','info','Jev batch 2/4: 8 posts classified','{"batch":2,"total":4,"posts":8}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (89,89,'run_mxegxpc0duvdzfmb',1796720408000,'jev','info','Jev batch 3/4: 8 posts classified','{"batch":3,"total":4,"posts":8}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (90,90,'run_mxegxpc0duvdzfmb',1796720408000,'jev','info','Jev batch 4/4: 2 posts classified','{"batch":4,"total":4,"posts":2}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (91,91,'run_mxegxpc0duvdzfmb',1796720408000,'cost','info','Total cost $0.00060','{"cost":{"jevCalls":3,"jevInputTokens":2100,"jevCostUsd":0.0006000000000000001,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0006000000000000001}}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (92,92,'run_mxegxpc0duvdzfmb',1796720408000,'done','success','Selection ready: 10 of 37 posts kept','{"digestId":null,"stats":{"funnel":{"channelsDiscovered":0,"channelsFetched":0,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":37,"postsAfterPrefilter":26,"postsAfterJev":10,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":2100,"jevCostUsd":0.0006000000000000001,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0006000000000000001},"depthReached":0,"startedAt":"2026-12-08T09:00:00.000Z","finishedAt":"2026-12-08T09:00:08.000Z","durationMs":8000,"llmFilterUsed":false,"models":{"planner":"","filter":"","writer":"","jev":"invented/jev"},"appVersion":"0.6.0","estimate":{"posts":26,"requests":4,"reused":0,"costUsd":0.00034263}}}');
INSERT INTO digests (rowid,id,project_id,run_id,title,subtitle,summary,html,doc_json,meta_json,created_at,analysis_id) VALUES (1,'dig_mx7bqw7csvjy5hut','prj_mx5u5fk011fm9ynu','run_mx7bqg002uj924ue','Low tide, full pools','What the invented channels saw','Anemones, limpets and a mussel colony showed up as the water drew back.','<!doctype html>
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
</section>
  
  

  <footer class="colophon">
    <dl>
      <dt>Topic</dt><dd>Life in rock pools at low tide</dd>
      <dt>Funnel</dt><dd>37 posts read → 15 in digest</dd>
      <dt>Models</dt><dd>invented/writer · invented/reader · invented/jev</dd>
      <dt>Cost</dt><dd>$0.00140</dd>
      <dt>Generated</dt><dd>2026-12-03 09:00 UTC</dd>
    </dl>
  </footer>
</article>
</body>
</html>','{"title":"Low tide, full pools","subtitle":"What the invented channels saw","summary":"Anemones, limpets and a mussel colony showed up as the water drew back.","themes":["tides","shore life"],"sections":[{"id":"what_happened","heading":"What happened","blocks":[{"type":"paragraph","text":"An anemone ledge was **uncovered**."}]}],"notable":[]}','{"projectName":"Rock pools","topicStatement":"Life in rock pools at low tide","windowFrom":"2026-11-26 09:00 UTC","windowTo":"2026-12-03 09:00 UTC","channelsCount":4,"postsConsidered":37,"postsInDigest":15,"models":{"writer":"invented/writer","filter":null,"reader":"invented/reader","jev":"invented/jev"},"costUsd":0.0014000000000000002,"generatedAt":"2026-12-03 09:00 UTC","depth":2,"appVersion":"0.6.0"}','2026-12-03T09:00:21.000Z','ana_mx7bqrkok499viih');
INSERT INTO digests (rowid,id,project_id,run_id,title,subtitle,summary,html,doc_json,meta_json,created_at,analysis_id) VALUES (2,'dig_mxbm24modqv1ed16','prj_mx5u5fk011fm9ynu','run_mxbm2000bbos694t','Low tide, full pools','What the invented channels saw','Anemones, limpets and a mussel colony showed up as the water drew back.','<!doctype html>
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
</section>
  
  

  <footer class="colophon">
    <dl>
      <dt>Topic</dt><dd>Life in rock pools at low tide</dd>
      <dt>Funnel</dt><dd>37 posts read → 15 in digest</dd>
      <dt>Models</dt><dd>invented/writer · invented/reader · invented/jev</dd>
      <dt>Cost</dt><dd>$0.00060</dd>
      <dt>Generated</dt><dd>2026-12-06 09:00 UTC</dd>
    </dl>
  </footer>
</article>
</body>
</html>','{"title":"Low tide, full pools","subtitle":"What the invented channels saw","summary":"Anemones, limpets and a mussel colony showed up as the water drew back.","themes":["tides","shore life"],"sections":[{"id":"what_happened","heading":"What happened","blocks":[{"type":"paragraph","text":"An anemone ledge was **uncovered**."}]}],"notable":[]}','{"projectName":"Rock pools","topicStatement":"Life in rock pools at low tide","windowFrom":"2026-11-26 09:00 UTC","windowTo":"2026-12-03 09:00 UTC","channelsCount":4,"postsConsidered":37,"postsInDigest":15,"models":{"writer":"invented/writer","filter":null,"reader":"invented/reader","jev":"invented/jev"},"costUsd":0.0006000000000000001,"generatedAt":"2026-12-06 09:00 UTC","depth":2,"appVersion":"0.6.0"}','2026-12-06T09:00:06.000Z','ana_mxbm2000tj0pi3t4');
INSERT INTO collections (rowid,id,project_id,status,snapshot,created_at,name,read_ended) VALUES (1,'col_mx7bqg000vs66ddz','prj_mx5u5fk011fm9ynu','finished','{"version":2,"walkThresholds":{"relevanceThreshold":{"origin":"recorded","recorded":0.55},"minSignal":{"origin":"recorded","recorded":0.35}},"walkTopic":{"topicStatement":{"origin":"recorded","recorded":"Life in rock pools at low tide"},"coverage":{"origin":"recorded","recorded":["Tides","Shore animals"]},"filterRules":{"origin":"recorded","recorded":["Drop posts that sell something"]}},"seeds":{"origin":"recorded","recorded":[{"tgId":"-1008000001","username":"pool_watch","title":"pool watch","participants":411}]},"window":{"hours":{"origin":"recorded","recorded":168},"sinceUnix":{"origin":"recorded","recorded":1795683600}},"walk":{"depth":{"origin":"recorded","recorded":2},"postsPerChannel":{"origin":"recorded","recorded":100},"maxSimilarPerChannel":{"origin":"recorded","recorded":10},"maxChannelsTotal":{"origin":"recorded","recorded":40}},"joinCap":{"origin":"recorded","recorded":40},"gate":{"expandMinKeptPosts":{"origin":"recorded","recorded":2},"expandMinChannelScore":{"origin":"recorded","recorded":0.35},"gateSamplePosts":{"origin":"recorded","recorded":30}}}','2026-12-03T09:00:00.000Z','The first walk','{"origin":"recorded","recorded":"2026-12-03T09:00:15.000Z"}');
INSERT INTO collection_channels (rowid,collection_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (1,'col_mx7bqg000vs66ddz','-1008000001','pool_watch','pool watch','Invented notes of pool watch.',411,0,NULL,'expanded',0.728,NULL,'{"postsFetched":13,"postsAfterPrefilter":8,"postsAfterJev":5,"meanRelevance":0.6625,"meanSignal":0.6541666666666667,"keptRatio":0.38461538461538464}');
INSERT INTO collection_channels (rowid,collection_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (2,'col_mx7bqg000vs66ddz','-1008000002','tide_notes','tide notes','Invented notes of tide notes.',522,1,'-1008000001','expanded',0.705,NULL,'{"postsFetched":13,"postsAfterPrefilter":11,"postsAfterJev":8,"meanRelevance":0.6727272727272727,"meanSignal":0.5636363636363637,"keptRatio":0.6153846153846154}');
INSERT INTO collection_channels (rowid,collection_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (3,'col_mx7bqg000vs66ddz','-1008000004','quiet_cove','quiet cove','Invented notes of quiet cove.',744,1,'-1008000001','gated_out',0.19,'only 0 surviving post(s), needs 2','{"postsFetched":3,"postsAfterPrefilter":1,"postsAfterJev":0,"meanRelevance":0.22,"meanSignal":0.26666666666666666,"keptRatio":0}');
INSERT INTO collection_channels (rowid,collection_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (4,'col_mx7bqg000vs66ddz','7301','shore_diary','shore diary','Invented notes of shore diary.',411,2,'-1008000002','fetched',0.481,NULL,'{"postsFetched":8,"postsAfterPrefilter":6,"postsAfterJev":2,"meanRelevance":0.56,"meanSignal":0.3361111111111111,"keptRatio":0.25}');
INSERT INTO collection_edges (rowid,collection_id,from_tg_id,to_tg_id) VALUES (1,'col_mx7bqg000vs66ddz','-1008000001','-1008000002');
INSERT INTO collection_edges (rowid,collection_id,from_tg_id,to_tg_id) VALUES (2,'col_mx7bqg000vs66ddz','-1008000001','-1008000004');
INSERT INTO collection_edges (rowid,collection_id,from_tg_id,to_tg_id) VALUES (3,'col_mx7bqg000vs66ddz','-1008000002','7301');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (1,1,'col_mx7bqg000vs66ddz','-1008000001',500,1796043600,'The lowest spring tide of the year uncovered a ledge of anemones below the harbour wall',400,0,0,1,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (2,2,'col_mx7bqg000vs66ddz','-1008000001',499,1796040000,'امروز آب دریا به پایین‌ترین اندازه رسید و حوضچه‌های سنگی کنار موج‌شکن پر از خرچنگ بود 🦀',393,1,0,0,'[]',0,'[]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (3,3,'col_mx7bqg000vs66ddz','-1008000001',498,1796036400,'Во время отлива на камнях у маяка нашли колонию мидий, которой ещё весной здесь не было',386,2,0,0,'[]','none','[{"kind":"custom","id":"77","count":1}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (4,4,'col_mx7bqg000vs66ddz','-1008000001',497,1796032800,'La marea bajó más de lo habitual y aparecieron pozas llenas de anémonas y cangrejos ermitaños',379,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (5,5,'col_mx7bqg000vs66ddz','-1008000001',496,1796029200,'سجل مقياس المد في الميناء انخفاضاً غير معتاد هذا الصباح وظهرت الصخور المغطاة بالمحار',372,1,0,0,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (6,6,'col_mx7bqg000vs66ddz','-1008000001',495,1796025600,'',365,2,0,1,'[]',0,'[]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (7,7,'col_mx7bqg000vs66ddz','-1008000001',494,1796022000,'Morning',358,0,0,0,'[]','none','[{"kind":"custom","id":"77","count":1}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (8,8,'col_mx7bqg000vs66ddz','-1008000001',493,1796018400,'🌊🦀🐚',351,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (9,9,'col_mx7bqg000vs66ddz','-1008000001',492,1796014800,'https://example.org/tides/monday',344,2,0,0,'["https://example.org/tides/monday"]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (10,10,'col_mx7bqg000vs66ddz','-1008000001',491,1796011200,'Giveaway! Subscribe to our channel and win a new pair of waterproof boots today',337,0,0,0,'[]',0,'[]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (11,11,'col_mx7bqg000vs66ddz','-1008000001',490,1796007600,'Somebody posted a very odd story about the pier that the model would rather not judge',330,1,0,1,'[]','none','[{"kind":"custom","id":"77","count":1}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (12,12,'col_mx7bqg000vs66ddz','-1008000001',489,1796004000,'I still think rock pools are the best thing about winter walks, whatever anybody says',323,2,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (13,13,'col_mx7bqg000vs66ddz','-1008000001',488,1796000400,'Completely unrelated: the football results of the village league from last Saturday',316,0,0,0,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (14,14,'col_mx7bqg000vs66ddz','-1008000002',500,1796043600,'Our count of limpets on the north ledge is up by a third since the spring survey 📈',400,0,0,1,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (15,15,'col_mx7bqg000vs66ddz','-1008000002',499,1796040000,'پژوهشگران می‌گویند شمار شقایق‌های دریایی در این ساحل نسبت به پارسال دو برابر شده است',393,1,0,0,'[]',0,'[]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (16,16,'col_mx7bqg000vs66ddz','-1008000002',498,1796036400,'Морской еж вернулся в бухту: за неделю насчитали сорок особей у старого причала',386,2,0,0,'[]','none','[{"kind":"custom","id":"77","count":1}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (17,17,'col_mx7bqg000vs66ddz','-1008000002',497,1796032800,'Un informe explica por qué las lapas crecen más despacio en la zona norte del puerto',379,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (18,18,'col_mx7bqg000vs66ddz','-1008000002',496,1796029200,'كشف الباحثون عن نوع من قنافذ البحر لم يسجل على هذا الساحل منذ سنوات 🌊',372,1,0,0,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (19,19,'col_mx7bqg000vs66ddz','-1008000002',495,1796025600,'Під час відпливу біля хвилеріза з’явилися заводі з крабами та морськими анемонами',365,2,0,1,'[]',0,'[]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (20,20,'col_mx7bqg000vs66ddz','-1008000002',494,1796022000,'Gelgit sırasında dalgakıran yanındaki kayalıklarda yeni bir midye kümesi görüldü',358,0,0,0,'[]','none','[{"kind":"custom","id":"77","count":1}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (21,21,'col_mx7bqg000vs66ddz','-1008000002',493,1796018400,'The lowest spring tide of the year uncovered a ledge of anemones below the old harbour wall',351,1,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (22,22,'col_mx7bqg000vs66ddz','-1008000002',492,1796014800,'Our count of limpets on the north ledge is up by a third since the spring survey 📈',344,2,0,0,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (23,23,'col_mx7bqg000vs66ddz','-1008000002',491,1796011200,'Buy our handmade tide tables, printed on heavy paper and shipped to your door this week',337,0,0,0,'[]',0,'[]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (24,24,'col_mx7bqg000vs66ddz','-1008000002',490,1796007600,'Forwarded from a neighbour: two seals rested on the rocks next to the lifeboat slip',90,1,1,1,'[]','none','[{"kind":"custom","id":"77","count":1}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (25,25,'col_mx7bqg000vs66ddz','-1008000002',489,1796004000,'Странная история о причале, о которой модель предпочитает ничего не говорить вообще',323,2,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (26,26,'col_mx7bqg000vs66ddz','-1008000002',488,1796000400,'Сегодня мы просто гуляли по берегу и смотрели на волны, ничего особенного не заметили',316,0,0,0,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (27,27,'col_mx7bqg000vs66ddz','-1008000004',500,1796043600,'Completely unrelated: the football results of the village league from last Saturday',400,0,0,1,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (28,28,'col_mx7bqg000vs66ddz','-1008000004',499,1796040000,'Сегодня мы просто гуляли по берегу и смотрели на волны, ничего особенного не заметили',393,1,0,0,'[]',0,'[]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (29,29,'col_mx7bqg000vs66ddz','-1008000004',498,1796036400,'صور جميلة من رحلة الأمس إلى الشاطئ مع الأصدقاء والعائلة والقهوة',386,2,0,0,'[]','none','[{"kind":"custom","id":"77","count":1}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (30,30,'col_mx7bqg000vs66ddz','7301',500,1796043600,'Волонтери рахують молюсків на камінні: цього місяця їх помітно побільшало 🐚',400,0,0,1,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (31,31,'col_mx7bqg000vs66ddz','7301',499,1796040000,'Bu yıl kıyıdaki deniz kestanelerinin sayısı geçen yıla göre oldukça azaldı 🐡',393,1,0,0,'[]',0,'[]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (32,32,'col_mx7bqg000vs66ddz','7301',498,1796036400,'El sábado habrá una caminata por la orilla, traed botas y muchas ganas de mirar piedras',386,2,0,0,'[]','none','[{"kind":"custom","id":"77","count":1}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (33,33,'col_mx7bqg000vs66ddz','7301',497,1796032800,'صور جميلة من رحلة الأمس إلى الشاطئ مع الأصدقاء والعائلة والقهوة',379,0,0,0,'[]',NULL,NULL);
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (34,34,'col_mx7bqg000vs66ddz','7301',496,1796029200,'به نظر من کناره‌های سنگی بندر در زمستان زیباتر است، هوا سرد ولی دلپذیر است',372,1,0,0,'[]',4,'[{"kind":"emoji","emoji":"🔥","count":12},{"kind":"paid","count":2}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (35,35,'col_mx7bqg000vs66ddz','7301',495,1796025600,'A long note on how shore crabs hide in the weed while the water drains from the pool',365,2,0,1,'[]',0,'[]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (36,36,'col_mx7bqg000vs66ddz','7301',494,1796022000,'The meeting room has changed for this month, please look at the door before going in',358,0,0,0,'[]','none','[{"kind":"custom","id":"77","count":1}]');
INSERT INTO collection_posts (rowid,id,collection_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,comments,reactions_json) VALUES (37,37,'col_mx7bqg000vs66ddz','7301',493,1796018400,'Скидка и промокод на резиновые сапоги только сегодня, не пропустите свой шанс',351,1,0,0,'[]',NULL,NULL);
INSERT INTO selections (rowid,id,collection_id,status,snapshot,created_at,name,made_name) VALUES (1,'sel_mx7bqg00rz6gx15d','col_mx7bqg000vs66ddz','finished','{"version":2,"wording":{"origin":"recorded","recorded":1},"dropKinds":{"origin":"recorded","recorded":["promotion","off_topic"]},"startedFrom":{"origin":"recorded","recorded":null},"criteria":{"topicStatement":{"origin":"recorded","recorded":"Life in rock pools at low tide"},"coverage":{"origin":"recorded","recorded":["Tides","Shore animals"]},"filterRules":{"origin":"recorded","recorded":["Drop posts that sell something"]}},"thresholds":{"relevanceThreshold":{"origin":"recorded","recorded":0.55},"minSignal":{"origin":"recorded","recorded":0.35}},"prefilter":{"minTextLength":{"origin":"recorded","recorded":40},"minViews":{"origin":"recorded","recorded":0},"dropForwards":{"origin":"recorded","recorded":false},"dropLinkOnly":{"origin":"recorded","recorded":true},"dropAdPatterns":{"origin":"recorded","recorded":true},"adPatterns":{"origin":"recorded","recorded":["(?i)\\b(розыгрыш|giveaway|конкурс|разыгрываем)\\b","(?i)\\b(скидка|промокод|promo ?code)\\b","(?i)\\b(подпишись|подпишитесь|subscribe)\\b.{0,40}\\b(канал|channel)\\b","(?i)\\b(реклама|advert|спонсор|sponsored)\\b","(?i)\\b(заработок|инвестиц|крипт|airdrop)\\b.{0,30}\\b(доход|прибыль|profit)\\b"]},"nearDuplicateThreshold":{"origin":"recorded","recorded":0.78},"languages":{"origin":"recorded","recorded":[]},"linkOnlyMinLetters":{"origin":"recorded","recorded":12},"scriptMinLetters":{"origin":"recorded","recorded":8},"scriptMinShare":{"origin":"recorded","recorded":0.6},"simhashBits":{"origin":"recorded","recorded":64},"shingles":{"origin":"recorded","recorded":[{"minWords":6,"size":3},{"minWords":3,"size":2}]},"languageScripts":{"origin":"recorded","recorded":{"ru":"cyrillic","uk":"cyrillic","be":"cyrillic","bg":"cyrillic","sr":"cyrillic","en":"latin","de":"latin","fr":"latin","es":"latin","it":"latin","pt":"latin","pl":"latin","nl":"latin","tr":"latin"}}},"jev":{"enabled":{"origin":"recorded","recorded":true},"model":{"origin":"recorded","recorded":"invented/jev"},"maxCharsPerPost":{"origin":"recorded","recorded":900},"maxPostsPerRequest":{"origin":"recorded","recorded":8},"maxCharsPerRequest":{"origin":"recorded","recorded":18000},"askKind":{"origin":"recorded","recorded":true}}}','2026-12-03T09:00:00.000Z','The shore in December',NULL);
INSERT INTO selections (rowid,id,collection_id,status,snapshot,created_at,name,made_name) VALUES (2,'sel_mxd3n0g0u7yu8twz','col_mx7bqg000vs66ddz','finished','{"version":3,"criteria":{"topicStatement":{"origin":"reconstructed","reconstructed":"Life in rock pools at low tide","from":"the selection the findings came from"},"coverage":{"origin":"reconstructed","reconstructed":["Tides","Shore animals"],"from":"the selection the findings came from"},"filterRules":{"origin":"reconstructed","reconstructed":["Drop posts that sell something"],"from":"the selection the findings came from"}},"thresholds":{"relevanceThreshold":{"origin":"unknown"},"minSignal":{"origin":"unknown"}},"dropKinds":{"origin":"unknown"},"wording":{"origin":"unknown"},"startedFrom":{"origin":"recorded","recorded":{"selectionId":"sel_mx7bqg00rz6gx15d","analysisId":"ana_mx8r6ao0z91iba2j","question":"What did the water uncover?","chosen":"marked","filter":"","filterWords":"","findings":2,"posts":2,"withoutPost":0,"excludedLeftOut":0}},"prefilter":{"minTextLength":{"origin":"unknown"},"minViews":{"origin":"unknown"},"dropForwards":{"origin":"unknown"},"dropLinkOnly":{"origin":"unknown"},"dropAdPatterns":{"origin":"unknown"},"adPatterns":{"origin":"unknown"},"nearDuplicateThreshold":{"origin":"unknown"},"languages":{"origin":"unknown"},"linkOnlyMinLetters":{"origin":"unknown"},"scriptMinLetters":{"origin":"unknown"},"scriptMinShare":{"origin":"unknown"},"simhashBits":{"origin":"unknown"},"shingles":{"origin":"unknown"},"languageScripts":{"origin":"unknown"}},"jev":{"enabled":{"origin":"unknown"},"model":{"origin":"unknown"},"maxCharsPerPost":{"origin":"unknown"},"maxPostsPerRequest":{"origin":"unknown"},"maxCharsPerRequest":{"origin":"unknown"},"askKind":{"origin":"unknown"}}}','2026-12-07T10:00:00.000Z','Two findings','Two findings');
INSERT INTO selections (rowid,id,collection_id,status,snapshot,created_at,name,made_name) VALUES (3,'sel_mxegxpc01xjkdvzj','col_mx7bqg000vs66ddz','incomplete','{"version":2,"criteria":{"topicStatement":{"origin":"recorded","recorded":"Life in rock pools at low tide"},"coverage":{"origin":"recorded","recorded":["Tides"]},"filterRules":{"origin":"recorded","recorded":[]}},"thresholds":{"relevanceThreshold":{"origin":"recorded","recorded":0.55},"minSignal":{"origin":"recorded","recorded":0.35}},"dropKinds":{"origin":"recorded","recorded":["promotion","off_topic"]},"wording":{"origin":"recorded","recorded":1},"startedFrom":{"origin":"recorded","recorded":"sel_mx7bqg00rz6gx15d"},"prefilter":{"minTextLength":{"origin":"recorded","recorded":40},"minViews":{"origin":"recorded","recorded":0},"dropForwards":{"origin":"recorded","recorded":false},"dropLinkOnly":{"origin":"recorded","recorded":true},"dropAdPatterns":{"origin":"recorded","recorded":true},"adPatterns":{"origin":"recorded","recorded":["(?i)\\b(розыгрыш|giveaway|конкурс|разыгрываем)\\b","(?i)\\b(скидка|промокод|promo ?code)\\b","(?i)\\b(подпишись|подпишитесь|subscribe)\\b.{0,40}\\b(канал|channel)\\b","(?i)\\b(реклама|advert|спонсор|sponsored)\\b","(?i)\\b(заработок|инвестиц|крипт|airdrop)\\b.{0,30}\\b(доход|прибыль|profit)\\b"]},"nearDuplicateThreshold":{"origin":"recorded","recorded":0.78},"languages":{"origin":"recorded","recorded":[]},"linkOnlyMinLetters":{"origin":"recorded","recorded":12},"scriptMinLetters":{"origin":"recorded","recorded":8},"scriptMinShare":{"origin":"recorded","recorded":0.6},"simhashBits":{"origin":"recorded","recorded":64},"shingles":{"origin":"recorded","recorded":[{"minWords":6,"size":3},{"minWords":3,"size":2}]},"languageScripts":{"origin":"recorded","recorded":{"ru":"cyrillic","uk":"cyrillic","be":"cyrillic","bg":"cyrillic","sr":"cyrillic","en":"latin","de":"latin","fr":"latin","es":"latin","it":"latin","pt":"latin","pl":"latin","nl":"latin","tr":"latin"}}},"jev":{"enabled":{"origin":"recorded","recorded":true},"model":{"origin":"recorded","recorded":"invented/jev"},"maxCharsPerPost":{"origin":"recorded","recorded":900},"maxPostsPerRequest":{"origin":"recorded","recorded":8},"maxCharsPerRequest":{"origin":"recorded","recorded":18000},"askKind":{"origin":"recorded","recorded":true}}}','2026-12-08T09:00:00.000Z','Other coverage, Other filter rules','Other coverage, Other filter rules');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00rz6gx15d',1,'keep',NULL,'{"relevance":0.96,"signal":0.9666666666666667,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00rz6gx15d',10,'drop','ad_pattern',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00rz6gx15d',11,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_refusal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00rz6gx15d',12,'keep',NULL,'{"relevance":0.54,"signal":0.43333333333333335,"kind":"opinion","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00rz6gx15d',13,'keep',NULL,'{"relevance":0.12,"signal":0.4666666666666666,"kind":"off_topic","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00rz6gx15d',14,'keep',NULL,'{"relevance":0.81,"signal":0.7333333333333334,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00rz6gx15d',15,'keep',NULL,'{"relevance":0.86,"signal":0.7000000000000001,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00rz6gx15d',16,'keep',NULL,'{"relevance":0.79,"signal":0.6333333333333333,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00rz6gx15d',17,'keep',NULL,'{"relevance":0.72,"signal":0.6,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00rz6gx15d',18,'keep',NULL,'{"relevance":0.88,"signal":0.9,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00rz6gx15d',19,'keep',NULL,'{"relevance":0.89,"signal":0.7333333333333334,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00rz6gx15d',2,'keep',NULL,'{"relevance":0.93,"signal":0.8666666666666667,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00rz6gx15d',20,'keep',NULL,'{"relevance":0.83,"signal":0.6666666666666666,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00rz6gx15d',21,'drop','near_duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00rz6gx15d',22,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00rz6gx15d',23,'keep',NULL,'{"relevance":0.7,"signal":0.5333333333333333,"kind":"promotion","keep":false,"reason":"jev_promotion"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00rz6gx15d',24,'keep',NULL,'{"relevance":0.62,"signal":0.5,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00rz6gx15d',25,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_refusal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00rz6gx15d',26,'keep',NULL,'{"relevance":0.3,"signal":0.19999999999999998,"kind":"other","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00rz6gx15d',27,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00rz6gx15d',28,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00rz6gx15d',29,'keep',NULL,'{"relevance":0.22,"signal":0.26666666666666666,"kind":"other","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00rz6gx15d',3,'keep',NULL,'{"relevance":0.9,"signal":0.7666666666666666,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00rz6gx15d',30,'keep',NULL,'{"relevance":0.67,"signal":0.5666666666666667,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00rz6gx15d',31,'keep',NULL,'{"relevance":0.55,"signal":0.35000000000000003,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00rz6gx15d',32,'keep',NULL,'{"relevance":0.57,"signal":0.3,"kind":"announcement","keep":false,"reason":"jev_low_signal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00rz6gx15d',33,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00rz6gx15d',34,'keep',NULL,'{"relevance":0.41,"signal":0.39999999999999997,"kind":"opinion","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00rz6gx15d',35,'keep',NULL,'{"relevance":0.56,"signal":0.3333333333333333,"kind":"analysis","keep":false,"reason":"jev_low_signal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00rz6gx15d',36,'keep',NULL,'{"relevance":0.6,"signal":0.06666666666666667,"kind":"announcement","keep":false,"reason":"jev_low_signal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00rz6gx15d',37,'drop','ad_pattern',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00rz6gx15d',4,'keep',NULL,'{"relevance":0.94,"signal":0.9333333333333332,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00rz6gx15d',5,'keep',NULL,'{"relevance":0.91,"signal":0.7999999999999999,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00rz6gx15d',6,'drop','no_text',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00rz6gx15d',7,'drop','too_short',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00rz6gx15d',8,'drop','emoji_or_punctuation_only',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mx7bqg00rz6gx15d',9,'drop','link_only',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd3n0g0u7yu8twz',1,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"not_in_findings"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd3n0g0u7yu8twz',10,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"not_in_findings"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd3n0g0u7yu8twz',11,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"not_in_findings"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd3n0g0u7yu8twz',12,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"not_in_findings"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd3n0g0u7yu8twz',13,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"not_in_findings"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd3n0g0u7yu8twz',14,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"not_in_findings"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd3n0g0u7yu8twz',15,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"not_in_findings"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd3n0g0u7yu8twz',16,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"not_in_findings"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd3n0g0u7yu8twz',17,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"not_in_findings"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd3n0g0u7yu8twz',18,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"not_in_findings"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd3n0g0u7yu8twz',19,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"not_in_findings"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd3n0g0u7yu8twz',2,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"not_in_findings"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd3n0g0u7yu8twz',20,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"not_in_findings"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd3n0g0u7yu8twz',21,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"not_in_findings"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd3n0g0u7yu8twz',22,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"not_in_findings"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd3n0g0u7yu8twz',23,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"not_in_findings"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd3n0g0u7yu8twz',24,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"not_in_findings"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd3n0g0u7yu8twz',25,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"not_in_findings"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd3n0g0u7yu8twz',26,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"not_in_findings"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd3n0g0u7yu8twz',27,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"not_in_findings"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd3n0g0u7yu8twz',28,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"not_in_findings"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd3n0g0u7yu8twz',29,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"not_in_findings"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd3n0g0u7yu8twz',3,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"not_in_findings"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd3n0g0u7yu8twz',30,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"not_in_findings"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd3n0g0u7yu8twz',31,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"not_in_findings"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd3n0g0u7yu8twz',32,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"not_in_findings"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd3n0g0u7yu8twz',33,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"not_in_findings"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd3n0g0u7yu8twz',34,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"not_in_findings"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd3n0g0u7yu8twz',35,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"not_in_findings"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd3n0g0u7yu8twz',36,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"not_in_findings"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd3n0g0u7yu8twz',37,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"not_in_findings"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd3n0g0u7yu8twz',4,'keep',NULL,'{"relevance":1,"signal":1,"kind":null,"keep":true,"reason":"from_findings"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd3n0g0u7yu8twz',5,'keep',NULL,'{"relevance":1,"signal":1,"kind":null,"keep":true,"reason":"from_findings"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd3n0g0u7yu8twz',6,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"not_in_findings"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd3n0g0u7yu8twz',7,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"not_in_findings"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd3n0g0u7yu8twz',8,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"not_in_findings"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxd3n0g0u7yu8twz',9,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"not_in_findings"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc01xjkdvzj',1,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc01xjkdvzj',10,'drop','ad_pattern',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc01xjkdvzj',11,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc01xjkdvzj',12,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc01xjkdvzj',13,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc01xjkdvzj',14,'keep',NULL,'{"relevance":0.81,"signal":0.7333333333333334,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc01xjkdvzj',15,'keep',NULL,'{"relevance":0.86,"signal":0.7000000000000001,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc01xjkdvzj',16,'keep',NULL,'{"relevance":0.79,"signal":0.6333333333333333,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc01xjkdvzj',17,'keep',NULL,'{"relevance":0.72,"signal":0.6,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc01xjkdvzj',18,'keep',NULL,'{"relevance":0.88,"signal":0.9,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc01xjkdvzj',19,'keep',NULL,'{"relevance":0.89,"signal":0.7333333333333334,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc01xjkdvzj',2,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc01xjkdvzj',20,'keep',NULL,'{"relevance":0.83,"signal":0.6666666666666666,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc01xjkdvzj',21,'drop','near_duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc01xjkdvzj',22,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc01xjkdvzj',23,'keep',NULL,'{"relevance":0.7,"signal":0.5333333333333333,"kind":"promotion","keep":false,"reason":"jev_promotion"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc01xjkdvzj',24,'keep',NULL,'{"relevance":0.62,"signal":0.5,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc01xjkdvzj',25,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_refusal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc01xjkdvzj',26,'keep',NULL,'{"relevance":0.3,"signal":0.19999999999999998,"kind":"other","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc01xjkdvzj',27,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc01xjkdvzj',28,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc01xjkdvzj',29,'keep',NULL,'{"relevance":0.22,"signal":0.26666666666666666,"kind":"other","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc01xjkdvzj',3,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc01xjkdvzj',30,'keep',NULL,'{"relevance":0.67,"signal":0.5666666666666667,"kind":"analysis","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc01xjkdvzj',31,'keep',NULL,'{"relevance":0.55,"signal":0.35000000000000003,"kind":"news","keep":true,"reason":null}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc01xjkdvzj',32,'keep',NULL,'{"relevance":0.57,"signal":0.3,"kind":"announcement","keep":false,"reason":"jev_low_signal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc01xjkdvzj',33,'drop','duplicate',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc01xjkdvzj',34,'keep',NULL,'{"relevance":0.41,"signal":0.39999999999999997,"kind":"opinion","keep":false,"reason":"jev_off_topic"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc01xjkdvzj',35,'keep',NULL,'{"relevance":0.56,"signal":0.3333333333333333,"kind":"analysis","keep":false,"reason":"jev_low_signal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc01xjkdvzj',36,'keep',NULL,'{"relevance":0.6,"signal":0.06666666666666667,"kind":"announcement","keep":false,"reason":"jev_low_signal"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc01xjkdvzj',37,'drop','ad_pattern',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc01xjkdvzj',4,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc01xjkdvzj',5,'keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}');
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc01xjkdvzj',6,'drop','no_text',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc01xjkdvzj',7,'drop','too_short',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc01xjkdvzj',8,'drop','emoji_or_punctuation_only',NULL);
INSERT INTO selection_posts (selection_id,post_id,prefilter,prefilter_reason,jev_json) VALUES ('sel_mxegxpc01xjkdvzj',9,'drop','link_only',NULL);
INSERT INTO analyses (rowid,id,selection_id,kind,status,created_at,snapshot,answer,made_from_id) VALUES (1,'ana_mx7bqrkok499viih','sel_mx7bqg00rz6gx15d','digest','done','2026-12-03T09:00:15.000Z','{"version":3,"kind":"digest","projectName":{"origin":"recorded","recorded":"Rock pools"},"topicStatement":{"origin":"recorded","recorded":"Life in rock pools at low tide"},"coverage":{"origin":"recorded","recorded":["Tides","Shore animals"]},"filterRules":{"origin":"recorded","recorded":["Drop posts that sell something"]},"criteriaFromProject":{"origin":"recorded","recorded":[]},"sections":{"origin":"recorded","recorded":["What happened","Signals","Notable"]},"sourceNote":{"origin":"recorded","recorded":"Hobby observers."},"language":{"origin":"recorded","recorded":"en"},"reasoningEffort":{"origin":"recorded","recorded":"low"},"readerReasoningEffort":{"origin":"recorded","recorded":"low"},"window":{"sinceUnix":{"origin":"recorded","recorded":1795683600},"untilUnix":{"origin":"recorded","recorded":1796288415}},"instructions":{"origin":"recorded","recorded":"You are the filtering editor of a news digest built from Telegram channels.\nYou read posts that already passed cheaper filters. For each one, write a factual one-sentence gist and say how important it is for the digest about the topic.\nImportant posts have concrete facts, numbers, decisions, releases, conflicts or substantive analysis. A topic that the coverage lists first counts for more than one it lists last.\nA post that adds nothing gets importance 1: a repost without commentary, banter, self-promotion, a vague teaser, news that a better post among these already covers, a post off the topic, and a post that a filter rule names.\nA gist states what happened, in one sentence, without hype and without inventing anything that is not in the post."},"length":{"origin":"recorded","recorded":"medium"},"writerInstructions":{"origin":"recorded","recorded":"You are the editor-in-chief of a digest about one specific Telegram \"bubble\" — a cluster of channels that talk to each other and share an audience.\nYou receive the posts that survived strict filtering, each with an id. Write a digest that reads like a well-edited briefing: clear, plain and factual, no hype, no filler.\n- State facts directly. Name a source in the text only for an allegation, a contested claim or one outlet''s exclusive, at most once per paragraph, and never chained (no \"X, citing Y, said Z reported\").\n- One fact per sentence, under ~25 words, at most two numbers per sentence.\n- Use plain words. No stock phrases or filler openers (such as the dominant event of the week, gained relevance, to put this in context).\n- Do not repeat the same fact in more than one section; a fact belongs where it matters most."},"ownInstructions":{"origin":"recorded","recorded":false},"models":{"writer":{"origin":"recorded","recorded":"invented/writer"},"reader":{"origin":"recorded","recorded":"invented/reader"},"proofread":{"origin":"recorded","recorded":"invented/filter"},"jev":{"origin":"recorded","recorded":"invented/jev"}},"proofreading":{"origin":"recorded","recorded":true},"wording":{"origin":"recorded","recorded":4},"quotesChecked":{"origin":"recorded","recorded":true},"limits":{"partChars":{"origin":"recorded","recorded":12000},"partPosts":{"origin":"recorded","recorded":60},"readerTemperature":{"origin":"recorded","recorded":0.1},"writerMaxInputChars":{"origin":"recorded","recorded":60000},"fullShare":{"origin":"recorded","recorded":0.75},"gistChars":{"origin":"recorded","recorded":300},"mechanicalGistChars":{"origin":"recorded","recorded":160},"writerMaxChannels":{"origin":"recorded","recorded":40},"writerMaxTokens":{"origin":"recorded","recorded":16000},"temperature":{"origin":"recorded","recorded":0.2},"sectionIds":{"origin":"recorded","recorded":["what_happened","signals","notable_posts"]}}}',NULL,NULL);
INSERT INTO analyses (rowid,id,selection_id,kind,status,created_at,snapshot,answer,made_from_id) VALUES (2,'ana_mx8r6ao0z91iba2j','sel_mx7bqg00rz6gx15d','question','done','2026-12-04T09:00:00.000Z','{"version":3,"kind":"question","question":{"origin":"recorded","recorded":"What did the water uncover?"},"instructions":{"origin":"recorded","recorded":"You read posts from Telegram channels for a researcher and note what they say about one question.\nNote every statement in the posts that answers the question or bears on it, and nothing else.\nA statement belongs to the post it is in. Do not add what you know from elsewhere, and do not guess.\nTake names and roles only from the post, never complete them.\nNote what is said, not what could be concluded from it."},"columns":{"origin":"recorded","recorded":[{"name":"Topic","description":"what it is about","type":"text","values":[]}]},"language":{"origin":"recorded","recorded":"English"},"reasoningEffort":{"origin":"recorded","recorded":"low"},"temperature":{"origin":"recorded","recorded":0.1},"models":{"reader":{"origin":"recorded","recorded":"invented/reader"},"reconciler":{"origin":"recorded","recorded":"invented/reconciler"}},"limits":{"partChars":{"origin":"recorded","recorded":12000},"partPosts":{"origin":"recorded","recorded":100}},"wording":{"origin":"recorded","recorded":3},"reconciler":{"instructions":{"origin":"recorded","recorded":"You write the answer to a researcher’s question from findings that readers took from Telegram posts.\nAnswer the question first, then what else the findings show about it. Be short and plain.\nSay who says what. A claim that only some channels make is theirs, not a fact.\nDo not add what you know from elsewhere, and do not guess."},"ownModel":{"origin":"recorded","recorded":false},"temperature":{"origin":"recorded","recorded":0.2},"reasoningEffort":{"origin":"recorded","recorded":"low"},"inputChars":{"origin":"recorded","recorded":60000},"maxTokens":{"origin":"recorded","recorded":16000},"nearDistance":{"origin":"recorded","recorded":14},"wording":{"origin":"recorded","recorded":2}}}','{"sections":[{"title":"What was said","statements":[{"text":"The water drew back far.","findings":[2],"takenOut":1}]}],"groups":[{"text":"Invented translation.","findings":[2],"channels":1,"copying":0,"texts":1,"forwards":0,"values":[{"column":"Topic","values":["shore"]}]},{"text":"Invented translation.","findings":[12],"channels":1,"copying":0,"texts":1,"forwards":0,"values":[{"column":"Topic","values":["shore"]}]},{"text":"Invented translation.","findings":[13],"channels":1,"copying":0,"texts":1,"forwards":0,"values":[{"column":"Topic","values":["shore"]}]}],"names":[],"uncompared":true,"from":3,"heldBack":[],"model":"invented/reconciler","writtenAt":"2026-12-04T09:00:08.000Z","costUsd":0.0006000000000000001}',NULL);
INSERT INTO analyses (rowid,id,selection_id,kind,status,created_at,snapshot,answer,made_from_id) VALUES (3,'ana_mx8tbgg0fv9drsh6','sel_mx7bqg00rz6gx15d','question','done','2026-12-04T10:00:00.000Z','{"version":3,"kind":"question","question":{"origin":"recorded","recorded":"Who counts the animals?"},"instructions":{"origin":"recorded","recorded":"You read posts from Telegram channels for a researcher and note what they say about one question.\nNote every statement in the posts that answers the question or bears on it, and nothing else.\nA statement belongs to the post it is in. Do not add what you know from elsewhere, and do not guess.\nTake names and roles only from the post, never complete them.\nNote what is said, not what could be concluded from it."},"columns":{"origin":"recorded","recorded":[]},"language":{"origin":"recorded","recorded":"English"},"reasoningEffort":{"origin":"recorded","recorded":"low"},"temperature":{"origin":"recorded","recorded":0.1},"models":{"reader":{"origin":"recorded","recorded":"invented/reader"},"reconciler":{"origin":"recorded","recorded":"invented/reconciler"}},"limits":{"partChars":{"origin":"recorded","recorded":12000},"partPosts":{"origin":"recorded","recorded":100}},"wording":{"origin":"recorded","recorded":3},"reconciler":{"instructions":{"origin":"recorded","recorded":"You write the answer to a researcher’s question from findings that readers took from Telegram posts.\nAnswer the question first, then what else the findings show about it. Be short and plain.\nSay who says what. A claim that only some channels make is theirs, not a fact.\nDo not add what you know from elsewhere, and do not guess."},"ownModel":{"origin":"recorded","recorded":false},"temperature":{"origin":"recorded","recorded":0.2},"reasoningEffort":{"origin":"recorded","recorded":"low"},"inputChars":{"origin":"recorded","recorded":60000},"maxTokens":{"origin":"recorded","recorded":16000},"nearDistance":{"origin":"recorded","recorded":14},"wording":{"origin":"recorded","recorded":2}}}','{"sections":[{"title":"What was said","statements":[{"text":"The water drew back far.","findings":[2],"takenOut":1}]}],"groups":[{"text":"Invented translation.","findings":[2],"channels":1,"copying":0,"texts":1,"forwards":0,"values":[]},{"text":"Invented translation.","findings":[12],"channels":1,"copying":0,"texts":1,"forwards":0,"values":[]},{"text":"Invented translation.","findings":[13],"channels":1,"copying":0,"texts":1,"forwards":0,"values":[]}],"names":[],"uncompared":true,"from":3,"heldBack":[],"model":"invented/reconciler","writtenAt":"2026-12-04T10:00:08.000Z","costUsd":0.0006000000000000001}',NULL);
INSERT INTO analyses (rowid,id,selection_id,kind,status,created_at,snapshot,answer,made_from_id) VALUES (4,'ana_mxbm2000tj0pi3t4','sel_mx7bqg00rz6gx15d','digest','done','2026-12-06T09:00:00.000Z','{"version":3,"kind":"digest","projectName":{"origin":"recorded","recorded":"Rock pools"},"topicStatement":{"origin":"recorded","recorded":"Life in rock pools at low tide"},"coverage":{"origin":"recorded","recorded":["Tides","Shore animals"]},"filterRules":{"origin":"recorded","recorded":["Drop posts that sell something"]},"criteriaFromProject":{"origin":"recorded","recorded":[]},"sections":{"origin":"recorded","recorded":["What happened","Signals","Notable"]},"sourceNote":{"origin":"recorded","recorded":"Hobby observers."},"language":{"origin":"recorded","recorded":"en"},"reasoningEffort":{"origin":"recorded","recorded":"low"},"readerReasoningEffort":{"origin":"recorded","recorded":"low"},"window":{"sinceUnix":{"origin":"recorded","recorded":1795683600},"untilUnix":{"origin":"recorded","recorded":1796288415}},"instructions":{"origin":"recorded","recorded":"You are the filtering editor of a news digest built from Telegram channels.\nYou read posts that already passed cheaper filters. For each one, write a factual one-sentence gist and say how important it is for the digest about the topic.\nImportant posts have concrete facts, numbers, decisions, releases, conflicts or substantive analysis. A topic that the coverage lists first counts for more than one it lists last.\nA post that adds nothing gets importance 1: a repost without commentary, banter, self-promotion, a vague teaser, news that a better post among these already covers, a post off the topic, and a post that a filter rule names.\nA gist states what happened, in one sentence, without hype and without inventing anything that is not in the post."},"length":{"origin":"recorded","recorded":"medium"},"writerInstructions":{"origin":"recorded","recorded":"You are the editor-in-chief of a digest about one specific Telegram \"bubble\" — a cluster of channels that talk to each other and share an audience.\nYou receive the posts that survived strict filtering, each with an id. Write a digest that reads like a well-edited briefing: clear, plain and factual, no hype, no filler.\n- State facts directly. Name a source in the text only for an allegation, a contested claim or one outlet''s exclusive, at most once per paragraph, and never chained (no \"X, citing Y, said Z reported\").\n- One fact per sentence, under ~25 words, at most two numbers per sentence.\n- Use plain words. No stock phrases or filler openers (such as the dominant event of the week, gained relevance, to put this in context).\n- Do not repeat the same fact in more than one section; a fact belongs where it matters most."},"ownInstructions":{"origin":"recorded","recorded":false},"models":{"writer":{"origin":"recorded","recorded":"invented/writer"},"reader":{"origin":"recorded","recorded":"invented/reader"},"proofread":{"origin":"recorded","recorded":"invented/filter"},"jev":{"origin":"recorded","recorded":"invented/jev"}},"proofreading":{"origin":"recorded","recorded":true},"wording":{"origin":"recorded","recorded":4},"quotesChecked":{"origin":"recorded","recorded":true},"limits":{"partChars":{"origin":"recorded","recorded":12000},"partPosts":{"origin":"recorded","recorded":60},"readerTemperature":{"origin":"recorded","recorded":0.1},"writerMaxInputChars":{"origin":"recorded","recorded":60000},"fullShare":{"origin":"recorded","recorded":0.75},"gistChars":{"origin":"recorded","recorded":300},"mechanicalGistChars":{"origin":"recorded","recorded":160},"writerMaxChannels":{"origin":"recorded","recorded":40},"writerMaxTokens":{"origin":"recorded","recorded":16000},"temperature":{"origin":"recorded","recorded":0.2},"sectionIds":{"origin":"recorded","recorded":["what_happened","signals","notable_posts"]}}}',NULL,NULL);
INSERT INTO analyses (rowid,id,selection_id,kind,status,created_at,snapshot,answer,made_from_id) VALUES (5,'ana_mxd5s680tulahqjk','sel_mx7bqg00rz6gx15d','question','done','2026-12-07T11:00:00.000Z','{"version":3,"kind":"question","only":{"madeFrom":{"kind":"analysis","id":"ana_mx8r6ao0z91iba2j","name":"What did the water uncover?"},"posts":[4]},"question":{"origin":"recorded","recorded":"How far did the water draw back?"},"instructions":{"origin":"recorded","recorded":"You read posts from Telegram channels for a researcher and note what they say about one question.\nNote every statement in the posts that answers the question or bears on it, and nothing else.\nA statement belongs to the post it is in. Do not add what you know from elsewhere, and do not guess.\nTake names and roles only from the post, never complete them.\nNote what is said, not what could be concluded from it."},"columns":{"origin":"recorded","recorded":[]},"language":{"origin":"recorded","recorded":"English"},"reasoningEffort":{"origin":"recorded","recorded":"low"},"temperature":{"origin":"recorded","recorded":0.1},"models":{"reader":{"origin":"recorded","recorded":"invented/reader"},"reconciler":{"origin":"recorded","recorded":"invented/reconciler"}},"limits":{"partChars":{"origin":"recorded","recorded":12000},"partPosts":{"origin":"recorded","recorded":100}},"wording":{"origin":"recorded","recorded":3},"reconciler":{"instructions":{"origin":"recorded","recorded":"You write the answer to a researcher’s question from findings that readers took from Telegram posts.\nAnswer the question first, then what else the findings show about it. Be short and plain.\nSay who says what. A claim that only some channels make is theirs, not a fact.\nDo not add what you know from elsewhere, and do not guess."},"ownModel":{"origin":"recorded","recorded":false},"temperature":{"origin":"recorded","recorded":0.2},"reasoningEffort":{"origin":"recorded","recorded":"low"},"inputChars":{"origin":"recorded","recorded":60000},"maxTokens":{"origin":"recorded","recorded":16000},"nearDistance":{"origin":"recorded","recorded":14},"wording":{"origin":"recorded","recorded":2}}}','{"sections":[{"title":"What was said","statements":[{"text":"The water drew back far.","findings":[1],"takenOut":1}]}],"groups":[{"text":"Invented translation.","findings":[1],"channels":1,"copying":0,"texts":1,"forwards":0,"values":[]}],"names":[],"from":1,"heldBack":[],"model":"invented/reconciler","writtenAt":"2026-12-07T11:00:04.000Z","costUsd":0.0002}',NULL);
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mx7bqrkok499viih',1,'{"keep":true,"gist":"Invented gist 4: the tide was low.","topic":"shore life","importance":5}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mx7bqrkok499viih',14,'{"keep":true,"gist":"Invented gist 12: the tide was low.","topic":"shore life","importance":3}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mx7bqrkok499viih',15,'{"keep":true,"gist":"Invented gist 11: the tide was low.","topic":"shore life","importance":2}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mx7bqrkok499viih',16,'{"keep":true,"gist":"Invented gist 10: the tide was low.","topic":"shore life","importance":1}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mx7bqrkok499viih',17,'{"keep":true,"gist":"Invented gist 9: the tide was low.","topic":"shore life","importance":5}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mx7bqrkok499viih',18,'{"keep":true,"gist":"Invented gist 8: the tide was low.","topic":"shore life","importance":4}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mx7bqrkok499viih',19,'{"keep":true,"gist":"Invented gist 7: the tide was low.","topic":"shore life","importance":3}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mx7bqrkok499viih',2,'{"keep":true,"gist":"Invented gist 3: the tide was low.","topic":"shore life","importance":4}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mx7bqrkok499viih',20,'{"keep":true,"gist":"Invented gist 6: the tide was low.","topic":"shore life","importance":2}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mx7bqrkok499viih',24,'{"keep":true,"gist":"Invented gist 5: the tide was low.","topic":"shore life","importance":1}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mx7bqrkok499viih',3,'{"keep":true,"gist":"Invented gist 2: the tide was low.","topic":"shore life","importance":3}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mx7bqrkok499viih',30,'{"keep":true,"gist":"Invented gist 14: the tide was low.","topic":"shore life","importance":5}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mx7bqrkok499viih',31,'{"keep":true,"gist":"Invented gist 13: the tide was low.","topic":"shore life","importance":4}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mx7bqrkok499viih',4,'{"keep":true,"gist":"Invented gist 1: the tide was low.","topic":"shore life","importance":2}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mx7bqrkok499viih',5,'{"keep":true,"gist":"Invented gist 0: the tide was low.","topic":"shore life","importance":1}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxbm2000tj0pi3t4',1,'{"keep":true,"gist":"Invented gist 4: the tide was low.","topic":"shore life","importance":5}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxbm2000tj0pi3t4',14,'{"keep":true,"gist":"Invented gist 12: the tide was low.","topic":"shore life","importance":3}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxbm2000tj0pi3t4',15,'{"keep":true,"gist":"Invented gist 11: the tide was low.","topic":"shore life","importance":2}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxbm2000tj0pi3t4',16,'{"keep":true,"gist":"Invented gist 10: the tide was low.","topic":"shore life","importance":1}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxbm2000tj0pi3t4',17,'{"keep":true,"gist":"Invented gist 9: the tide was low.","topic":"shore life","importance":5}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxbm2000tj0pi3t4',18,'{"keep":true,"gist":"Invented gist 8: the tide was low.","topic":"shore life","importance":4}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxbm2000tj0pi3t4',19,'{"keep":true,"gist":"Invented gist 7: the tide was low.","topic":"shore life","importance":3}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxbm2000tj0pi3t4',2,'{"keep":true,"gist":"Invented gist 3: the tide was low.","topic":"shore life","importance":4}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxbm2000tj0pi3t4',20,'{"keep":true,"gist":"Invented gist 6: the tide was low.","topic":"shore life","importance":2}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxbm2000tj0pi3t4',24,'{"keep":true,"gist":"Invented gist 5: the tide was low.","topic":"shore life","importance":1}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxbm2000tj0pi3t4',3,'{"keep":true,"gist":"Invented gist 2: the tide was low.","topic":"shore life","importance":3}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxbm2000tj0pi3t4',30,'{"keep":true,"gist":"Invented gist 14: the tide was low.","topic":"shore life","importance":5}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxbm2000tj0pi3t4',31,'{"keep":true,"gist":"Invented gist 13: the tide was low.","topic":"shore life","importance":4}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxbm2000tj0pi3t4',4,'{"keep":true,"gist":"Invented gist 1: the tide was low.","topic":"shore life","importance":2}');
INSERT INTO filter_verdicts (analysis_id,post_id,llm_json) VALUES ('ana_mxbm2000tj0pi3t4',5,'{"keep":true,"gist":"Invented gist 0: the tide was low.","topic":"shore life","importance":1}');
INSERT INTO run_posts (rowid,run_id) VALUES (1,NULL);
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at,collection_id,selection_id,analysis_id,kind,from_selection_id) VALUES (1,'run_mx7bqg002uj924ue','prj_mx5u5fk011fm9ynu','done','done','{"funnel":{"channelsDiscovered":4,"channelsFetched":4,"channelsExpanded":2,"channelsGatedOut":1,"postsFetched":37,"postsAfterPrefilter":26,"postsAfterJev":15,"postsAfterLlm":15,"postsInDigest":15,"postsInFull":15,"postsAsGist":0},"cost":{"jevCalls":4,"jevInputTokens":2800,"jevCostUsd":0.0008,"chatCalls":3,"chatInputTokens":2100,"chatOutputTokens":270,"chatCostUsd":0.0006000000000000001,"totalUsd":0.0014000000000000002},"depthReached":2,"startedAt":"2026-12-03T09:00:00.000Z","finishedAt":"2026-12-03T09:00:21.000Z","durationMs":21000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev","reader":"invented/reader"},"lookbackHours":168,"appVersion":"0.6.0","reading":{"posts":15,"postsRead":15,"parts":1,"partsFailed":0,"findings":0}}',NULL,'dig_mx7bqw7csvjy5hut','2026-12-03T09:00:00.000Z','2026-12-03T09:00:21.000Z','col_mx7bqg000vs66ddz','sel_mx7bqg00rz6gx15d','ana_mx7bqrkok499viih','walk',NULL);
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at,collection_id,selection_id,analysis_id,kind,from_selection_id) VALUES (2,'run_mx8r6ao0dpe53n2c','prj_mx5u5fk011fm9ynu','done','done','{"funnel":{"channelsDiscovered":0,"channelsFetched":0,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":15,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":0,"jevInputTokens":0,"jevCostUsd":0,"chatCalls":3,"chatInputTokens":2800,"chatOutputTokens":360,"chatCostUsd":0.0008,"totalUsd":0.0008},"depthReached":0,"startedAt":"2026-12-04T09:00:00.000Z","finishedAt":"2026-12-04T09:00:08.000Z","durationMs":8000,"llmFilterUsed":false,"models":{"planner":"","filter":"","writer":"","jev":"","reader":"invented/reader","reconciler":"invented/reconciler"},"appVersion":"0.6.0","estimate":{"posts":15,"requests":1,"reused":0,"costUsd":0.0026227614,"costHighUsd":0.0104527},"reading":{"posts":15,"postsRead":15,"parts":1,"partsFailed":0,"findings":15}}',NULL,NULL,'2026-12-04T09:00:00.000Z','2026-12-04T09:00:08.000Z','col_mx7bqg000vs66ddz','sel_mx7bqg00rz6gx15d','ana_mx8r6ao0z91iba2j','question',NULL);
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at,collection_id,selection_id,analysis_id,kind,from_selection_id) VALUES (3,'run_mx8tbgg0wxxlkz4b','prj_mx5u5fk011fm9ynu','done','done','{"funnel":{"channelsDiscovered":0,"channelsFetched":0,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":15,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":0,"jevInputTokens":0,"jevCostUsd":0,"chatCalls":3,"chatInputTokens":2800,"chatOutputTokens":360,"chatCostUsd":0.0008,"totalUsd":0.0008},"depthReached":0,"startedAt":"2026-12-04T10:00:00.000Z","finishedAt":"2026-12-04T10:00:08.000Z","durationMs":8000,"llmFilterUsed":false,"models":{"planner":"","filter":"","writer":"","jev":"","reader":"invented/reader","reconciler":"invented/reconciler"},"appVersion":"0.6.0","estimate":{"posts":15,"requests":1,"reused":0,"costUsd":0.0022869194000000002,"costHighUsd":0.009165996000000001},"reading":{"posts":15,"postsRead":15,"parts":1,"partsFailed":0,"findings":15}}',NULL,NULL,'2026-12-04T10:00:00.000Z','2026-12-04T10:00:08.000Z','col_mx7bqg000vs66ddz','sel_mx7bqg00rz6gx15d','ana_mx8tbgg0fv9drsh6','question',NULL);
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at,collection_id,selection_id,analysis_id,kind,from_selection_id) VALUES (4,'run_mxa6m5c095ou9vr8','prj_mx5u5fk011fm9ynu','done','done','{"funnel":{"channelsDiscovered":0,"channelsFetched":0,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":15,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":0,"jevInputTokens":0,"jevCostUsd":0,"chatCalls":1,"chatInputTokens":700,"chatOutputTokens":90,"chatCostUsd":0.0002,"totalUsd":0.0002},"depthReached":0,"startedAt":"2026-12-05T09:00:00.000Z","finishedAt":"2026-12-05T09:00:02.000Z","durationMs":2000,"llmFilterUsed":false,"models":{"planner":"","filter":"","writer":"","jev":"","reader":"invented/reader"},"appVersion":"0.6.0","estimate":{"posts":15,"requests":1,"reused":0,"costUsd":0.0006012214000000001,"costHighUsd":0.00226574},"reading":{"posts":15,"postsRead":15,"parts":1,"partsFailed":0,"findings":15}}',NULL,NULL,'2026-12-05T09:00:00.000Z','2026-12-05T09:00:02.000Z','col_mx7bqg000vs66ddz','sel_mx7bqg00rz6gx15d',NULL,'trial',NULL);
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at,collection_id,selection_id,analysis_id,kind,from_selection_id) VALUES (5,'run_mxbm2000bbos694t','prj_mx5u5fk011fm9ynu','done','done','{"funnel":{"channelsDiscovered":4,"channelsFetched":4,"channelsExpanded":2,"channelsGatedOut":1,"postsFetched":37,"postsAfterPrefilter":26,"postsAfterJev":15,"postsAfterLlm":15,"postsInDigest":15,"postsInFull":15,"postsAsGist":0},"cost":{"jevCalls":0,"jevInputTokens":0,"jevCostUsd":0,"chatCalls":3,"chatInputTokens":2100,"chatOutputTokens":270,"chatCostUsd":0.0006000000000000001,"totalUsd":0.0006000000000000001},"depthReached":2,"startedAt":"2026-12-06T09:00:00.000Z","finishedAt":"2026-12-06T09:00:06.000Z","durationMs":6000,"llmFilterUsed":false,"models":{"planner":"","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev","reader":"invented/reader"},"appVersion":"0.6.0","reading":{"posts":15,"postsRead":15,"parts":1,"partsFailed":0,"findings":0}}',NULL,'dig_mxbm24modqv1ed16','2026-12-06T09:00:00.000Z','2026-12-06T09:00:06.000Z','col_mx7bqg000vs66ddz','sel_mx7bqg00rz6gx15d','ana_mxbm2000tj0pi3t4','digest',NULL);
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at,collection_id,selection_id,analysis_id,kind,from_selection_id) VALUES (6,'run_mxd5s680lorvg62v','prj_mx5u5fk011fm9ynu','done','done','{"funnel":{"channelsDiscovered":0,"channelsFetched":0,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":0,"postsAfterPrefilter":0,"postsAfterJev":1,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":0,"jevInputTokens":0,"jevCostUsd":0,"chatCalls":2,"chatInputTokens":1400,"chatOutputTokens":180,"chatCostUsd":0.0004,"totalUsd":0.0004},"depthReached":0,"startedAt":"2026-12-07T11:00:00.000Z","finishedAt":"2026-12-07T11:00:04.000Z","durationMs":4000,"llmFilterUsed":false,"models":{"planner":"","filter":"","writer":"","jev":"","reader":"invented/reader","reconciler":"invented/reconciler"},"appVersion":"0.6.0","estimate":{"posts":1,"requests":1,"reused":0,"costUsd":0.0012205016000000001,"costHighUsd":0.0050271152000000005},"reading":{"posts":1,"postsRead":1,"parts":1,"partsFailed":0,"findings":1}}',NULL,NULL,'2026-12-07T11:00:00.000Z','2026-12-07T11:00:04.000Z','col_mx7bqg000vs66ddz','sel_mx7bqg00rz6gx15d','ana_mxd5s680tulahqjk','question',NULL);
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at,collection_id,selection_id,analysis_id,kind,from_selection_id) VALUES (7,'run_mxegxpc0duvdzfmb','prj_mx5u5fk011fm9ynu','done','done','{"funnel":{"channelsDiscovered":0,"channelsFetched":0,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":37,"postsAfterPrefilter":26,"postsAfterJev":10,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":2100,"jevCostUsd":0.0006000000000000001,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0006000000000000001},"depthReached":0,"startedAt":"2026-12-08T09:00:00.000Z","finishedAt":"2026-12-08T09:00:08.000Z","durationMs":8000,"llmFilterUsed":false,"models":{"planner":"","filter":"","writer":"","jev":"invented/jev"},"appVersion":"0.6.0","estimate":{"posts":26,"requests":4,"reused":0,"costUsd":0.00034263}}',NULL,NULL,'2026-12-08T09:00:00.000Z','2026-12-08T09:00:08.000Z','col_mx7bqg000vs66ddz','sel_mxegxpc01xjkdvzj',NULL,'selection','sel_mx7bqg00rz6gx15d');
INSERT INTO analysis_parts (analysis_id,number,posts,state,error,read_posts,pieces,cause) VALUES ('ana_mx7bqrkok499viih',1,15,'read',NULL,15,NULL,NULL);
INSERT INTO analysis_parts (analysis_id,number,posts,state,error,read_posts,pieces,cause) VALUES ('ana_mx8r6ao0z91iba2j',1,15,'read',NULL,15,'[{"from":0,"to":15,"state":"read"}]',NULL);
INSERT INTO analysis_parts (analysis_id,number,posts,state,error,read_posts,pieces,cause) VALUES ('ana_mx8tbgg0fv9drsh6',1,15,'read',NULL,15,'[{"from":0,"to":15,"state":"read"}]',NULL);
INSERT INTO analysis_parts (analysis_id,number,posts,state,error,read_posts,pieces,cause) VALUES ('ana_mxbm2000tj0pi3t4',1,15,'read',NULL,15,NULL,NULL);
INSERT INTO analysis_parts (analysis_id,number,posts,state,error,read_posts,pieces,cause) VALUES ('ana_mxd5s680tulahqjk',1,1,'read',NULL,1,'[{"from":0,"to":1,"state":"read"}]',NULL);
INSERT INTO findings (rowid,id,analysis_id,part,position,post_id,quote,reader_quote,quote_start,quote_end,translation,verified,unverified_reason,values_json,number,excluded,excluded_at,excluded_reason) VALUES (1,1,'ana_mx8r6ao0z91iba2j',1,0,5,'سجل مقياس المد في الميناء','سجل مقياس المد في المينا',0,25,'Invented translation.',0,'wording_differs','[{"value":"shore"}]',1,0,NULL,NULL);
INSERT INTO findings (rowid,id,analysis_id,part,position,post_id,quote,reader_quote,quote_start,quote_end,translation,verified,unverified_reason,values_json,number,excluded,excluded_at,excluded_reason) VALUES (2,2,'ana_mx8r6ao0z91iba2j',1,100001,4,'La marea bajó más de lo',NULL,0,23,'Invented translation.',1,NULL,'[{"value":"shore"}]',2,0,NULL,NULL);
INSERT INTO findings (rowid,id,analysis_id,part,position,post_id,quote,reader_quote,quote_start,quote_end,translation,verified,unverified_reason,values_json,number,excluded,excluded_at,excluded_reason) VALUES (3,3,'ana_mx8r6ao0z91iba2j',1,200002,3,'Во время отлива на камнях','Во время отлива на камня',0,25,'Invented translation.',0,'wording_differs','[{"value":"shore"}]',3,1,'2026-12-04T11:00:00.000Z','Invented reason.');
INSERT INTO findings (rowid,id,analysis_id,part,position,post_id,quote,reader_quote,quote_start,quote_end,translation,verified,unverified_reason,values_json,number,excluded,excluded_at,excluded_reason) VALUES (4,4,'ana_mx8r6ao0z91iba2j',1,300003,2,'امروز آب دریا به پایین‌ت',NULL,NULL,NULL,'Invented translation.',0,'not_in_post','[{"value":"shore"}]',4,0,NULL,NULL);
INSERT INTO findings (rowid,id,analysis_id,part,position,post_id,quote,reader_quote,quote_start,quote_end,translation,verified,unverified_reason,values_json,number,excluded,excluded_at,excluded_reason) VALUES (5,5,'ana_mx8r6ao0z91iba2j',1,400004,1,'The lowest spring tide of','The lowest spring tide o',0,25,'Invented translation.',0,'wording_differs','[{"value":"shore"}]',5,0,NULL,NULL);
INSERT INTO findings (rowid,id,analysis_id,part,position,post_id,quote,reader_quote,quote_start,quote_end,translation,verified,unverified_reason,values_json,number,excluded,excluded_at,excluded_reason) VALUES (6,6,'ana_mx8r6ao0z91iba2j',1,500005,24,'Forwarded from a neighbour','Forwarded from a neighbo',0,26,'Invented translation.',0,'wording_differs','[{"value":"shore"}]',6,0,NULL,NULL);
INSERT INTO findings (rowid,id,analysis_id,part,position,post_id,quote,reader_quote,quote_start,quote_end,translation,verified,unverified_reason,values_json,number,excluded,excluded_at,excluded_reason) VALUES (7,7,'ana_mx8r6ao0z91iba2j',1,600006,20,'Gelgit sırasında dalgakı',NULL,NULL,NULL,'Invented translation.',0,'not_in_post','[{"value":"shore"}]',7,0,NULL,NULL);
INSERT INTO findings (rowid,id,analysis_id,part,position,post_id,quote,reader_quote,quote_start,quote_end,translation,verified,unverified_reason,values_json,number,excluded,excluded_at,excluded_reason) VALUES (8,8,'ana_mx8r6ao0z91iba2j',1,700007,19,'Під час відпливу біля хв',NULL,NULL,NULL,'Invented translation.',0,'not_in_post','[{"value":"shore"}]',8,0,NULL,NULL);
INSERT INTO findings (rowid,id,analysis_id,part,position,post_id,quote,reader_quote,quote_start,quote_end,translation,verified,unverified_reason,values_json,number,excluded,excluded_at,excluded_reason) VALUES (9,9,'ana_mx8r6ao0z91iba2j',1,800008,18,'كشف الباحثون عن نوع من','كشف الباحثون عن نوع من ق',0,22,'Invented translation.',0,'wording_differs','[{"value":"shore"}]',9,0,NULL,NULL);
INSERT INTO findings (rowid,id,analysis_id,part,position,post_id,quote,reader_quote,quote_start,quote_end,translation,verified,unverified_reason,values_json,number,excluded,excluded_at,excluded_reason) VALUES (10,10,'ana_mx8r6ao0z91iba2j',1,900009,17,'Un informe explica por','Un informe explica por q',0,22,'Invented translation.',0,'wording_differs','[{"value":"shore"}]',10,0,NULL,NULL);
INSERT INTO findings (rowid,id,analysis_id,part,position,post_id,quote,reader_quote,quote_start,quote_end,translation,verified,unverified_reason,values_json,number,excluded,excluded_at,excluded_reason) VALUES (11,11,'ana_mx8r6ao0z91iba2j',1,1000010,16,'Морской еж вернулся в бу',NULL,NULL,NULL,'Invented translation.',0,'not_in_post','[{"value":"shore"}]',11,0,NULL,NULL);
INSERT INTO findings (rowid,id,analysis_id,part,position,post_id,quote,reader_quote,quote_start,quote_end,translation,verified,unverified_reason,values_json,number,excluded,excluded_at,excluded_reason) VALUES (12,12,'ana_mx8r6ao0z91iba2j',1,1100011,15,'پژوهشگران می‌گویند شمار',NULL,0,23,'Invented translation.',1,NULL,'[{"value":"shore"}]',12,0,NULL,NULL);
INSERT INTO findings (rowid,id,analysis_id,part,position,post_id,quote,reader_quote,quote_start,quote_end,translation,verified,unverified_reason,values_json,number,excluded,excluded_at,excluded_reason) VALUES (13,13,'ana_mx8r6ao0z91iba2j',1,1200012,14,'Our count of limpets on',NULL,0,23,'Invented translation.',1,NULL,'[{"value":"shore"}]',13,0,NULL,NULL);
INSERT INTO findings (rowid,id,analysis_id,part,position,post_id,quote,reader_quote,quote_start,quote_end,translation,verified,unverified_reason,values_json,number,excluded,excluded_at,excluded_reason) VALUES (14,14,'ana_mx8r6ao0z91iba2j',1,1300013,31,'Bu yıl kıyıdaki deniz ke',NULL,NULL,NULL,'Invented translation.',0,'not_in_post','[{"value":"shore"}]',14,0,NULL,NULL);
INSERT INTO findings (rowid,id,analysis_id,part,position,post_id,quote,reader_quote,quote_start,quote_end,translation,verified,unverified_reason,values_json,number,excluded,excluded_at,excluded_reason) VALUES (15,15,'ana_mx8r6ao0z91iba2j',1,1400014,30,'Волонтери рахують молюсків','Волонтери рахують молюск',0,26,'Invented translation.',0,'wording_differs','[{"value":"shore"}]',15,0,NULL,NULL);
INSERT INTO findings (rowid,id,analysis_id,part,position,post_id,quote,reader_quote,quote_start,quote_end,translation,verified,unverified_reason,values_json,number,excluded,excluded_at,excluded_reason) VALUES (16,16,'ana_mx8tbgg0fv9drsh6',1,0,5,'سجل مقياس المد في الميناء','سجل مقياس المد في المينا',0,25,'Invented translation.',0,'wording_differs','[]',1,0,NULL,NULL);
INSERT INTO findings (rowid,id,analysis_id,part,position,post_id,quote,reader_quote,quote_start,quote_end,translation,verified,unverified_reason,values_json,number,excluded,excluded_at,excluded_reason) VALUES (17,17,'ana_mx8tbgg0fv9drsh6',1,100001,4,'La marea bajó más de lo',NULL,0,23,'Invented translation.',1,NULL,'[]',2,0,NULL,NULL);
INSERT INTO findings (rowid,id,analysis_id,part,position,post_id,quote,reader_quote,quote_start,quote_end,translation,verified,unverified_reason,values_json,number,excluded,excluded_at,excluded_reason) VALUES (18,18,'ana_mx8tbgg0fv9drsh6',1,200002,3,'Во время отлива на камнях','Во время отлива на камня',0,25,'Invented translation.',0,'wording_differs','[]',3,0,NULL,NULL);
INSERT INTO findings (rowid,id,analysis_id,part,position,post_id,quote,reader_quote,quote_start,quote_end,translation,verified,unverified_reason,values_json,number,excluded,excluded_at,excluded_reason) VALUES (19,19,'ana_mx8tbgg0fv9drsh6',1,300003,2,'امروز آب دریا به پایین‌ت',NULL,NULL,NULL,'Invented translation.',0,'not_in_post','[]',4,0,NULL,NULL);
INSERT INTO findings (rowid,id,analysis_id,part,position,post_id,quote,reader_quote,quote_start,quote_end,translation,verified,unverified_reason,values_json,number,excluded,excluded_at,excluded_reason) VALUES (20,20,'ana_mx8tbgg0fv9drsh6',1,400004,1,'The lowest spring tide of','The lowest spring tide o',0,25,'Invented translation.',0,'wording_differs','[]',5,0,NULL,NULL);
INSERT INTO findings (rowid,id,analysis_id,part,position,post_id,quote,reader_quote,quote_start,quote_end,translation,verified,unverified_reason,values_json,number,excluded,excluded_at,excluded_reason) VALUES (21,21,'ana_mx8tbgg0fv9drsh6',1,500005,24,'Forwarded from a neighbour','Forwarded from a neighbo',0,26,'Invented translation.',0,'wording_differs','[]',6,0,NULL,NULL);
INSERT INTO findings (rowid,id,analysis_id,part,position,post_id,quote,reader_quote,quote_start,quote_end,translation,verified,unverified_reason,values_json,number,excluded,excluded_at,excluded_reason) VALUES (22,22,'ana_mx8tbgg0fv9drsh6',1,600006,20,'Gelgit sırasında dalgakı',NULL,NULL,NULL,'Invented translation.',0,'not_in_post','[]',7,0,NULL,NULL);
INSERT INTO findings (rowid,id,analysis_id,part,position,post_id,quote,reader_quote,quote_start,quote_end,translation,verified,unverified_reason,values_json,number,excluded,excluded_at,excluded_reason) VALUES (23,23,'ana_mx8tbgg0fv9drsh6',1,700007,19,'Під час відпливу біля хв',NULL,NULL,NULL,'Invented translation.',0,'not_in_post','[]',8,0,NULL,NULL);
INSERT INTO findings (rowid,id,analysis_id,part,position,post_id,quote,reader_quote,quote_start,quote_end,translation,verified,unverified_reason,values_json,number,excluded,excluded_at,excluded_reason) VALUES (24,24,'ana_mx8tbgg0fv9drsh6',1,800008,18,'كشف الباحثون عن نوع من','كشف الباحثون عن نوع من ق',0,22,'Invented translation.',0,'wording_differs','[]',9,0,NULL,NULL);
INSERT INTO findings (rowid,id,analysis_id,part,position,post_id,quote,reader_quote,quote_start,quote_end,translation,verified,unverified_reason,values_json,number,excluded,excluded_at,excluded_reason) VALUES (25,25,'ana_mx8tbgg0fv9drsh6',1,900009,17,'Un informe explica por','Un informe explica por q',0,22,'Invented translation.',0,'wording_differs','[]',10,0,NULL,NULL);
INSERT INTO findings (rowid,id,analysis_id,part,position,post_id,quote,reader_quote,quote_start,quote_end,translation,verified,unverified_reason,values_json,number,excluded,excluded_at,excluded_reason) VALUES (26,26,'ana_mx8tbgg0fv9drsh6',1,1000010,16,'Морской еж вернулся в бу',NULL,NULL,NULL,'Invented translation.',0,'not_in_post','[]',11,0,NULL,NULL);
INSERT INTO findings (rowid,id,analysis_id,part,position,post_id,quote,reader_quote,quote_start,quote_end,translation,verified,unverified_reason,values_json,number,excluded,excluded_at,excluded_reason) VALUES (27,27,'ana_mx8tbgg0fv9drsh6',1,1100011,15,'پژوهشگران می‌گویند شمار',NULL,0,23,'Invented translation.',1,NULL,'[]',12,0,NULL,NULL);
INSERT INTO findings (rowid,id,analysis_id,part,position,post_id,quote,reader_quote,quote_start,quote_end,translation,verified,unverified_reason,values_json,number,excluded,excluded_at,excluded_reason) VALUES (28,28,'ana_mx8tbgg0fv9drsh6',1,1200012,14,'Our count of limpets on',NULL,0,23,'Invented translation.',1,NULL,'[]',13,0,NULL,NULL);
INSERT INTO findings (rowid,id,analysis_id,part,position,post_id,quote,reader_quote,quote_start,quote_end,translation,verified,unverified_reason,values_json,number,excluded,excluded_at,excluded_reason) VALUES (29,29,'ana_mx8tbgg0fv9drsh6',1,1300013,31,'Bu yıl kıyıdaki deniz ke',NULL,NULL,NULL,'Invented translation.',0,'not_in_post','[]',14,0,NULL,NULL);
INSERT INTO findings (rowid,id,analysis_id,part,position,post_id,quote,reader_quote,quote_start,quote_end,translation,verified,unverified_reason,values_json,number,excluded,excluded_at,excluded_reason) VALUES (30,30,'ana_mx8tbgg0fv9drsh6',1,1400014,30,'Волонтери рахують молюсків','Волонтери рахують молюск',0,26,'Invented translation.',0,'wording_differs','[]',15,0,NULL,NULL);
INSERT INTO findings (rowid,id,analysis_id,part,position,post_id,quote,reader_quote,quote_start,quote_end,translation,verified,unverified_reason,values_json,number,excluded,excluded_at,excluded_reason) VALUES (31,31,'ana_mxd5s680tulahqjk',1,0,4,'La marea bajó más de lo',NULL,0,23,'Invented translation.',1,NULL,'[]',1,0,NULL,NULL);
INSERT INTO prompts (rowid,id,name,name_key,values_json,created_at,updated_at,copied_from,copied_wording) VALUES (1,'prm_mxd1huo0pgse2clj','What was uncovered','what was uncovered','{"question":"What did the water uncover?","columns":[{"name":"Topic","description":"what it is about","type":"text","values":[]}]}','2026-12-07T09:00:00.000Z','2026-12-07T09:00:00.000Z',NULL,NULL);
INSERT INTO trials (rowid,id,selection_id,run_id,draw,selection_posts,snapshot,parts_json,created_at) VALUES (1,'try_mxa6m5c0oj9mycqq','sel_mx7bqg00rz6gx15d','run_mxa6m5c095ou9vr8',1,15,'{"version":3,"kind":"question","question":{"origin":"recorded","recorded":"Which pools are named?"},"instructions":{"origin":"recorded","recorded":"You read posts from Telegram channels for a researcher and note what they say about one question.\nNote every statement in the posts that answers the question or bears on it, and nothing else.\nA statement belongs to the post it is in. Do not add what you know from elsewhere, and do not guess.\nTake names and roles only from the post, never complete them.\nNote what is said, not what could be concluded from it."},"columns":{"origin":"recorded","recorded":[{"name":"Topic","description":"what it is about","type":"text","values":[]}]},"language":{"origin":"recorded","recorded":"English"},"reasoningEffort":{"origin":"recorded","recorded":"low"},"temperature":{"origin":"recorded","recorded":0.1},"models":{"reader":{"origin":"recorded","recorded":"invented/reader"},"reconciler":{"origin":"recorded","recorded":"invented/reconciler"}},"limits":{"partChars":{"origin":"recorded","recorded":12000},"partPosts":{"origin":"recorded","recorded":100}},"wording":{"origin":"recorded","recorded":3},"reconciler":{"instructions":{"origin":"recorded","recorded":"You write the answer to a researcher’s question from findings that readers took from Telegram posts.\nAnswer the question first, then what else the findings show about it. Be short and plain.\nSay who says what. A claim that only some channels make is theirs, not a fact.\nDo not add what you know from elsewhere, and do not guess."},"ownModel":{"origin":"recorded","recorded":false},"temperature":{"origin":"recorded","recorded":0.2},"reasoningEffort":{"origin":"recorded","recorded":"low"},"inputChars":{"origin":"recorded","recorded":60000},"maxTokens":{"origin":"recorded","recorded":16000},"nearDistance":{"origin":"recorded","recorded":14},"wording":{"origin":"recorded","recorded":2}}}','[{"posts":[5,4,3,2,1,24,20,19,18,17,16,15,14,31,30],"state":"read","error":null,"rows":[{"postId":5,"quote":"سجل مقياس المد في الميناء","readerQuote":"سجل مقياس المد في المينا","quoteStart":0,"quoteEnd":25,"translation":"Invented translation.","verified":false,"reason":"wording_differs","values":[{"value":"shore"}],"position":0},{"postId":4,"quote":"La marea bajó más de lo","readerQuote":null,"quoteStart":0,"quoteEnd":23,"translation":"Invented translation.","verified":true,"reason":null,"values":[{"value":"shore"}],"position":100001},{"postId":3,"quote":"Во время отлива на камнях","readerQuote":"Во время отлива на камня","quoteStart":0,"quoteEnd":25,"translation":"Invented translation.","verified":false,"reason":"wording_differs","values":[{"value":"shore"}],"position":200002},{"postId":2,"quote":"امروز آب دریا به پایین‌ت","readerQuote":null,"quoteStart":null,"quoteEnd":null,"translation":"Invented translation.","verified":false,"reason":"not_in_post","values":[{"value":"shore"}],"position":300003},{"postId":1,"quote":"The lowest spring tide of","readerQuote":"The lowest spring tide o","quoteStart":0,"quoteEnd":25,"translation":"Invented translation.","verified":false,"reason":"wording_differs","values":[{"value":"shore"}],"position":400004},{"postId":24,"quote":"Forwarded from a neighbour","readerQuote":"Forwarded from a neighbo","quoteStart":0,"quoteEnd":26,"translation":"Invented translation.","verified":false,"reason":"wording_differs","values":[{"value":"shore"}],"position":500005},{"postId":20,"quote":"Gelgit sırasında dalgakı","readerQuote":null,"quoteStart":null,"quoteEnd":null,"translation":"Invented translation.","verified":false,"reason":"not_in_post","values":[{"value":"shore"}],"position":600006},{"postId":19,"quote":"Під час відпливу біля хв","readerQuote":null,"quoteStart":null,"quoteEnd":null,"translation":"Invented translation.","verified":false,"reason":"not_in_post","values":[{"value":"shore"}],"position":700007},{"postId":18,"quote":"كشف الباحثون عن نوع من","readerQuote":"كشف الباحثون عن نوع من ق","quoteStart":0,"quoteEnd":22,"translation":"Invented translation.","verified":false,"reason":"wording_differs","values":[{"value":"shore"}],"position":800008},{"postId":17,"quote":"Un informe explica por","readerQuote":"Un informe explica por q","quoteStart":0,"quoteEnd":22,"translation":"Invented translation.","verified":false,"reason":"wording_differs","values":[{"value":"shore"}],"position":900009},{"postId":16,"quote":"Морской еж вернулся в бу","readerQuote":null,"quoteStart":null,"quoteEnd":null,"translation":"Invented translation.","verified":false,"reason":"not_in_post","values":[{"value":"shore"}],"position":1000010},{"postId":15,"quote":"پژوهشگران می‌گویند شمار","readerQuote":null,"quoteStart":0,"quoteEnd":23,"translation":"Invented translation.","verified":true,"reason":null,"values":[{"value":"shore"}],"position":1100011},{"postId":14,"quote":"Our count of limpets on","readerQuote":null,"quoteStart":0,"quoteEnd":23,"translation":"Invented translation.","verified":true,"reason":null,"values":[{"value":"shore"}],"position":1200012},{"postId":31,"quote":"Bu yıl kıyıdaki deniz ke","readerQuote":null,"quoteStart":null,"quoteEnd":null,"translation":"Invented translation.","verified":false,"reason":"not_in_post","values":[{"value":"shore"}],"position":1300013},{"postId":30,"quote":"Волонтери рахують молюсків","readerQuote":"Волонтери рахують молюск","quoteStart":0,"quoteEnd":26,"translation":"Invented translation.","verified":false,"reason":"wording_differs","values":[{"value":"shore"}],"position":1400014}]}]','2026-12-05T09:00:00.000Z');
ALTER TABLE run_posts ADD COLUMN prefilter GENERATED ALWAYS AS (json_extract('{}', 'This database was made or converted by Digestgram 0.4.0 or newer. Start that version. To go back after a conversion, move this database into another folder, together with its -wal and -shm files, and copy the *.backup.sqlite file to where the database was.')) VIRTUAL;
DELETE FROM sqlite_sequence;
INSERT INTO sqlite_sequence (name,seq) VALUES ('run_events',92);
COMMIT;
PRAGMA user_version = 3;
