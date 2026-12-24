-- Made by scripts/make-frozen-db.ts with the code of v0.3.1. Invented data only. Frozen.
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
    );
CREATE TABLE runs (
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
CREATE INDEX runs_project_idx ON runs(project_id, created_at DESC);
CREATE TABLE run_channels (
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
CREATE TABLE run_edges (
      run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
      from_tg_id TEXT NOT NULL,
      to_tg_id TEXT NOT NULL,
      PRIMARY KEY (run_id, from_tg_id, to_tg_id)
    );
CREATE TABLE run_posts (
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
CREATE INDEX run_posts_run_idx ON run_posts(run_id, prefilter);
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
    );
CREATE INDEX digests_project_idx ON digests(project_id, created_at DESC);
INSERT INTO settings (rowid,key,value) VALUES (1,'config:llm.reasoningEffort','medium');
INSERT INTO settings (rowid,key,value) VALUES (2,'secret:telegram.apiId','1234567');
INSERT INTO settings (rowid,key,value) VALUES (3,'secret:telegram.apiHash','0123456789abcdef0123456789abcdef');
INSERT INTO settings (rowid,key,value) VALUES (4,'secret:telegram.phone','+00000000000');
INSERT INTO settings (rowid,key,value) VALUES (5,'secret:llm.apiKey','invented-openrouter-key-0000');
INSERT INTO projects (rowid,id,name,brief_json,seeds_json,settings_json,created_at,updated_at) VALUES (2,'prj_m8zmznk0hulycy7e','Rock pools','{"description":"Channels of people who watch rock pools","answers":[{"questionId":"q1","question":"Which coast?","answer":"Any"}],"keywords":["rock pool","tide"],"topicStatement":"Life in rock pools","exclusions":["memes"]}','[{"tgId":"-1009000001","username":"invented_seed","title":"Rock pools seed","participants":1200}]','{"depth":2,"lookbackHours":168,"postsPerChannel":100,"maxChannelsTotal":40,"maxSimilarPerChannel":10,"language":"en"}','2025-04-02T08:00:00.000Z','2025-04-02T08:00:00.000Z');
INSERT INTO projects (rowid,id,name,brief_json,seeds_json,settings_json,created_at,updated_at) VALUES (3,'prj_m912fi80qju3nbbz','Allotment gardens','{"description":"Channels about allotments","answers":[{"questionId":"q1","question":"Which plants?","answer":"Beans","round":1,"how":"own","target":"brief.coverage"}],"keywords":["allotment"],"topicStatement":"Growing food on allotments","coverage":["Sowing","Pests"],"sections":["Sowing","Pests","Harvest"],"filterRules":["Drop posts that sell something"],"sourceNote":"Hobby gardeners.","roundNotes":["Asked about plants"]}','[{"tgId":"-1009000001","username":"invented_seed","title":"Allotment gardens seed","participants":1200}]','{"depth":2,"lookbackHours":168,"postsPerChannel":100,"maxChannelsTotal":40,"maxSimilarPerChannel":10,"language":"","reasoningEffort":"high"}','2025-04-03T08:00:00.000Z','2025-04-03T08:00:00.000Z');
INSERT INTO projects (rowid,id,name,brief_json,seeds_json,settings_json,created_at,updated_at) VALUES (4,'prj_m912fi807io72a3e','Night trains','{"description":"Sleeper services","answers":[],"keywords":[],"topicStatement":"Night trains","exclusions":[]}','[{"tgId":"-1009000001","username":"invented_seed","title":"Night trains seed","participants":1200}]','{"depth":2,"lookbackHours":168,"postsPerChannel":100,"maxChannelsTotal":40,"maxSimilarPerChannel":10,"language":"en"}','2025-04-03T08:00:00.000Z','2025-04-03T08:00:00.000Z');
INSERT INTO projects (rowid,id,name,brief_json,seeds_json,settings_json,created_at,updated_at) VALUES (5,'prj_m92hvcw0d2zugoll','Harbour walls','{"description":"Who lives on harbour walls","answers":[],"keywords":[],"topicStatement":"Mussels on harbour walls","coverage":["Mussels"],"filterRules":["Drop posts about boats"]}','[{"tgId":"-1009000002","username":"invented_quay","title":"Another seed","participants":null}]','{"depth":1,"lookbackHours":24,"postsPerChannel":100,"maxChannelsTotal":40,"maxSimilarPerChannel":10,"language":"de"}','2025-04-04T08:00:00.000Z','2025-04-20T08:00:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (2,'run_m9b4nmo0hpqqthgr','prj_m8zmznk0hulycy7e','done','done','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-10T09:00:00.000Z","finishedAt":"2025-04-10T09:05:12.000Z","durationMs":312000,"llmFilterUsed":true,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}',NULL,'dig_m9b50hmo4z68okn1','2025-04-10T09:00:00.000Z','2025-04-10T09:10:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (3,'run_m9dzjc00ilk07dsz','prj_m8zmznk0hulycy7e','done','done','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-12T09:00:00.000Z","finishedAt":"2025-04-12T09:05:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"}}',NULL,'dig_m9dzw6yojekkw62g','2025-04-12T09:00:00.000Z','2025-04-12T09:10:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (4,'run_m9dzjc00bwgjx7p6','prj_m8zmznk0hulycy7e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-12T09:00:00.000Z","finishedAt":"2025-04-12T09:05:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','The writer model is down.',NULL,'2025-04-12T09:00:00.000Z','2025-04-12T09:00:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (5,'run_m9guf1c03let8c7r','prj_m8zmznk0hulycy7e','done','done','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-14T09:00:00.000Z","finishedAt":"2025-04-14T09:05:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"}}',NULL,'dig_m9gurwaoyynk7tj8','2025-04-14T09:00:00.000Z','2025-04-14T09:10:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (6,'run_m9i9uw000ushe1z8','prj_m912fi80qju3nbbz','cancelled','cancelled','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-15T09:00:00.000Z","finishedAt":"2025-04-15T09:05:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}',NULL,NULL,'2025-04-15T09:00:00.000Z','2025-04-15T09:00:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (7,'run_m9jpaqo0q52b36po','prj_m912fi80qju3nbbz','running','llm_filter','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-16T09:00:00.000Z","finishedAt":null,"durationMs":null,"llmFilterUsed":true,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":48}',NULL,NULL,'2025-04-16T09:00:00.000Z','2025-04-16T09:00:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (8,'run_m9l4qlc0g6gkw3mg','prj_m912fi80qju3nbbz','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-17T09:00:00.000Z","finishedAt":"2025-04-17T09:05:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','None of the seed channels could be resolved.',NULL,'2025-04-17T09:00:00.000Z','2025-04-17T09:00:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (9,'run_m93g5xc099n0ygfl','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:00:00.000Z","finishedAt":"2025-04-05T00:05:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 0',NULL,'2025-04-05T00:00:00.000Z','2025-04-05T00:00:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (10,'run_m93gmn6oseg3mxeo','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:13:00.000Z","finishedAt":"2025-04-05T00:18:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 1',NULL,'2025-04-05T00:13:00.000Z','2025-04-05T00:13:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (11,'run_m93h4nc07r7qh7c8','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:27:00.000Z","finishedAt":"2025-04-05T00:32:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 2',NULL,'2025-04-05T00:27:00.000Z','2025-04-05T00:27:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (12,'run_m93gexeood7xvpbc','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:07:00.000Z","finishedAt":"2025-04-05T00:12:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 3',NULL,'2025-04-05T00:07:00.000Z','2025-04-05T00:07:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (13,'run_m93gvn9c2yxj17i1','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:20:00.000Z","finishedAt":"2025-04-05T00:25:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 4',NULL,'2025-04-05T00:20:00.000Z','2025-04-05T00:20:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (14,'run_m93g77mos3ca51te','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:01:00.000Z","finishedAt":"2025-04-05T00:06:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 5',NULL,'2025-04-05T00:01:00.000Z','2025-04-05T00:01:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (15,'run_m93gnxhck0zwi8ip','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:14:00.000Z","finishedAt":"2025-04-05T00:19:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 6',NULL,'2025-04-05T00:14:00.000Z','2025-04-05T00:14:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (16,'run_m93h4nc0d8v7t4m3','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:27:00.000Z","finishedAt":"2025-04-05T00:32:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 7',NULL,'2025-04-05T00:27:00.000Z','2025-04-05T00:27:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (17,'run_m93gg7pcgljjxbw1','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:08:00.000Z","finishedAt":"2025-04-05T00:13:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 8',NULL,'2025-04-05T00:08:00.000Z','2025-04-05T00:08:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (18,'run_m93gwxk06diavh76','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:21:00.000Z","finishedAt":"2025-04-05T00:26:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 9',NULL,'2025-04-05T00:21:00.000Z','2025-04-05T00:21:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (19,'run_m93g77moaviumpye','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:01:00.000Z","finishedAt":"2025-04-05T00:06:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 10',NULL,'2025-04-05T00:01:00.000Z','2025-04-05T00:01:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (20,'run_m93gp7s0qtds9uhv','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:15:00.000Z","finishedAt":"2025-04-05T00:20:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 11',NULL,'2025-04-05T00:15:00.000Z','2025-04-05T00:15:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (21,'run_m93h5xmosf93hx6q','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:28:00.000Z","finishedAt":"2025-04-05T00:33:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 12',NULL,'2025-04-05T00:28:00.000Z','2025-04-05T00:28:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (22,'run_m93gg7pc7r09xfut','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:08:00.000Z","finishedAt":"2025-04-05T00:13:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 13',NULL,'2025-04-05T00:08:00.000Z','2025-04-05T00:08:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (23,'run_m93gy7uoyit1vl8w','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:22:00.000Z","finishedAt":"2025-04-05T00:27:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 14',NULL,'2025-04-05T00:22:00.000Z','2025-04-05T00:22:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (24,'run_m93g8hxcrkvgvcg7','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:02:00.000Z","finishedAt":"2025-04-05T00:07:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 15',NULL,'2025-04-05T00:02:00.000Z','2025-04-05T00:02:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (25,'run_m93gp7s0qb1hhge8','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:15:00.000Z","finishedAt":"2025-04-05T00:20:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 16',NULL,'2025-04-05T00:15:00.000Z','2025-04-05T00:15:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (26,'run_m93h77xcmt30pl31','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:29:00.000Z","finishedAt":"2025-04-05T00:34:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 17',NULL,'2025-04-05T00:29:00.000Z','2025-04-05T00:29:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (27,'run_m93ghi007g1axb2a','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:09:00.000Z","finishedAt":"2025-04-05T00:14:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 18',NULL,'2025-04-05T00:09:00.000Z','2025-04-05T00:09:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (28,'run_m93gy7uobbryoys4','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:22:00.000Z","finishedAt":"2025-04-05T00:27:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 19',NULL,'2025-04-05T00:22:00.000Z','2025-04-05T00:22:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (29,'run_m93g9s8040fu8x3y','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:03:00.000Z","finishedAt":"2025-04-05T00:08:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 20',NULL,'2025-04-05T00:03:00.000Z','2025-04-05T00:03:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (30,'run_m93gqi2otzixwr68','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:16:00.000Z","finishedAt":"2025-04-05T00:21:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 21',NULL,'2025-04-05T00:16:00.000Z','2025-04-05T00:16:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (31,'run_m93h77xc6nhj6xgf','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:29:00.000Z","finishedAt":"2025-04-05T00:34:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 22',NULL,'2025-04-05T00:29:00.000Z','2025-04-05T00:29:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (32,'run_m93gisaoyuh9bik0','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:10:00.000Z","finishedAt":"2025-04-05T00:15:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 23',NULL,'2025-04-05T00:10:00.000Z','2025-04-05T00:10:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (33,'run_m93gzi5cinqn2dfz','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:23:00.000Z","finishedAt":"2025-04-05T00:28:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 24',NULL,'2025-04-05T00:23:00.000Z','2025-04-05T00:23:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (34,'run_m93g9s80q2hnvpel','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:03:00.000Z","finishedAt":"2025-04-05T00:08:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 25',NULL,'2025-04-05T00:03:00.000Z','2025-04-05T00:03:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (35,'run_m93grsdc5m2ym6fc','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:17:00.000Z","finishedAt":"2025-04-05T00:22:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 26',NULL,'2025-04-05T00:17:00.000Z','2025-04-05T00:17:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (36,'run_m93h8i80s916fads','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:30:00.000Z","finishedAt":"2025-04-05T00:35:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 27',NULL,'2025-04-05T00:30:00.000Z','2025-04-05T00:30:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (37,'run_m93gisaojn4s0gta','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:10:00.000Z","finishedAt":"2025-04-05T00:15:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 28',NULL,'2025-04-05T00:10:00.000Z','2025-04-05T00:10:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (38,'run_m93h0sg0yrsxnakj','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:24:00.000Z","finishedAt":"2025-04-05T00:29:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 29',NULL,'2025-04-05T00:24:00.000Z','2025-04-05T00:24:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (39,'run_m93gb2iouyb01u7a','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:04:00.000Z","finishedAt":"2025-04-05T00:09:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 30',NULL,'2025-04-05T00:04:00.000Z','2025-04-05T00:04:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (40,'run_m93grsdcl1clbcey','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:17:00.000Z","finishedAt":"2025-04-05T00:22:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 31',NULL,'2025-04-05T00:17:00.000Z','2025-04-05T00:17:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (41,'run_m93h9siocv80txcr','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:31:00.000Z","finishedAt":"2025-04-05T00:36:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 32',NULL,'2025-04-05T00:31:00.000Z','2025-04-05T00:31:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (42,'run_m93gk2lc9iu9tdw8','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:11:00.000Z","finishedAt":"2025-04-05T00:16:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 33',NULL,'2025-04-05T00:11:00.000Z','2025-04-05T00:11:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (43,'run_m93h0sg0i1fzjr7b','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:24:00.000Z","finishedAt":"2025-04-05T00:29:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 34',NULL,'2025-04-05T00:24:00.000Z','2025-04-05T00:24:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (44,'run_m93gcctcabyfnv5j','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:05:00.000Z","finishedAt":"2025-04-05T00:10:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 35',NULL,'2025-04-05T00:05:00.000Z','2025-04-05T00:05:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (45,'run_m93gt2o0y1nibm1u','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:18:00.000Z","finishedAt":"2025-04-05T00:23:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 36',NULL,'2025-04-05T00:18:00.000Z','2025-04-05T00:18:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (46,'run_m93h9siouh813c8d','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:31:00.000Z","finishedAt":"2025-04-05T00:36:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 37',NULL,'2025-04-05T00:31:00.000Z','2025-04-05T00:31:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (47,'run_m93glcw0bqkd86pz','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:12:00.000Z","finishedAt":"2025-04-05T00:17:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 38',NULL,'2025-04-05T00:12:00.000Z','2025-04-05T00:12:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (48,'run_m93h22qoxzvry2ok','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:25:00.000Z","finishedAt":"2025-04-05T00:30:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 39',NULL,'2025-04-05T00:25:00.000Z','2025-04-05T00:25:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (49,'run_m93gcctcwokejpn2','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:05:00.000Z","finishedAt":"2025-04-05T00:10:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 40',NULL,'2025-04-05T00:05:00.000Z','2025-04-05T00:05:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (50,'run_m93gucyokn1b3rf6','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:19:00.000Z","finishedAt":"2025-04-05T00:24:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 41',NULL,'2025-04-05T00:19:00.000Z','2025-04-05T00:19:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (51,'run_m93hb2tc8jfzaued','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:32:00.000Z","finishedAt":"2025-04-05T00:37:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 42',NULL,'2025-04-05T00:32:00.000Z','2025-04-05T00:32:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (52,'run_m93glcw03kqswwbv','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:12:00.000Z","finishedAt":"2025-04-05T00:17:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 43',NULL,'2025-04-05T00:12:00.000Z','2025-04-05T00:12:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (53,'run_m93h3d1c8jbbz3m3','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:26:00.000Z","finishedAt":"2025-04-05T00:31:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 44',NULL,'2025-04-05T00:26:00.000Z','2025-04-05T00:26:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (54,'run_m93gdn40aghks911','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:06:00.000Z","finishedAt":"2025-04-05T00:11:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 45',NULL,'2025-04-05T00:06:00.000Z','2025-04-05T00:06:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (55,'run_m93gucyoqgs5f8bg','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:19:00.000Z","finishedAt":"2025-04-05T00:24:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 46',NULL,'2025-04-05T00:19:00.000Z','2025-04-05T00:19:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (56,'run_m93hcd40ga2tzzxw','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:33:00.000Z","finishedAt":"2025-04-05T00:38:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 47',NULL,'2025-04-05T00:33:00.000Z','2025-04-05T00:33:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (57,'run_m93gmn6o653ar3dq','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:13:00.000Z","finishedAt":"2025-04-05T00:18:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 48',NULL,'2025-04-05T00:13:00.000Z','2025-04-05T00:13:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (58,'run_m93h3d1ct62krnzx','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:26:00.000Z","finishedAt":"2025-04-05T00:31:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 49',NULL,'2025-04-05T00:26:00.000Z','2025-04-05T00:26:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (59,'run_m93gexeo458uhfho','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:07:00.000Z","finishedAt":"2025-04-05T00:12:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 50',NULL,'2025-04-05T00:07:00.000Z','2025-04-05T00:07:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (60,'run_m93gvn9cttaxaehd','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:20:00.000Z","finishedAt":"2025-04-05T00:25:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 51',NULL,'2025-04-05T00:20:00.000Z','2025-04-05T00:20:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (61,'run_m93g5xc0evgzrmhr','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:00:00.000Z","finishedAt":"2025-04-05T00:05:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 52',NULL,'2025-04-05T00:00:00.000Z','2025-04-05T00:00:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (62,'run_m93gnxhc9mymg67c','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:14:00.000Z","finishedAt":"2025-04-05T00:19:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 53',NULL,'2025-04-05T00:14:00.000Z','2025-04-05T00:14:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (63,'run_m93h4nc0zjf0ql90','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:27:00.000Z","finishedAt":"2025-04-05T00:32:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 54',NULL,'2025-04-05T00:27:00.000Z','2025-04-05T00:27:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (64,'run_m93gexeocteclmgr','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:07:00.000Z","finishedAt":"2025-04-05T00:12:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 55',NULL,'2025-04-05T00:07:00.000Z','2025-04-05T00:07:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (65,'run_m93gwxk0bgdde1md','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:21:00.000Z","finishedAt":"2025-04-05T00:26:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 56',NULL,'2025-04-05T00:21:00.000Z','2025-04-05T00:21:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (66,'run_m93g77mo8twzfibo','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:01:00.000Z","finishedAt":"2025-04-05T00:06:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 57',NULL,'2025-04-05T00:01:00.000Z','2025-04-05T00:01:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (67,'run_m93gnxhc5i7j6hzg','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:14:00.000Z","finishedAt":"2025-04-05T00:19:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 58',NULL,'2025-04-05T00:14:00.000Z','2025-04-05T00:14:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (68,'run_m93h5xmoj2fa92f1','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:28:00.000Z","finishedAt":"2025-04-05T00:33:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 59',NULL,'2025-04-05T00:28:00.000Z','2025-04-05T00:28:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (69,'run_m93gg7pco0qrsqiv','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:08:00.000Z","finishedAt":"2025-04-05T00:13:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 60',NULL,'2025-04-05T00:08:00.000Z','2025-04-05T00:08:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (70,'run_m93gwxk0d5qvul2d','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:21:00.000Z","finishedAt":"2025-04-05T00:26:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 61',NULL,'2025-04-05T00:21:00.000Z','2025-04-05T00:21:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (71,'run_m93g8hxc8nnhnkes','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:02:00.000Z","finishedAt":"2025-04-05T00:07:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 62',NULL,'2025-04-05T00:02:00.000Z','2025-04-05T00:02:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (72,'run_m93gp7s0uqd5yd0p','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:15:00.000Z","finishedAt":"2025-04-05T00:20:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 63',NULL,'2025-04-05T00:15:00.000Z','2025-04-05T00:15:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (73,'run_m93h5xmouqy8z870','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:28:00.000Z","finishedAt":"2025-04-05T00:33:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 64',NULL,'2025-04-05T00:28:00.000Z','2025-04-05T00:28:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (74,'run_m93ghi00o1o33wwz','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:09:00.000Z","finishedAt":"2025-04-05T00:14:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 65',NULL,'2025-04-05T00:09:00.000Z','2025-04-05T00:09:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (75,'run_m93gy7uotzfodau3','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:22:00.000Z","finishedAt":"2025-04-05T00:27:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 66',NULL,'2025-04-05T00:22:00.000Z','2025-04-05T00:22:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (76,'run_m93g8hxct1k7c55d','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:02:00.000Z","finishedAt":"2025-04-05T00:07:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 67',NULL,'2025-04-05T00:02:00.000Z','2025-04-05T00:02:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (77,'run_m93gqi2o4dhgnj3d','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:16:00.000Z","finishedAt":"2025-04-05T00:21:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 68',NULL,'2025-04-05T00:16:00.000Z','2025-04-05T00:16:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (78,'run_m93h77xcplx2e4wv','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:29:00.000Z","finishedAt":"2025-04-05T00:34:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 69',NULL,'2025-04-05T00:29:00.000Z','2025-04-05T00:29:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (79,'run_m93ghi00woii7kl5','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:09:00.000Z","finishedAt":"2025-04-05T00:14:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 70',NULL,'2025-04-05T00:09:00.000Z','2025-04-05T00:09:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (80,'run_m93gzi5clxqkkfep','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:23:00.000Z","finishedAt":"2025-04-05T00:28:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 71',NULL,'2025-04-05T00:23:00.000Z','2025-04-05T00:23:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (81,'run_m93g9s80p3fg4tvf','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:03:00.000Z","finishedAt":"2025-04-05T00:08:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 72',NULL,'2025-04-05T00:03:00.000Z','2025-04-05T00:03:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (82,'run_m93gqi2o8ytxrzmr','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:16:00.000Z","finishedAt":"2025-04-05T00:21:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 73',NULL,'2025-04-05T00:16:00.000Z','2025-04-05T00:16:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (83,'run_m93h8i808d1o0x0h','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:30:00.000Z","finishedAt":"2025-04-05T00:35:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 74',NULL,'2025-04-05T00:30:00.000Z','2025-04-05T00:30:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (84,'run_m93gisaotapkv019','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:10:00.000Z","finishedAt":"2025-04-05T00:15:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 75',NULL,'2025-04-05T00:10:00.000Z','2025-04-05T00:10:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (85,'run_m93gzi5cwci1ad8q','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:23:00.000Z","finishedAt":"2025-04-05T00:28:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 76',NULL,'2025-04-05T00:23:00.000Z','2025-04-05T00:23:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (86,'run_m93gb2io63g2x3cu','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:04:00.000Z","finishedAt":"2025-04-05T00:09:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 77',NULL,'2025-04-05T00:04:00.000Z','2025-04-05T00:04:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (87,'run_m93grsdcjji51ps0','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:17:00.000Z","finishedAt":"2025-04-05T00:22:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 78',NULL,'2025-04-05T00:17:00.000Z','2025-04-05T00:17:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (88,'run_m93h8i80t0hnhv37','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:30:00.000Z","finishedAt":"2025-04-05T00:35:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 79',NULL,'2025-04-05T00:30:00.000Z','2025-04-05T00:30:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (89,'run_m93gk2lc8hrb5hsx','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:11:00.000Z","finishedAt":"2025-04-05T00:16:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 80',NULL,'2025-04-05T00:11:00.000Z','2025-04-05T00:11:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (90,'run_m93h0sg0btmvicm8','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:24:00.000Z","finishedAt":"2025-04-05T00:29:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 81',NULL,'2025-04-05T00:24:00.000Z','2025-04-05T00:24:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (91,'run_m93gb2io9zju23ij','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:04:00.000Z","finishedAt":"2025-04-05T00:09:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 82',NULL,'2025-04-05T00:04:00.000Z','2025-04-05T00:04:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (92,'run_m93gt2o0vwwo6avt','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:18:00.000Z","finishedAt":"2025-04-05T00:23:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 83',NULL,'2025-04-05T00:18:00.000Z','2025-04-05T00:18:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (93,'run_m93h9siodfyh2h59','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:31:00.000Z","finishedAt":"2025-04-05T00:36:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 84',NULL,'2025-04-05T00:31:00.000Z','2025-04-05T00:31:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (94,'run_m93gk2lcjy0h90bq','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:11:00.000Z","finishedAt":"2025-04-05T00:16:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 85',NULL,'2025-04-05T00:11:00.000Z','2025-04-05T00:11:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (95,'run_m93h22qo84hlzbss','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:25:00.000Z","finishedAt":"2025-04-05T00:30:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 86',NULL,'2025-04-05T00:25:00.000Z','2025-04-05T00:25:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (96,'run_m93gcctc3dco3rqe','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:05:00.000Z","finishedAt":"2025-04-05T00:10:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 87',NULL,'2025-04-05T00:05:00.000Z','2025-04-05T00:05:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (97,'run_m93gt2o0w3500mba','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:18:00.000Z","finishedAt":"2025-04-05T00:23:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 88',NULL,'2025-04-05T00:18:00.000Z','2025-04-05T00:18:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (98,'run_m93hb2tcgtx5g73j','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:32:00.000Z","finishedAt":"2025-04-05T00:37:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 89',NULL,'2025-04-05T00:32:00.000Z','2025-04-05T00:32:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (99,'run_m93glcw07qe3i0bi','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:12:00.000Z","finishedAt":"2025-04-05T00:17:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 90',NULL,'2025-04-05T00:12:00.000Z','2025-04-05T00:12:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (100,'run_m93h22qo0gf4b5zf','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:25:00.000Z","finishedAt":"2025-04-05T00:30:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 91',NULL,'2025-04-05T00:25:00.000Z','2025-04-05T00:25:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (101,'run_m93gdn40kxgbvhkr','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:06:00.000Z","finishedAt":"2025-04-05T00:11:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 92',NULL,'2025-04-05T00:06:00.000Z','2025-04-05T00:06:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (102,'run_m93gucyo8n1oetvw','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:19:00.000Z","finishedAt":"2025-04-05T00:24:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 93',NULL,'2025-04-05T00:19:00.000Z','2025-04-05T00:19:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (103,'run_m93hb2tcab3s5arw','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:32:00.000Z","finishedAt":"2025-04-05T00:37:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 94',NULL,'2025-04-05T00:32:00.000Z','2025-04-05T00:32:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (104,'run_m93gmn6o8by6tt3f','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:13:00.000Z","finishedAt":"2025-04-05T00:18:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 95',NULL,'2025-04-05T00:13:00.000Z','2025-04-05T00:13:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (105,'run_m93h3d1cywl5xmeq','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:26:00.000Z","finishedAt":"2025-04-05T00:31:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 96',NULL,'2025-04-05T00:26:00.000Z','2025-04-05T00:26:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (106,'run_m93gdn401v2lhimn','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:06:00.000Z","finishedAt":"2025-04-05T00:11:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 97',NULL,'2025-04-05T00:06:00.000Z','2025-04-05T00:06:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (107,'run_m93gvn9c6f0hk4bl','prj_m912fi807io72a3e','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-05T00:20:00.000Z","finishedAt":"2025-04-05T00:25:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','Invented failure 98',NULL,'2025-04-05T00:20:00.000Z','2025-04-05T00:20:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (108,'run_m9nzmao0rurub960','prj_m92hvcw0d2zugoll','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-19T09:00:00.000Z","finishedAt":"2025-04-19T09:05:12.000Z","durationMs":312000,"llmFilterUsed":true,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"}}','The writer model gave no digest.',NULL,'2025-04-19T09:00:00.000Z','2025-04-19T09:00:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (109,'run_m9o1rgg05kvfmuhz','prj_m92hvcw0d2zugoll','failed','failed','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-19T10:00:00.000Z","finishedAt":"2025-04-19T10:05:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":168}','No posts survived filtering.',NULL,'2025-04-19T10:00:00.000Z','2025-04-19T10:00:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (110,'run_m9qui000f8i4uoc0','prj_m92hvcw0d2zugoll','done','done','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-21T09:00:00.000Z","finishedAt":"2025-04-21T09:05:12.000Z","durationMs":312000,"llmFilterUsed":true,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":24}',NULL,'dig_m9quuuyoaulxy8rv','2025-04-21T09:00:00.000Z','2025-04-21T09:10:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (111,'run_m9s9xuo0p4mjph0z','prj_m92hvcw0d2zugoll','running','crawl','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-22T09:00:00.000Z","finishedAt":null,"durationMs":null,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":24}',NULL,NULL,'2025-04-22T09:00:00.000Z','2025-04-22T09:00:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (112,'run_m9tpdpc0fbxq55cq','prj_m92hvcw0d2zugoll','running','render','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-23T09:00:00.000Z","finishedAt":null,"durationMs":null,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":24}',NULL,NULL,'2025-04-23T09:00:00.000Z','2025-04-23T09:00:00.000Z');
INSERT INTO runs (rowid,id,project_id,status,phase,stats_json,error,digest_id,created_at,updated_at) VALUES (113,'run_m9v4tk00d9pc3ytg','prj_m92hvcw0d2zugoll','cancelled','cancelled','{"funnel":{"channelsDiscovered":9,"channelsFetched":6,"channelsExpanded":0,"channelsGatedOut":0,"postsFetched":40,"postsAfterPrefilter":0,"postsAfterJev":0,"postsAfterLlm":0,"postsInDigest":0},"cost":{"jevCalls":3,"jevInputTokens":0,"jevCostUsd":0.0012,"chatCalls":0,"chatInputTokens":0,"chatOutputTokens":0,"chatCostUsd":0,"totalUsd":0.0345},"depthReached":2,"startedAt":"2025-04-24T09:00:00.000Z","finishedAt":"2025-04-24T09:05:12.000Z","durationMs":312000,"llmFilterUsed":false,"models":{"planner":"invented/planner","filter":"invented/filter","writer":"invented/writer","jev":"invented/jev"},"appVersion":"0.3.1","lookbackHours":24}',NULL,NULL,'2025-04-24T09:00:00.000Z','2025-04-24T09:00:00.000Z');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (2,'run_m9b4nmo0hpqqthgr','-1009000005','invented_reef','Invented channel 005','Notes about rock pools, number 005.',505,1,'-1009000001','expanded',0.5,NULL,'{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (3,'run_m9b4nmo0hpqqthgr','-1009000001','invented_pool','Invented channel 001','Notes about rock pools, number 001.',501,0,NULL,'expanded',0.9,NULL,'{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (4,'run_m9b4nmo0hpqqthgr','-1009000009',NULL,'Invented channel 009',NULL,NULL,2,'-1009000001','queued',NULL,NULL,'{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (5,'run_m9b4nmo0hpqqthgr','7003',NULL,'Invented channel 003','Notes about rock pools, number 003.',503,1,'-1009000001','fetched',0.5,NULL,'{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (6,'run_m9b4nmo0hpqqthgr','-1009000004','invented_kelp','Invented channel 004','Notes about rock pools, number 004.',504,1,'-1009000001','gated_out',0.2,'score below the threshold','{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (7,'run_m9b4nmo0hpqqthgr','-1009000008','invented_sand','Invented channel 008',NULL,NULL,2,'-1009000001','skipped',NULL,NULL,'{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (8,'run_m9b4nmo0hpqqthgr','-1009000002',NULL,'Invented channel 002','Notes about rock pools, number 002.',502,1,'-1009000001','fetched',0.5,NULL,'{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (9,'run_m9b4nmo0hpqqthgr','-1009000007','invented_cliff','Invented channel 007','Notes about rock pools, number 007.',507,2,'-1009000001','joined',0.0,NULL,'{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (10,'run_m9b4nmo0hpqqthgr','-1009000006','invented_wrack','Invented channel 006',NULL,NULL,1,'-1009000001','failed',NULL,'CHANNEL_PRIVATE','{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (11,'run_m9b4nmo0hpqqthgr','-1009000003','invented_spray','Invented channel 003','Notes about rock pools, number 003.',503,0,NULL,'fetched',0.9,NULL,'{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (12,'run_m9dzjc00ilk07dsz','7003',NULL,'Invented channel 003','Notes about rock pools, number 003.',503,1,'-1009000001','fetched',0.4,NULL,'{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (13,'run_m9dzjc00ilk07dsz','-1009000001','invented_pool','Invented channel 001','Notes about rock pools, number 001.',501,0,NULL,'expanded',0.4,NULL,'{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (14,'run_m9dzjc00bwgjx7p6','-1009000005','invented_reef','Invented channel 005','Notes about rock pools, number 005.',505,1,'-1009000001','expanded',0.5,NULL,'{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (15,'run_m9dzjc00bwgjx7p6','-1009000001','invented_pool','Invented channel 001','Notes about rock pools, number 001.',501,0,NULL,'expanded',0.9,NULL,'{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (16,'run_m9dzjc00bwgjx7p6','-1009000009',NULL,'Invented channel 009',NULL,NULL,2,'-1009000001','queued',NULL,NULL,'{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (17,'run_m9dzjc00bwgjx7p6','7003',NULL,'Invented channel 003','Notes about rock pools, number 003.',503,1,'-1009000001','fetched',0.5,NULL,'{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (18,'run_m9dzjc00bwgjx7p6','-1009000004','invented_kelp','Invented channel 004','Notes about rock pools, number 004.',504,1,'-1009000001','gated_out',0.2,'score below the threshold','{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (19,'run_m9dzjc00bwgjx7p6','-1009000008','invented_sand','Invented channel 008',NULL,NULL,2,'-1009000001','skipped',NULL,NULL,'{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (20,'run_m9dzjc00bwgjx7p6','-1009000002',NULL,'Invented channel 002','Notes about rock pools, number 002.',502,1,'-1009000001','fetched',0.5,NULL,'{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (21,'run_m9dzjc00bwgjx7p6','-1009000007','invented_cliff','Invented channel 007','Notes about rock pools, number 007.',507,2,'-1009000001','joined',0.0,NULL,'{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (22,'run_m9dzjc00bwgjx7p6','-1009000006','invented_wrack','Invented channel 006',NULL,NULL,1,'-1009000001','failed',NULL,'CHANNEL_PRIVATE','{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (23,'run_m9dzjc00bwgjx7p6','-1009000003','invented_spray','Invented channel 003','Notes about rock pools, number 003.',503,0,NULL,'fetched',0.9,NULL,'{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (24,'run_m9guf1c03let8c7r','-1009000002',NULL,'Invented channel 002','Notes about rock pools, number 002.',502,1,'-1009000001','fetched',0.7,NULL,'{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (25,'run_m9guf1c03let8c7r','-1009000001','invented_pool','Invented channel 001','Notes about rock pools, number 001.',501,0,NULL,'expanded',0.7,NULL,'{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (26,'run_m9i9uw000ushe1z8','7003',NULL,'Invented channel 003',NULL,NULL,1,'-1009000001','queued',NULL,NULL,'{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (27,'run_m9i9uw000ushe1z8','-1009000001','invented_seed','Invented channel 001','Notes about rock pools, number 001.',501,0,NULL,'fetched',0.6,NULL,'{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (28,'run_m9jpaqo0q52b36po','-1009000005','invented_reef','Invented channel 005','Notes about rock pools, number 005.',505,1,'-1009000001','expanded',0.5,NULL,'{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (29,'run_m9jpaqo0q52b36po','-1009000001','invented_pool','Invented channel 001','Notes about rock pools, number 001.',501,0,NULL,'expanded',0.9,NULL,'{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (30,'run_m9jpaqo0q52b36po','-1009000009',NULL,'Invented channel 009',NULL,NULL,2,'-1009000001','queued',NULL,NULL,'{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (31,'run_m9jpaqo0q52b36po','7003',NULL,'Invented channel 003','Notes about rock pools, number 003.',503,1,'-1009000001','fetched',0.5,NULL,'{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (32,'run_m9jpaqo0q52b36po','-1009000004','invented_kelp','Invented channel 004','Notes about rock pools, number 004.',504,1,'-1009000001','gated_out',0.2,'score below the threshold','{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (33,'run_m9jpaqo0q52b36po','-1009000008','invented_sand','Invented channel 008',NULL,NULL,2,'-1009000001','skipped',NULL,NULL,'{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (34,'run_m9jpaqo0q52b36po','-1009000002',NULL,'Invented channel 002','Notes about rock pools, number 002.',502,1,'-1009000001','fetched',0.5,NULL,'{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (35,'run_m9jpaqo0q52b36po','-1009000007','invented_cliff','Invented channel 007','Notes about rock pools, number 007.',507,2,'-1009000001','joined',0.0,NULL,'{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (36,'run_m9jpaqo0q52b36po','-1009000006','invented_wrack','Invented channel 006',NULL,NULL,1,'-1009000001','failed',NULL,'CHANNEL_PRIVATE','{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (37,'run_m9jpaqo0q52b36po','-1009000003','invented_spray','Invented channel 003','Notes about rock pools, number 003.',503,0,NULL,'fetched',0.9,NULL,'{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (38,'run_m9nzmao0rurub960','-1009000005','invented_reef','Invented channel 005','Notes about rock pools, number 005.',505,1,'-1009000001','expanded',0.5,NULL,'{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (39,'run_m9nzmao0rurub960','-1009000001','invented_pool','Invented channel 001','Notes about rock pools, number 001.',501,0,NULL,'expanded',0.9,NULL,'{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (40,'run_m9nzmao0rurub960','-1009000009',NULL,'Invented channel 009',NULL,NULL,2,'-1009000001','queued',NULL,NULL,'{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (41,'run_m9nzmao0rurub960','7003',NULL,'Invented channel 003','Notes about rock pools, number 003.',503,1,'-1009000001','fetched',0.5,NULL,'{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (42,'run_m9nzmao0rurub960','-1009000004','invented_kelp','Invented channel 004','Notes about rock pools, number 004.',504,1,'-1009000001','gated_out',0.2,'score below the threshold','{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (43,'run_m9nzmao0rurub960','-1009000008','invented_sand','Invented channel 008',NULL,NULL,2,'-1009000001','skipped',NULL,NULL,'{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (44,'run_m9nzmao0rurub960','-1009000002',NULL,'Invented channel 002','Notes about rock pools, number 002.',502,1,'-1009000001','fetched',0.5,NULL,'{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (45,'run_m9nzmao0rurub960','-1009000007','invented_cliff','Invented channel 007','Notes about rock pools, number 007.',507,2,'-1009000001','joined',0.0,NULL,'{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (46,'run_m9nzmao0rurub960','-1009000006','invented_wrack','Invented channel 006',NULL,NULL,1,'-1009000001','failed',NULL,'CHANNEL_PRIVATE','{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (47,'run_m9nzmao0rurub960','-1009000003','invented_spray','Invented channel 003','Notes about rock pools, number 003.',503,0,NULL,'fetched',0.9,NULL,'{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (48,'run_m9o1rgg05kvfmuhz','-1009000001','invented_seed','Invented channel 001','Notes about rock pools, number 001.',501,0,NULL,'gated_out',0.1,'score below the threshold','{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (49,'run_m9qui000f8i4uoc0','-1009000005','invented_reef','Invented channel 005','Notes about rock pools, number 005.',505,1,'-1009000001','expanded',0.5,NULL,'{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (50,'run_m9qui000f8i4uoc0','-1009000001','invented_pool','Invented channel 001','Notes about rock pools, number 001.',501,0,NULL,'expanded',0.9,NULL,'{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (51,'run_m9qui000f8i4uoc0','-1009000009',NULL,'Invented channel 009',NULL,NULL,2,'-1009000001','queued',NULL,NULL,'{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (52,'run_m9qui000f8i4uoc0','7003',NULL,'Invented channel 003','Notes about rock pools, number 003.',503,1,'-1009000001','fetched',0.5,NULL,'{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (53,'run_m9qui000f8i4uoc0','-1009000004','invented_kelp','Invented channel 004','Notes about rock pools, number 004.',504,1,'-1009000001','gated_out',0.2,'score below the threshold','{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (54,'run_m9qui000f8i4uoc0','-1009000008','invented_sand','Invented channel 008',NULL,NULL,2,'-1009000001','skipped',NULL,NULL,'{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (55,'run_m9qui000f8i4uoc0','-1009000002',NULL,'Invented channel 002','Notes about rock pools, number 002.',502,1,'-1009000001','fetched',0.5,NULL,'{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (56,'run_m9qui000f8i4uoc0','-1009000007','invented_cliff','Invented channel 007','Notes about rock pools, number 007.',507,2,'-1009000001','joined',0.0,NULL,'{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (57,'run_m9qui000f8i4uoc0','-1009000006','invented_wrack','Invented channel 006',NULL,NULL,1,'-1009000001','failed',NULL,'CHANNEL_PRIVATE','{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (58,'run_m9qui000f8i4uoc0','-1009000003','invented_spray','Invented channel 003','Notes about rock pools, number 003.',503,0,NULL,'fetched',0.9,NULL,'{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (59,'run_m9s9xuo0p4mjph0z','-1009000002',NULL,'Invented channel 002',NULL,NULL,1,'-1009000001','fetched',NULL,NULL,'{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (60,'run_m9s9xuo0p4mjph0z','-1009000001','invented_seed','Invented channel 001','Notes about rock pools, number 001.',501,0,NULL,'expanded',0.8,NULL,'{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (61,'run_m9s9xuo0p4mjph0z','7003',NULL,'Invented channel 003',NULL,NULL,1,'-1009000001','queued',NULL,NULL,'{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (62,'run_m9tpdpc0fbxq55cq','-1009000001','invented_seed','Invented channel 001','Notes about rock pools, number 001.',501,0,NULL,'fetched',0.8,NULL,'{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (63,'run_m9v4tk00d9pc3ytg','-1009000001','invented_seed','Invented channel 001',NULL,NULL,0,NULL,'queued',NULL,NULL,'{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_channels (rowid,run_id,tg_id,username,title,about,participants,depth,discovered_via,status,score,reason,stats_json) VALUES (64,'run_m9v4tk00d9pc3ytg','-1009000002','invented_quay','Invented channel 002',NULL,NULL,0,NULL,'queued',NULL,NULL,'{"postsFetched":8,"postsAfterPrefilter":5,"postsAfterJev":0,"meanRelevance":0.61,"meanSignal":0,"keptRatio":0.625}');
INSERT INTO run_edges (rowid,run_id,from_tg_id,to_tg_id) VALUES (1,'run_m9b4nmo0hpqqthgr','7003','-1009000001');
INSERT INTO run_edges (rowid,run_id,from_tg_id,to_tg_id) VALUES (2,'run_m9b4nmo0hpqqthgr','-1009000001','-1009000005');
INSERT INTO run_edges (rowid,run_id,from_tg_id,to_tg_id) VALUES (3,'run_m9b4nmo0hpqqthgr','-1009000001','-1009000002');
INSERT INTO run_edges (rowid,run_id,from_tg_id,to_tg_id) VALUES (4,'run_m9b4nmo0hpqqthgr','-1009000005','-1009000009');
INSERT INTO run_edges (rowid,run_id,from_tg_id,to_tg_id) VALUES (5,'run_m9b4nmo0hpqqthgr','-1009000001','-1009000004');
INSERT INTO run_edges (rowid,run_id,from_tg_id,to_tg_id) VALUES (6,'run_m9b4nmo0hpqqthgr','-1009000002','-1009000007');
INSERT INTO run_edges (rowid,run_id,from_tg_id,to_tg_id) VALUES (7,'run_m9b4nmo0hpqqthgr','-1009000001','7003');
INSERT INTO run_edges (rowid,run_id,from_tg_id,to_tg_id) VALUES (8,'run_m9b4nmo0hpqqthgr','-1009000003','-1009000008');
INSERT INTO run_edges (rowid,run_id,from_tg_id,to_tg_id) VALUES (9,'run_m9b4nmo0hpqqthgr','-1009000002','-1009000001');
INSERT INTO run_edges (rowid,run_id,from_tg_id,to_tg_id) VALUES (10,'run_m9dzjc00bwgjx7p6','7003','-1009000001');
INSERT INTO run_edges (rowid,run_id,from_tg_id,to_tg_id) VALUES (11,'run_m9dzjc00bwgjx7p6','-1009000001','-1009000005');
INSERT INTO run_edges (rowid,run_id,from_tg_id,to_tg_id) VALUES (12,'run_m9dzjc00bwgjx7p6','-1009000001','-1009000002');
INSERT INTO run_edges (rowid,run_id,from_tg_id,to_tg_id) VALUES (13,'run_m9dzjc00bwgjx7p6','-1009000005','-1009000009');
INSERT INTO run_edges (rowid,run_id,from_tg_id,to_tg_id) VALUES (14,'run_m9dzjc00bwgjx7p6','-1009000001','-1009000004');
INSERT INTO run_edges (rowid,run_id,from_tg_id,to_tg_id) VALUES (15,'run_m9dzjc00bwgjx7p6','-1009000002','-1009000007');
INSERT INTO run_edges (rowid,run_id,from_tg_id,to_tg_id) VALUES (16,'run_m9dzjc00bwgjx7p6','-1009000001','7003');
INSERT INTO run_edges (rowid,run_id,from_tg_id,to_tg_id) VALUES (17,'run_m9dzjc00bwgjx7p6','-1009000003','-1009000008');
INSERT INTO run_edges (rowid,run_id,from_tg_id,to_tg_id) VALUES (18,'run_m9dzjc00bwgjx7p6','-1009000002','-1009000001');
INSERT INTO run_edges (rowid,run_id,from_tg_id,to_tg_id) VALUES (19,'run_m9i9uw000ushe1z8','-1009000001','7003');
INSERT INTO run_edges (rowid,run_id,from_tg_id,to_tg_id) VALUES (20,'run_m9jpaqo0q52b36po','7003','-1009000001');
INSERT INTO run_edges (rowid,run_id,from_tg_id,to_tg_id) VALUES (21,'run_m9jpaqo0q52b36po','-1009000001','-1009000005');
INSERT INTO run_edges (rowid,run_id,from_tg_id,to_tg_id) VALUES (22,'run_m9jpaqo0q52b36po','-1009000001','-1009000002');
INSERT INTO run_edges (rowid,run_id,from_tg_id,to_tg_id) VALUES (23,'run_m9jpaqo0q52b36po','-1009000005','-1009000009');
INSERT INTO run_edges (rowid,run_id,from_tg_id,to_tg_id) VALUES (24,'run_m9jpaqo0q52b36po','-1009000001','-1009000004');
INSERT INTO run_edges (rowid,run_id,from_tg_id,to_tg_id) VALUES (25,'run_m9jpaqo0q52b36po','-1009000002','-1009000007');
INSERT INTO run_edges (rowid,run_id,from_tg_id,to_tg_id) VALUES (26,'run_m9jpaqo0q52b36po','-1009000001','7003');
INSERT INTO run_edges (rowid,run_id,from_tg_id,to_tg_id) VALUES (27,'run_m9jpaqo0q52b36po','-1009000003','-1009000008');
INSERT INTO run_edges (rowid,run_id,from_tg_id,to_tg_id) VALUES (28,'run_m9jpaqo0q52b36po','-1009000002','-1009000001');
INSERT INTO run_edges (rowid,run_id,from_tg_id,to_tg_id) VALUES (29,'run_m9nzmao0rurub960','7003','-1009000001');
INSERT INTO run_edges (rowid,run_id,from_tg_id,to_tg_id) VALUES (30,'run_m9nzmao0rurub960','-1009000001','-1009000005');
INSERT INTO run_edges (rowid,run_id,from_tg_id,to_tg_id) VALUES (31,'run_m9nzmao0rurub960','-1009000001','-1009000002');
INSERT INTO run_edges (rowid,run_id,from_tg_id,to_tg_id) VALUES (32,'run_m9nzmao0rurub960','-1009000005','-1009000009');
INSERT INTO run_edges (rowid,run_id,from_tg_id,to_tg_id) VALUES (33,'run_m9nzmao0rurub960','-1009000001','-1009000004');
INSERT INTO run_edges (rowid,run_id,from_tg_id,to_tg_id) VALUES (34,'run_m9nzmao0rurub960','-1009000002','-1009000007');
INSERT INTO run_edges (rowid,run_id,from_tg_id,to_tg_id) VALUES (35,'run_m9nzmao0rurub960','-1009000001','7003');
INSERT INTO run_edges (rowid,run_id,from_tg_id,to_tg_id) VALUES (36,'run_m9nzmao0rurub960','-1009000003','-1009000008');
INSERT INTO run_edges (rowid,run_id,from_tg_id,to_tg_id) VALUES (37,'run_m9nzmao0rurub960','-1009000002','-1009000001');
INSERT INTO run_edges (rowid,run_id,from_tg_id,to_tg_id) VALUES (38,'run_m9qui000f8i4uoc0','7003','-1009000001');
INSERT INTO run_edges (rowid,run_id,from_tg_id,to_tg_id) VALUES (39,'run_m9qui000f8i4uoc0','-1009000001','-1009000005');
INSERT INTO run_edges (rowid,run_id,from_tg_id,to_tg_id) VALUES (40,'run_m9qui000f8i4uoc0','-1009000001','-1009000002');
INSERT INTO run_edges (rowid,run_id,from_tg_id,to_tg_id) VALUES (41,'run_m9qui000f8i4uoc0','-1009000005','-1009000009');
INSERT INTO run_edges (rowid,run_id,from_tg_id,to_tg_id) VALUES (42,'run_m9qui000f8i4uoc0','-1009000001','-1009000004');
INSERT INTO run_edges (rowid,run_id,from_tg_id,to_tg_id) VALUES (43,'run_m9qui000f8i4uoc0','-1009000002','-1009000007');
INSERT INTO run_edges (rowid,run_id,from_tg_id,to_tg_id) VALUES (44,'run_m9qui000f8i4uoc0','-1009000001','7003');
INSERT INTO run_edges (rowid,run_id,from_tg_id,to_tg_id) VALUES (45,'run_m9qui000f8i4uoc0','-1009000003','-1009000008');
INSERT INTO run_edges (rowid,run_id,from_tg_id,to_tg_id) VALUES (46,'run_m9qui000f8i4uoc0','-1009000002','-1009000001');
INSERT INTO run_edges (rowid,run_id,from_tg_id,to_tg_id) VALUES (47,'run_m9s9xuo0p4mjph0z','-1009000001','-1009000002');
INSERT INTO run_edges (rowid,run_id,from_tg_id,to_tg_id) VALUES (48,'run_m9s9xuo0p4mjph0z','-1009000001','7003');
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (6,'run_m9b4nmo0hpqqthgr','-1009000001',1009,1746010800,'Field note 9: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,0,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}','{"keep":false,"gist":"Invented gist 9: the tide was low.","topic":"field notes","importance":2}');
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (7,'run_m9b4nmo0hpqqthgr','-1009000002',1020,1746003600,'Field note 20: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,2,0,1,'[]','drop','low_views',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (8,'run_m9b4nmo0hpqqthgr','-1009000002',1024,1746000000,'Field note 24: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,0,0,0,'["https://example.org/note/24","https://example.org/\"q\""]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (9,'run_m9b4nmo0hpqqthgr','7003',1034,1745996400,'Field note 34: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,1,0,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (10,'run_m9b4nmo0hpqqthgr','7003',1054,1745982000,'Field note 54: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,0,0,0,'["https://example.org/note/54","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}','{"keep":true,"gist":"Invented gist 54: the tide was low.","topic":"field notes","importance":2}');
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (11,'run_m9b4nmo0hpqqthgr','7003',1002,1746014400,'Field note 2: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,2,0,0,'[]','drop','no_text',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (12,'run_m9b4nmo0hpqqthgr','-1009000005',1015,1746007200,'Field note 15: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,0,0,1,'[]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (13,'run_m9b4nmo0hpqqthgr','-1009000005',1055,1745982000,'Наблюдение 55: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',250,1,0,1,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}','{"keep":true,"gist":"Invented gist 55: the tide was low.","topic":"field notes","importance":3}');
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (14,'run_m9b4nmo0hpqqthgr','-1009000002',1012,1746007200,'Field note 12: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,0,0,0,'["https://example.org/note/12","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (15,'run_m9b4nmo0hpqqthgr','-1009000002',1004,1746014400,'Field note 4: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,1,0,0,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (16,'run_m9b4nmo0hpqqthgr','-1009000002',1032,1745996400,'Field note 32: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,2,0,0,'[]','drop','no_text',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (17,'run_m9b4nmo0hpqqthgr','7003',1050,1745985600,'Field note 50: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,2,0,1,'[]','drop','low_views',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (18,'run_m9b4nmo0hpqqthgr','-1009000001',1005,1746014400,'Field note 5: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,2,0,1,'[]','drop','link_only',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (19,'run_m9b4nmo0hpqqthgr','-1009000001',1029,1746000000,'Field note 29: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,2,0,0,'[]','drop','near_duplicate',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (20,'run_m9b4nmo0hpqqthgr','-1009000001',1025,1746000000,'Field note 25: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,1,0,1,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (21,'run_m9b4nmo0hpqqthgr','-1009000005',1003,1746014400,'Field note 3: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,0,0,0,'[]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (22,'run_m9b4nmo0hpqqthgr','-1009000005',1023,1746003600,'Field note 23: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,2,0,0,'[]','drop','ad_pattern',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (23,'run_m9b4nmo0hpqqthgr','-1009000002',1008,1746010800,'Field note 8: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,2,0,0,'[]','drop','emoji_or_punctuation_only',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (24,'run_m9b4nmo0hpqqthgr','-1009000002',1016,1746007200,'Field note 16: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,1,0,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (25,'run_m9b4nmo0hpqqthgr','-1009000002',1000,1746014400,'Наблюдение 0: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',100,0,1,1,'["https://example.org/note/0","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (26,'run_m9b4nmo0hpqqthgr','-1009000005',1035,1745996400,'Field note 35: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,2,1,1,'[]','drop','link_only',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (27,'run_m9b4nmo0hpqqthgr','-1009000001',1033,1745996400,'Наблюдение 33: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',150,0,0,0,'[]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (28,'run_m9b4nmo0hpqqthgr','-1009000005',1039,1745992800,'Field note 39: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,0,0,0,'[]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (29,'run_m9b4nmo0hpqqthgr','7003',1018,1746003600,'Field note 18: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,0,0,0,'["https://example.org/note/18","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}','{"keep":true,"gist":"Invented gist 18: the tide was low.","topic":"field notes","importance":2}');
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (30,'run_m9b4nmo0hpqqthgr','-1009000002',1028,1746000000,'Field note 28: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,1,1,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}','{"keep":true,"gist":"Invented gist 28: the tide was low.","topic":"field notes","importance":3}');
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (31,'run_m9b4nmo0hpqqthgr','-1009000002',1040,1745992800,'Field note 40: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,1,0,1,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (32,'run_m9b4nmo0hpqqthgr','-1009000001',1037,1745992800,'Field note 37: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,1,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}','{"keep":false,"gist":"Invented gist 37: the tide was low.","topic":"field notes","importance":3}');
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (33,'run_m9b4nmo0hpqqthgr','-1009000005',1059,1745982000,'Field note 59: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,2,0,0,'[]','drop','near_duplicate',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (34,'run_m9b4nmo0hpqqthgr','-1009000001',1057,1745982000,'Field note 57: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,0,0,0,'[]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (35,'run_m9b4nmo0hpqqthgr','-1009000005',1007,1746010800,'Field note 7: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,1,1,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (36,'run_m9b4nmo0hpqqthgr','-1009000005',1019,1746003600,'Field note 19: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,1,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}','{"keep":true,"gist":"Invented gist 19: the tide was low.","topic":"field notes","importance":3}');
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (37,'run_m9b4nmo0hpqqthgr','-1009000005',1031,1745996400,'Field note 31: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,1,0,0,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (38,'run_m9b4nmo0hpqqthgr','-1009000001',1017,1746007200,'Field note 17: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,2,0,0,'[]','drop','forward',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (39,'run_m9b4nmo0hpqqthgr','7003',1042,1745989200,'Field note 42: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,0,1,0,'["https://example.org/note/42","https://example.org/\"q\""]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (40,'run_m9b4nmo0hpqqthgr','-1009000005',1047,1745989200,'Field note 47: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,2,0,0,'[]','drop','forward',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (41,'run_m9b4nmo0hpqqthgr','7003',1046,1745989200,'Field note 46: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,1,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}','{"keep":true,"gist":"Invented gist 46: the tide was low.","topic":"field notes","importance":3}');
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (42,'run_m9b4nmo0hpqqthgr','-1009000001',1045,1745989200,'Field note 45: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,0,0,1,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}','{"keep":false,"gist":"Invented gist 45: the tide was low.","topic":"field notes","importance":2}');
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (43,'run_m9b4nmo0hpqqthgr','-1009000005',1051,1745985600,'Field note 51: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,0,0,0,'[]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (44,'run_m9b4nmo0hpqqthgr','7003',1058,1745982000,'Field note 58: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,1,0,0,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (45,'run_m9b4nmo0hpqqthgr','7003',1010,1746010800,'Field note 10: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,1,0,1,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}','{"keep":true,"gist":"Invented gist 10: the tide was low.","topic":"field notes","importance":3}');
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (46,'run_m9b4nmo0hpqqthgr','-1009000001',1049,1745985600,'Field note 49: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,1,1,0,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (47,'run_m9b4nmo0hpqqthgr','-1009000005',1043,1745989200,'Field note 43: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,1,0,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (48,'run_m9b4nmo0hpqqthgr','7003',1038,1745992800,'Field note 38: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,2,0,0,'[]','drop','emoji_or_punctuation_only',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (49,'run_m9b4nmo0hpqqthgr','-1009000002',1036,1745992800,'Field note 36: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,0,0,0,'["https://example.org/note/36","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}','{"keep":true,"gist":"Invented gist 36: the tide was low.","topic":"field notes","importance":2}');
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (50,'run_m9b4nmo0hpqqthgr','-1009000002',1056,1745982000,'Field note 56: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,2,1,0,'[]','drop','duplicate',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (51,'run_m9b4nmo0hpqqthgr','-1009000005',1011,1746010800,'Наблюдение 11: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',250,2,0,0,'[]','drop','too_short',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (52,'run_m9b4nmo0hpqqthgr','7003',1014,1746007200,'Field note 14: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,2,1,0,'[]','drop','language',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (53,'run_m9b4nmo0hpqqthgr','-1009000001',1021,1746003600,'Field note 21: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,0,1,0,'[]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (54,'run_m9b4nmo0hpqqthgr','-1009000001',1041,1745992800,'Field note 41: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,2,0,0,'[]','drop','too_short',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (55,'run_m9b4nmo0hpqqthgr','-1009000001',1013,1746007200,'Field note 13: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,1,0,0,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (56,'run_m9b4nmo0hpqqthgr','7003',1022,1746003600,'Наблюдение 22: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',200,1,0,0,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (57,'run_m9b4nmo0hpqqthgr','7003',1026,1746000000,'Field note 26: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,2,0,0,'[]','drop','duplicate',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (58,'run_m9b4nmo0hpqqthgr','-1009000002',1052,1745985600,'Field note 52: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,1,0,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (59,'run_m9b4nmo0hpqqthgr','-1009000001',1053,1745985600,'Field note 53: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,2,0,0,'[]','drop','ad_pattern',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (60,'run_m9b4nmo0hpqqthgr','-1009000002',1044,1745989200,'Наблюдение 44: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',100,2,0,0,'[]','drop','language',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (61,'run_m9b4nmo0hpqqthgr','-1009000001',1001,1746014400,'Field note 1: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,1,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}','{"keep":false,"gist":"Invented gist 1: the tide was low.","topic":"field notes","importance":3}');
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (62,'run_m9b4nmo0hpqqthgr','-1009000002',1048,1745985600,'Field note 48: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,0,0,0,'["https://example.org/note/48","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (63,'run_m9b4nmo0hpqqthgr','7003',1030,1745996400,'Field note 30: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,0,0,1,'["https://example.org/note/30","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (64,'run_m9b4nmo0hpqqthgr','7003',1006,1746010800,'Field note 6: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,0,0,0,'["https://example.org/note/6","https://example.org/\"q\""]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (65,'run_m9b4nmo0hpqqthgr','-1009000005',1027,1746000000,'Field note 27: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,0,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}','{"keep":true,"gist":"Invented gist 27: the tide was low.","topic":"field notes","importance":2}');
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (66,'run_m9dzjc00ilk07dsz','7003',1022,1745996400,'Наблюдение 22: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',200,1,0,0,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (67,'run_m9dzjc00ilk07dsz','-1009000001',1013,1746003600,'Field note 13: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,1,0,0,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (68,'run_m9dzjc00ilk07dsz','7003',1004,1746010800,'Field note 4: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,1,0,0,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (69,'run_m9dzjc00ilk07dsz','-1009000001',1017,1746000000,'Field note 17: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,2,0,0,'[]','drop','forward',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (70,'run_m9dzjc00ilk07dsz','7003',1014,1746003600,'Field note 14: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,2,1,0,'[]','drop','language',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (71,'run_m9dzjc00ilk07dsz','-1009000001',1001,1746014400,'Field note 1: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,1,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (72,'run_m9dzjc00ilk07dsz','7003',1000,1746014400,'Наблюдение 0: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',100,0,1,1,'["https://example.org/note/0","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (73,'run_m9dzjc00ilk07dsz','7003',1016,1746000000,'Field note 16: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,1,0,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (74,'run_m9dzjc00ilk07dsz','7003',1020,1745996400,'Field note 20: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,2,0,1,'[]','drop','low_views',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (75,'run_m9dzjc00ilk07dsz','-1009000001',1005,1746010800,'Field note 5: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,2,0,1,'[]','drop','link_only',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (76,'run_m9dzjc00ilk07dsz','7003',1018,1746000000,'Field note 18: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,0,0,0,'["https://example.org/note/18","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (77,'run_m9dzjc00ilk07dsz','-1009000001',1015,1746003600,'Field note 15: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,0,0,1,'[]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (78,'run_m9dzjc00ilk07dsz','-1009000001',1011,1746007200,'Наблюдение 11: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',250,2,0,0,'[]','drop','too_short',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (79,'run_m9dzjc00ilk07dsz','-1009000001',1009,1746007200,'Field note 9: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,0,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (80,'run_m9dzjc00ilk07dsz','-1009000001',1019,1746000000,'Field note 19: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,1,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (81,'run_m9dzjc00ilk07dsz','7003',1006,1746010800,'Field note 6: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,0,0,0,'["https://example.org/note/6","https://example.org/\"q\""]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (82,'run_m9dzjc00ilk07dsz','-1009000001',1003,1746014400,'Field note 3: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,0,0,0,'[]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (83,'run_m9dzjc00ilk07dsz','-1009000001',1021,1745996400,'Field note 21: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,0,1,0,'[]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (84,'run_m9dzjc00ilk07dsz','7003',1012,1746003600,'Field note 12: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,0,0,0,'["https://example.org/note/12","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (85,'run_m9dzjc00ilk07dsz','7003',1002,1746014400,'Field note 2: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,2,0,0,'[]','drop','no_text',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (86,'run_m9dzjc00ilk07dsz','-1009000001',1023,1745996400,'Field note 23: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,2,0,0,'[]','drop','ad_pattern',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (87,'run_m9dzjc00ilk07dsz','-1009000001',1007,1746010800,'Field note 7: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,1,1,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (88,'run_m9dzjc00ilk07dsz','7003',1010,1746007200,'Field note 10: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,1,0,1,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (89,'run_m9dzjc00ilk07dsz','7003',1008,1746007200,'Field note 8: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,2,0,0,'[]','drop','emoji_or_punctuation_only',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (90,'run_m9dzjc00bwgjx7p6','-1009000002',1027,1745992800,'Field note 27: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,0,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (91,'run_m9dzjc00bwgjx7p6','-1009000002',1001,1746014400,'Field note 1: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,1,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (92,'run_m9dzjc00bwgjx7p6','-1009000002',1003,1746014400,'Field note 3: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,0,0,0,'[]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (93,'run_m9dzjc00bwgjx7p6','-1009000001',1002,1746014400,'Field note 2: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,2,0,0,'[]','drop','no_text',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (94,'run_m9dzjc00bwgjx7p6','-1009000002',1017,1746000000,'Field note 17: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,2,0,0,'[]','drop','forward',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (95,'run_m9dzjc00bwgjx7p6','-1009000001',1012,1746003600,'Field note 12: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,0,0,0,'["https://example.org/note/12","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (96,'run_m9dzjc00bwgjx7p6','-1009000002',1011,1746007200,'Наблюдение 11: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',250,2,0,0,'[]','drop','too_short',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (97,'run_m9dzjc00bwgjx7p6','-1009000002',1023,1745996400,'Field note 23: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,2,0,0,'[]','drop','ad_pattern',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (98,'run_m9dzjc00bwgjx7p6','-1009000002',1015,1746003600,'Field note 15: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,0,0,1,'[]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (99,'run_m9dzjc00bwgjx7p6','-1009000002',1013,1746003600,'Field note 13: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,1,0,0,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (100,'run_m9dzjc00bwgjx7p6','-1009000002',1021,1745996400,'Field note 21: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,0,1,0,'[]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (101,'run_m9dzjc00bwgjx7p6','-1009000001',1006,1746010800,'Field note 6: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,0,0,0,'["https://example.org/note/6","https://example.org/\"q\""]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (102,'run_m9dzjc00bwgjx7p6','-1009000002',1005,1746010800,'Field note 5: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,2,0,1,'[]','drop','link_only',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (103,'run_m9dzjc00bwgjx7p6','-1009000001',1008,1746007200,'Field note 8: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,2,0,0,'[]','drop','emoji_or_punctuation_only',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (104,'run_m9dzjc00bwgjx7p6','-1009000001',1010,1746007200,'Field note 10: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,1,0,1,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (105,'run_m9dzjc00bwgjx7p6','-1009000002',1007,1746010800,'Field note 7: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,1,1,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (106,'run_m9dzjc00bwgjx7p6','-1009000001',1016,1746000000,'Field note 16: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,1,0,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (107,'run_m9dzjc00bwgjx7p6','-1009000002',1025,1745992800,'Field note 25: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,1,0,1,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (108,'run_m9dzjc00bwgjx7p6','-1009000001',1024,1745992800,'Field note 24: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,0,0,0,'["https://example.org/note/24","https://example.org/\"q\""]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (109,'run_m9dzjc00bwgjx7p6','-1009000002',1009,1746007200,'Field note 9: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,0,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (110,'run_m9dzjc00bwgjx7p6','-1009000001',1000,1746014400,'Наблюдение 0: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',100,0,1,1,'["https://example.org/note/0","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (111,'run_m9dzjc00bwgjx7p6','-1009000001',1020,1745996400,'Field note 20: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,2,0,1,'[]','drop','low_views',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (112,'run_m9dzjc00bwgjx7p6','-1009000001',1004,1746010800,'Field note 4: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,1,0,0,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (113,'run_m9dzjc00bwgjx7p6','-1009000001',1026,1745992800,'Field note 26: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,2,0,0,'[]','drop','duplicate',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (114,'run_m9dzjc00bwgjx7p6','-1009000001',1018,1746000000,'Field note 18: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,0,0,0,'["https://example.org/note/18","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (115,'run_m9dzjc00bwgjx7p6','-1009000002',1019,1746000000,'Field note 19: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,1,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (116,'run_m9dzjc00bwgjx7p6','-1009000001',1028,1745989200,'Field note 28: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,1,1,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (117,'run_m9dzjc00bwgjx7p6','-1009000001',1022,1745996400,'Наблюдение 22: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',200,1,0,0,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (118,'run_m9dzjc00bwgjx7p6','-1009000002',1029,1745989200,'Field note 29: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,2,0,0,'[]','drop','near_duplicate',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (119,'run_m9dzjc00bwgjx7p6','-1009000001',1014,1746003600,'Field note 14: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,2,1,0,'[]','drop','language',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (120,'run_m9guf1c03let8c7r','-1009000001',1002,1746014400,'Field note 2: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,2,0,0,'[]','drop','no_text',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (121,'run_m9guf1c03let8c7r','-1009000002',1011,1746010800,'Наблюдение 11: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',250,2,0,0,'[]','drop','too_short',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (122,'run_m9guf1c03let8c7r','-1009000001',1062,1745985600,'Field note 62: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,2,0,0,'[]','drop','no_text',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (123,'run_m9guf1c03let8c7r','-1009000002',1145,1745942400,'Field note 145: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,1,0,1,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (124,'run_m9guf1c03let8c7r','-1009000001',1242,1745892000,'Наблюдение 242: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',200,2,0,0,'[]','drop','no_text',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (125,'run_m9guf1c03let8c7r','-1009000001',1218,1745902800,'Field note 218: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,2,0,0,'[]','drop','emoji_or_punctuation_only',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (126,'run_m9guf1c03let8c7r','-1009000002',1285,1745870400,'Field note 285: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,0,0,1,'[]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (127,'run_m9guf1c03let8c7r','-1009000001',1294,1745863200,'Field note 294: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,0,1,0,'["https://example.org/note/294","https://example.org/\"q\""]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (128,'run_m9guf1c03let8c7r','-1009000001',1018,1746007200,'Field note 18: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,0,0,0,'["https://example.org/note/18","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (129,'run_m9guf1c03let8c7r','-1009000002',1307,1745859600,'Field note 307: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,1,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (130,'run_m9guf1c03let8c7r','-1009000002',1261,1745881200,'Field note 261: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,0,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (131,'run_m9guf1c03let8c7r','-1009000002',1243,1745892000,'Field note 243: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,0,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (132,'run_m9guf1c03let8c7r','-1009000001',1254,1745884800,'Field note 254: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,2,0,0,'[]','drop','language',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (133,'run_m9guf1c03let8c7r','-1009000001',1072,1745978400,'Field note 72: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,0,0,0,'["https://example.org/note/72","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (134,'run_m9guf1c03let8c7r','-1009000001',1300,1745863200,'Field note 300: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,0,0,1,'["https://example.org/note/300","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (135,'run_m9guf1c03let8c7r','-1009000001',1306,1745859600,'Field note 306: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,0,0,0,'["https://example.org/note/306","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (136,'run_m9guf1c03let8c7r','-1009000001',1280,1745870400,'Field note 280: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,1,1,1,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (137,'run_m9guf1c03let8c7r','-1009000001',1086,1745971200,'Field note 86: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,2,0,0,'[]','drop','duplicate',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (138,'run_m9guf1c03let8c7r','-1009000002',1137,1745946000,'Field note 137: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,2,0,0,'[]','drop','forward',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (139,'run_m9guf1c03let8c7r','-1009000001',1252,1745884800,'Field note 252: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,0,1,0,'["https://example.org/note/252","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (140,'run_m9guf1c03let8c7r','-1009000001',1308,1745856000,'Наблюдение 308: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',100,2,1,0,'[]','drop','emoji_or_punctuation_only',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (141,'run_m9guf1c03let8c7r','-1009000002',1223,1745902800,'Field note 223: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,1,0,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (142,'run_m9guf1c03let8c7r','-1009000001',1274,1745874000,'Field note 274: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,1,0,0,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (143,'run_m9guf1c03let8c7r','-1009000001',1250,1745888400,'Field note 250: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,1,0,1,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (144,'run_m9guf1c03let8c7r','-1009000002',1287,1745866800,'Field note 287: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,2,1,0,'[]','drop','forward',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (145,'run_m9guf1c03let8c7r','-1009000001',1146,1745942400,'Field note 146: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,2,0,0,'[]','drop','duplicate',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (146,'run_m9guf1c03let8c7r','-1009000002',1151,1745938800,'Field note 151: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,1,0,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (147,'run_m9guf1c03let8c7r','-1009000002',1093,1745967600,'Field note 93: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,0,0,0,'[]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (148,'run_m9guf1c03let8c7r','-1009000001',1316,1745852400,'Field note 316: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,1,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (149,'run_m9guf1c03let8c7r','-1009000002',1241,1745892000,'Field note 241: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,1,0,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (150,'run_m9guf1c03let8c7r','-1009000002',1311,1745856000,'Field note 311: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,2,0,0,'[]','drop','too_short',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (151,'run_m9guf1c03let8c7r','-1009000002',1025,1746003600,'Field note 25: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,1,0,1,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (152,'run_m9guf1c03let8c7r','-1009000002',1059,1745985600,'Field note 59: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,2,0,0,'[]','drop','near_duplicate',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (153,'run_m9guf1c03let8c7r','-1009000001',1028,1746000000,'Field note 28: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,1,1,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (154,'run_m9guf1c03let8c7r','-1009000002',1141,1745942400,'Field note 141: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,0,0,0,'[]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (155,'run_m9guf1c03let8c7r','-1009000002',1281,1745870400,'Field note 281: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,2,0,0,'[]','drop','too_short',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (156,'run_m9guf1c03let8c7r','-1009000001',1312,1745856000,'Field note 312: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,0,0,0,'["https://example.org/note/312","https://example.org/\"q\""]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (157,'run_m9guf1c03let8c7r','-1009000001',1228,1745899200,'Field note 228: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,0,0,0,'["https://example.org/note/228","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (158,'run_m9guf1c03let8c7r','-1009000002',1029,1746000000,'Field note 29: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,2,0,0,'[]','drop','near_duplicate',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (159,'run_m9guf1c03let8c7r','-1009000001',1060,1745985600,'Field note 60: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,0,0,1,'["https://example.org/note/60","https://example.org/\"q\""]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (160,'run_m9guf1c03let8c7r','-1009000002',1159,1745935200,'Field note 159: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,0,0,0,'[]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (161,'run_m9guf1c03let8c7r','-1009000001',1000,1746014400,'Наблюдение 0: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',100,0,1,1,'["https://example.org/note/0","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (162,'run_m9guf1c03let8c7r','-1009000001',1206,1745910000,'Field note 206: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,2,0,0,'[]','drop','duplicate',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (163,'run_m9guf1c03let8c7r','-1009000002',1009,1746010800,'Field note 9: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,0,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (164,'run_m9guf1c03let8c7r','-1009000001',1212,1745906400,'Field note 212: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,2,0,0,'[]','drop','no_text',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (165,'run_m9guf1c03let8c7r','-1009000002',1087,1745971200,'Field note 87: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,0,0,0,'[]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (166,'run_m9guf1c03let8c7r','-1009000001',1292,1745866800,'Field note 292: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,1,0,0,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (167,'run_m9guf1c03let8c7r','-1009000002',1075,1745978400,'Field note 75: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,0,0,1,'[]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (168,'run_m9guf1c03let8c7r','-1009000002',1147,1745938800,'Field note 147: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,0,1,0,'[]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (169,'run_m9guf1c03let8c7r','-1009000001',1216,1745906400,'Field note 216: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,0,0,0,'["https://example.org/note/216","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (170,'run_m9guf1c03let8c7r','-1009000002',1279,1745874000,'Field note 279: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,0,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (171,'run_m9guf1c03let8c7r','-1009000001',1130,1745949600,'Field note 130: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,1,0,1,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (172,'run_m9guf1c03let8c7r','-1009000002',1005,1746014400,'Field note 5: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,2,0,1,'[]','drop','link_only',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (173,'run_m9guf1c03let8c7r','-1009000002',1041,1745996400,'Field note 41: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,2,0,0,'[]','drop','too_short',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (174,'run_m9guf1c03let8c7r','-1009000002',1083,1745974800,'Field note 83: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,2,0,0,'[]','drop','ad_pattern',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (175,'run_m9guf1c03let8c7r','-1009000001',1022,1746003600,'Наблюдение 22: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',200,1,0,0,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (176,'run_m9guf1c03let8c7r','-1009000002',1051,1745989200,'Field note 51: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,0,0,0,'[]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (177,'run_m9guf1c03let8c7r','-1009000001',1310,1745856000,'Field note 310: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,1,0,1,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (178,'run_m9guf1c03let8c7r','-1009000001',1042,1745992800,'Field note 42: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,0,1,0,'["https://example.org/note/42","https://example.org/\"q\""]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (179,'run_m9guf1c03let8c7r','-1009000001',1034,1746000000,'Field note 34: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,1,0,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (180,'run_m9guf1c03let8c7r','-1009000002',1175,1745924400,'Field note 175: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,1,1,1,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (181,'run_m9guf1c03let8c7r','-1009000001',1124,1745953200,'Field note 124: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,1,0,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (182,'run_m9guf1c03let8c7r','-1009000001',1318,1745852400,'Field note 318: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,0,0,0,'["https://example.org/note/318","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (183,'run_m9guf1c03let8c7r','-1009000001',1020,1746007200,'Field note 20: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,2,0,1,'[]','drop','low_views',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (184,'run_m9guf1c03let8c7r','-1009000002',1227,1745899200,'Field note 227: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,2,0,0,'[]','drop','forward',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (185,'run_m9guf1c03let8c7r','-1009000002',1065,1745982000,'Field note 65: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,2,0,1,'[]','drop','link_only',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (186,'run_m9guf1c03let8c7r','-1009000002',1149,1745938800,'Field note 149: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,2,0,0,'[]','drop','near_duplicate',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (187,'run_m9guf1c03let8c7r','-1009000001',1092,1745967600,'Field note 92: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,2,0,0,'[]','drop','no_text',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (188,'run_m9guf1c03let8c7r','-1009000001',1168,1745928000,'Field note 168: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,0,1,0,'["https://example.org/note/168","https://example.org/\"q\""]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (189,'run_m9guf1c03let8c7r','-1009000001',1106,1745960400,'Field note 106: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,1,0,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (190,'run_m9guf1c03let8c7r','-1009000002',1117,1745956800,'Field note 117: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,0,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (191,'run_m9guf1c03let8c7r','-1009000002',1209,1745910000,'Наблюдение 209: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',150,2,0,0,'[]','drop','near_duplicate',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (192,'run_m9guf1c03let8c7r','-1009000001',1282,1745870400,'Field note 282: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,0,0,0,'["https://example.org/note/282","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (193,'run_m9guf1c03let8c7r','-1009000002',1057,1745985600,'Field note 57: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,0,0,0,'[]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (194,'run_m9guf1c03let8c7r','-1009000001',1240,1745892000,'Field note 240: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,0,0,1,'["https://example.org/note/240","https://example.org/\"q\""]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (195,'run_m9guf1c03let8c7r','-1009000001',1112,1745956800,'Field note 112: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,1,1,0,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (196,'run_m9guf1c03let8c7r','-1009000002',1071,1745978400,'Field note 71: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,2,0,0,'[]','drop','too_short',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (197,'run_m9guf1c03let8c7r','-1009000002',1129,1745949600,'Field note 129: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,0,0,0,'[]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (198,'run_m9guf1c03let8c7r','-1009000001',1158,1745935200,'Field note 158: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,2,0,0,'[]','drop','emoji_or_punctuation_only',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (199,'run_m9guf1c03let8c7r','-1009000001',1070,1745978400,'Field note 70: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,1,1,1,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (200,'run_m9guf1c03let8c7r','-1009000002',1245,1745888400,'Field note 245: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,2,1,1,'[]','drop','link_only',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (201,'run_m9guf1c03let8c7r','-1009000002',1153,1745938800,'Field note 153: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,0,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (202,'run_m9guf1c03let8c7r','-1009000001',1170,1745928000,'Field note 170: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,2,0,1,'[]','drop','low_views',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (203,'run_m9guf1c03let8c7r','-1009000002',1053,1745989200,'Field note 53: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,2,0,0,'[]','drop','ad_pattern',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (204,'run_m9guf1c03let8c7r','-1009000002',1203,1745910000,'Field note 203: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,2,1,0,'[]','drop','ad_pattern',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (205,'run_m9guf1c03let8c7r','-1009000002',1037,1745996400,'Field note 37: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,1,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (206,'run_m9guf1c03let8c7r','-1009000002',1045,1745992800,'Field note 45: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,0,0,1,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (207,'run_m9guf1c03let8c7r','-1009000001',1232,1745895600,'Field note 232: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,1,0,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (208,'run_m9guf1c03let8c7r','-1009000001',1094,1745967600,'Field note 94: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,1,0,0,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (209,'run_m9guf1c03let8c7r','-1009000002',1127,1745949600,'Field note 127: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,1,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (210,'run_m9guf1c03let8c7r','-1009000002',1273,1745874000,'Field note 273: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,0,1,0,'[]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (211,'run_m9guf1c03let8c7r','-1009000002',1195,1745917200,'Field note 195: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,0,0,1,'[]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (212,'run_m9guf1c03let8c7r','-1009000002',1201,1745913600,'Field note 201: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,0,0,0,'[]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (213,'run_m9guf1c03let8c7r','-1009000002',1289,1745866800,'Field note 289: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,1,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (214,'run_m9guf1c03let8c7r','-1009000001',1058,1745985600,'Field note 58: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,1,0,0,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (215,'run_m9guf1c03let8c7r','-1009000001',1304,1745859600,'Field note 304: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,1,0,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (216,'run_m9guf1c03let8c7r','-1009000001',1172,1745928000,'Field note 172: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,1,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (217,'run_m9guf1c03let8c7r','-1009000002',1295,1745863200,'Field note 295: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,1,0,1,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (218,'run_m9guf1c03let8c7r','-1009000002',1073,1745978400,'Field note 73: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,1,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (219,'run_m9guf1c03let8c7r','-1009000002',1115,1745956800,'Field note 115: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,1,0,1,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (220,'run_m9guf1c03let8c7r','-1009000002',1043,1745992800,'Field note 43: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,1,0,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (221,'run_m9guf1c03let8c7r','-1009000001',1160,1745935200,'Field note 160: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,1,0,1,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (222,'run_m9guf1c03let8c7r','-1009000001',1118,1745956800,'Field note 118: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,1,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (223,'run_m9guf1c03let8c7r','-1009000001',1288,1745866800,'Field note 288: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,0,0,0,'["https://example.org/note/288","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (224,'run_m9guf1c03let8c7r','-1009000001',1056,1745985600,'Field note 56: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,2,1,0,'[]','drop','duplicate',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (225,'run_m9guf1c03let8c7r','-1009000002',1135,1745946000,'Field note 135: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,0,0,1,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (226,'run_m9guf1c03let8c7r','-1009000001',1132,1745949600,'Наблюдение 132: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',100,0,0,0,'["https://example.org/note/132","https://example.org/\"q\""]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (227,'run_m9guf1c03let8c7r','-1009000002',1205,1745910000,'Field note 205: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,1,0,1,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (228,'run_m9guf1c03let8c7r','-1009000001',1176,1745924400,'Наблюдение 176: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',100,2,0,0,'[]','drop','duplicate',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (229,'run_m9guf1c03let8c7r','-1009000001',1234,1745895600,'Field note 234: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,0,0,0,'["https://example.org/note/234","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (230,'run_m9guf1c03let8c7r','-1009000002',1163,1745931600,'Field note 163: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,1,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (231,'run_m9guf1c03let8c7r','-1009000002',1263,1745881200,'Field note 263: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,2,0,0,'[]','drop','ad_pattern',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (232,'run_m9guf1c03let8c7r','-1009000001',1140,1745942400,'Field note 140: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,2,1,1,'[]','drop','low_views',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (233,'run_m9guf1c03let8c7r','-1009000002',1003,1746014400,'Field note 3: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,0,0,0,'[]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (234,'run_m9guf1c03let8c7r','-1009000002',1007,1746010800,'Field note 7: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,1,1,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (235,'run_m9guf1c03let8c7r','-1009000001',1314,1745856000,'Field note 314: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,2,0,0,'[]','drop','language',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (236,'run_m9guf1c03let8c7r','-1009000002',1277,1745874000,'Field note 277: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,1,0,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (237,'run_m9guf1c03let8c7r','-1009000001',1156,1745935200,'Field note 156: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,0,0,0,'["https://example.org/note/156","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (238,'run_m9guf1c03let8c7r','-1009000001',1078,1745974800,'Field note 78: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,0,0,0,'["https://example.org/note/78","https://example.org/\"q\""]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (239,'run_m9guf1c03let8c7r','-1009000002',1173,1745928000,'Field note 173: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,2,0,0,'[]','drop','ad_pattern',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (240,'run_m9guf1c03let8c7r','-1009000001',1142,1745942400,'Field note 142: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,1,0,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (241,'run_m9guf1c03let8c7r','-1009000002',1157,1745935200,'Field note 157: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,1,0,0,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (242,'run_m9guf1c03let8c7r','-1009000001',1136,1745946000,'Field note 136: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,1,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (243,'run_m9guf1c03let8c7r','-1009000002',1113,1745956800,'Field note 113: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,2,0,0,'[]','drop','ad_pattern',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (244,'run_m9guf1c03let8c7r','-1009000002',1109,1745960400,'Field note 109: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,1,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (245,'run_m9guf1c03let8c7r','-1009000001',1166,1745931600,'Field note 166: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,1,0,0,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (246,'run_m9guf1c03let8c7r','-1009000002',1039,1745996400,'Field note 39: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,0,0,0,'[]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (247,'run_m9guf1c03let8c7r','-1009000001',1088,1745971200,'Наблюдение 88: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',100,1,0,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (248,'run_m9guf1c03let8c7r','-1009000001',1226,1745899200,'Field note 226: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,1,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (249,'run_m9guf1c03let8c7r','-1009000001',1256,1745884800,'Field note 256: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,1,0,0,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (250,'run_m9guf1c03let8c7r','-1009000001',1008,1746010800,'Field note 8: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,2,0,0,'[]','drop','emoji_or_punctuation_only',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (251,'run_m9guf1c03let8c7r','-1009000002',1213,1745906400,'Field note 213: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,0,0,0,'[]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (252,'run_m9guf1c03let8c7r','-1009000002',1181,1745924400,'Field note 181: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,1,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (253,'run_m9guf1c03let8c7r','-1009000002',1031,1746000000,'Field note 31: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,1,0,0,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (254,'run_m9guf1c03let8c7r','-1009000002',1217,1745902800,'Field note 217: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,1,1,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (255,'run_m9guf1c03let8c7r','-1009000002',1297,1745863200,'Наблюдение 297: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',150,0,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (256,'run_m9guf1c03let8c7r','-1009000002',1033,1746000000,'Наблюдение 33: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',150,0,0,0,'[]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (257,'run_m9guf1c03let8c7r','-1009000001',1278,1745874000,'Field note 278: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,2,0,0,'[]','drop','emoji_or_punctuation_only',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (258,'run_m9guf1c03let8c7r','-1009000002',1267,1745877600,'Field note 267: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,0,0,0,'[]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (259,'run_m9guf1c03let8c7r','-1009000002',1019,1746007200,'Field note 19: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,1,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (260,'run_m9guf1c03let8c7r','-1009000002',1237,1745895600,'Field note 237: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,0,0,0,'[]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (261,'run_m9guf1c03let8c7r','-1009000002',1119,1745953200,'Field note 119: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,2,1,0,'[]','drop','near_duplicate',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (262,'run_m9guf1c03let8c7r','-1009000002',1069,1745982000,'Field note 69: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,0,0,0,'[]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (263,'run_m9guf1c03let8c7r','-1009000002',1179,1745924400,'Field note 179: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,2,0,0,'[]','drop','near_duplicate',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (264,'run_m9guf1c03let8c7r','-1009000001',1196,1745913600,'Field note 196: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,1,1,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (265,'run_m9guf1c03let8c7r','-1009000002',1165,1745931600,'Наблюдение 165: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',150,0,0,1,'[]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (266,'run_m9guf1c03let8c7r','-1009000001',1126,1745949600,'Field note 126: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,0,1,0,'["https://example.org/note/126","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (267,'run_m9guf1c03let8c7r','-1009000001',1030,1746000000,'Field note 30: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,0,0,1,'["https://example.org/note/30","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (268,'run_m9guf1c03let8c7r','-1009000002',1111,1745960400,'Field note 111: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,0,0,0,'[]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (269,'run_m9guf1c03let8c7r','-1009000001',1102,1745964000,'Field note 102: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,0,0,0,'["https://example.org/note/102","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (270,'run_m9guf1c03let8c7r','-1009000001',1044,1745992800,'Наблюдение 44: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',100,2,0,0,'[]','drop','language',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (271,'run_m9guf1c03let8c7r','-1009000001',1182,1745920800,'Field note 182: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,2,1,0,'[]','drop','no_text',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (272,'run_m9guf1c03let8c7r','-1009000001',1100,1745964000,'Field note 100: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,1,0,1,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (273,'run_m9guf1c03let8c7r','-1009000002',1081,1745974800,'Field note 81: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,0,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (274,'run_m9guf1c03let8c7r','-1009000001',1248,1745888400,'Field note 248: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,2,0,0,'[]','drop','emoji_or_punctuation_only',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (275,'run_m9guf1c03let8c7r','-1009000002',1293,1745866800,'Field note 293: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,2,0,0,'[]','drop','ad_pattern',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (276,'run_m9guf1c03let8c7r','-1009000002',1101,1745964000,'Field note 101: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,2,0,0,'[]','drop','too_short',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (277,'run_m9guf1c03let8c7r','-1009000002',1305,1745859600,'Field note 305: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,2,0,1,'[]','drop','link_only',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (278,'run_m9guf1c03let8c7r','-1009000001',1272,1745877600,'Field note 272: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,2,0,0,'[]','drop','no_text',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (279,'run_m9guf1c03let8c7r','-1009000002',1167,1745931600,'Field note 167: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,2,0,0,'[]','drop','forward',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (280,'run_m9guf1c03let8c7r','-1009000002',1233,1745895600,'Field note 233: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,2,0,0,'[]','drop','ad_pattern',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (281,'run_m9guf1c03let8c7r','-1009000002',1017,1746007200,'Field note 17: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,2,0,0,'[]','drop','forward',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (282,'run_m9guf1c03let8c7r','-1009000001',1148,1745938800,'Field note 148: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,1,0,0,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (283,'run_m9guf1c03let8c7r','-1009000001',1122,1745953200,'Field note 122: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,2,0,0,'[]','drop','no_text',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (284,'run_m9guf1c03let8c7r','-1009000001',1120,1745953200,'Field note 120: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,0,0,1,'["https://example.org/note/120","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (285,'run_m9guf1c03let8c7r','-1009000001',1258,1745884800,'Field note 258: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,0,0,0,'["https://example.org/note/258","https://example.org/\"q\""]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (286,'run_m9guf1c03let8c7r','-1009000002',1317,1745852400,'Field note 317: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,2,0,0,'[]','drop','forward',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (287,'run_m9guf1c03let8c7r','-1009000001',1068,1745982000,'Field note 68: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,2,0,0,'[]','drop','emoji_or_punctuation_only',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (288,'run_m9guf1c03let8c7r','-1009000001',1194,1745917200,'Field note 194: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,2,0,0,'[]','drop','language',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (289,'run_m9guf1c03let8c7r','-1009000002',1249,1745888400,'Field note 249: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,0,0,0,'[]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (290,'run_m9guf1c03let8c7r','-1009000002',1299,1745863200,'Field note 299: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,2,0,0,'[]','drop','near_duplicate',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (291,'run_m9guf1c03let8c7r','-1009000001',1004,1746014400,'Field note 4: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,1,0,0,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (292,'run_m9guf1c03let8c7r','-1009000001',1290,1745866800,'Field note 290: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,2,0,1,'[]','drop','low_views',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (293,'run_m9guf1c03let8c7r','-1009000001',1260,1745881200,'Field note 260: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,2,0,1,'[]','drop','low_views',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (294,'run_m9guf1c03let8c7r','-1009000001',1138,1745946000,'Field note 138: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,0,0,0,'["https://example.org/note/138","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (295,'run_m9guf1c03let8c7r','-1009000001',1066,1745982000,'Наблюдение 66: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',200,0,0,0,'["https://example.org/note/66","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (296,'run_m9guf1c03let8c7r','-1009000002',1183,1745920800,'Field note 183: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,0,0,0,'[]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (297,'run_m9guf1c03let8c7r','-1009000001',1302,1745859600,'Field note 302: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,2,0,0,'[]','drop','no_text',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (298,'run_m9guf1c03let8c7r','-1009000001',1090,1745971200,'Field note 90: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,0,0,1,'["https://example.org/note/90","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (299,'run_m9guf1c03let8c7r','-1009000001',1114,1745956800,'Field note 114: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,0,0,0,'["https://example.org/note/114","https://example.org/\"q\""]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (300,'run_m9guf1c03let8c7r','-1009000002',1085,1745971200,'Field note 85: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,1,0,1,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (301,'run_m9guf1c03let8c7r','-1009000001',1084,1745971200,'Field note 84: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,0,1,0,'["https://example.org/note/84","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (302,'run_m9guf1c03let8c7r','-1009000001',1134,1745946000,'Field note 134: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,2,0,0,'[]','drop','language',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (303,'run_m9guf1c03let8c7r','-1009000001',1038,1745996400,'Field note 38: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,2,0,0,'[]','drop','emoji_or_punctuation_only',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (304,'run_m9guf1c03let8c7r','-1009000001',1214,1745906400,'Field note 214: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,1,0,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (305,'run_m9guf1c03let8c7r','-1009000001',1108,1745960400,'Field note 108: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,0,0,0,'["https://example.org/note/108","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (306,'run_m9guf1c03let8c7r','-1009000001',1096,1745967600,'Field note 96: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,0,0,0,'["https://example.org/note/96","https://example.org/\"q\""]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (307,'run_m9guf1c03let8c7r','-1009000002',1255,1745884800,'Field note 255: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,0,0,1,'[]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (308,'run_m9guf1c03let8c7r','-1009000002',1219,1745902800,'Field note 219: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,0,0,0,'[]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (309,'run_m9guf1c03let8c7r','-1009000002',1015,1746007200,'Field note 15: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,0,0,1,'[]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (310,'run_m9guf1c03let8c7r','-1009000001',1026,1746003600,'Field note 26: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,2,0,0,'[]','drop','duplicate',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (311,'run_m9guf1c03let8c7r','-1009000001',1244,1745892000,'Field note 244: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,1,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (312,'run_m9guf1c03let8c7r','-1009000001',1220,1745902800,'Наблюдение 220: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',100,1,0,1,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (313,'run_m9guf1c03let8c7r','-1009000001',1098,1745964000,'Field note 98: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,2,1,0,'[]','drop','emoji_or_punctuation_only',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (314,'run_m9guf1c03let8c7r','-1009000002',1171,1745928000,'Field note 171: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,0,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (315,'run_m9guf1c03let8c7r','-1009000002',1253,1745884800,'Наблюдение 253: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',150,1,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (316,'run_m9guf1c03let8c7r','-1009000002',1193,1745917200,'Field note 193: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,1,0,0,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (317,'run_m9guf1c03let8c7r','-1009000002',1315,1745852400,'Field note 315: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,0,1,1,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (318,'run_m9guf1c03let8c7r','-1009000002',1143,1745942400,'Наблюдение 143: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',250,2,0,0,'[]','drop','ad_pattern',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (319,'run_m9guf1c03let8c7r','-1009000002',1185,1745920800,'Field note 185: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,2,0,1,'[]','drop','link_only',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (320,'run_m9guf1c03let8c7r','-1009000002',1197,1745913600,'Field note 197: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,2,0,0,'[]','drop','forward',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (321,'run_m9guf1c03let8c7r','-1009000002',1121,1745953200,'Наблюдение 121: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',150,1,0,0,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (322,'run_m9guf1c03let8c7r','-1009000001',1054,1745989200,'Field note 54: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,0,0,0,'["https://example.org/note/54","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (323,'run_m9guf1c03let8c7r','-1009000001',1208,1745910000,'Field note 208: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,1,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (324,'run_m9guf1c03let8c7r','-1009000002',1035,1745996400,'Field note 35: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,2,1,1,'[]','drop','link_only',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (325,'run_m9guf1c03let8c7r','-1009000002',1211,1745906400,'Field note 211: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,1,0,0,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (326,'run_m9guf1c03let8c7r','-1009000001',1152,1745938800,'Field note 152: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,2,0,0,'[]','drop','no_text',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (327,'run_m9guf1c03let8c7r','-1009000001',1076,1745978400,'Field note 76: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,1,0,0,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (328,'run_m9guf1c03let8c7r','-1009000002',1271,1745877600,'Field note 271: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,1,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (329,'run_m9guf1c03let8c7r','-1009000002',1191,1745917200,'Field note 191: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,2,0,0,'[]','drop','too_short',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (330,'run_m9guf1c03let8c7r','-1009000002',1123,1745953200,'Field note 123: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,0,0,0,'[]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (331,'run_m9guf1c03let8c7r','-1009000002',1309,1745856000,'Field note 309: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,0,0,0,'[]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (332,'run_m9guf1c03let8c7r','-1009000002',1107,1745960400,'Field note 107: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,2,0,0,'[]','drop','forward',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (333,'run_m9guf1c03let8c7r','-1009000002',1103,1745964000,'Field note 103: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,1,0,0,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (334,'run_m9guf1c03let8c7r','-1009000002',1133,1745946000,'Field note 133: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,1,1,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (335,'run_m9guf1c03let8c7r','-1009000001',1080,1745974800,'Field note 80: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,2,0,1,'[]','drop','low_views',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (336,'run_m9guf1c03let8c7r','-1009000001',1284,1745870400,'Field note 284: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,2,0,0,'[]','drop','language',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (337,'run_m9guf1c03let8c7r','-1009000002',1091,1745967600,'Field note 91: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,1,1,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (338,'run_m9guf1c03let8c7r','-1009000002',1155,1745935200,'Field note 155: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,2,0,1,'[]','drop','link_only',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (339,'run_m9guf1c03let8c7r','-1009000002',1235,1745895600,'Field note 235: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,1,0,1,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (340,'run_m9guf1c03let8c7r','-1009000001',1238,1745892000,'Field note 238: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,1,1,0,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (341,'run_m9guf1c03let8c7r','-1009000002',1063,1745982000,'Field note 63: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,0,1,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (342,'run_m9guf1c03let8c7r','-1009000001',1222,1745902800,'Field note 222: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,0,0,0,'["https://example.org/note/222","https://example.org/\"q\""]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (343,'run_m9guf1c03let8c7r','-1009000001',1186,1745920800,'Field note 186: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,0,0,0,'["https://example.org/note/186","https://example.org/\"q\""]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (344,'run_m9guf1c03let8c7r','-1009000001',1048,1745992800,'Field note 48: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,0,0,0,'["https://example.org/note/48","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (345,'run_m9guf1c03let8c7r','-1009000002',1161,1745931600,'Field note 161: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,2,1,0,'[]','drop','too_short',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (346,'run_m9guf1c03let8c7r','-1009000002',1055,1745989200,'Наблюдение 55: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',250,1,0,1,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (347,'run_m9guf1c03let8c7r','-1009000001',1296,1745863200,'Field note 296: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,2,0,0,'[]','drop','duplicate',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (348,'run_m9guf1c03let8c7r','-1009000002',1139,1745946000,'Field note 139: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,1,0,0,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (349,'run_m9guf1c03let8c7r','-1009000002',1247,1745888400,'Field note 247: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,1,0,0,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (350,'run_m9guf1c03let8c7r','-1009000001',1262,1745881200,'Field note 262: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,1,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (351,'run_m9guf1c03let8c7r','-1009000002',1079,1745974800,'Field note 79: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,1,0,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (352,'run_m9guf1c03let8c7r','-1009000001',1200,1745913600,'Field note 200: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,2,0,1,'[]','drop','low_views',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (353,'run_m9guf1c03let8c7r','-1009000001',1236,1745895600,'Field note 236: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,2,0,0,'[]','drop','duplicate',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (354,'run_m9guf1c03let8c7r','-1009000002',1021,1746003600,'Field note 21: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,0,1,0,'[]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (355,'run_m9guf1c03let8c7r','-1009000001',1164,1745931600,'Field note 164: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,2,0,0,'[]','drop','language',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (356,'run_m9guf1c03let8c7r','-1009000002',1001,1746014400,'Field note 1: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,1,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (357,'run_m9guf1c03let8c7r','-1009000001',1230,1745899200,'Field note 230: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,2,0,1,'[]','drop','low_views',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (358,'run_m9guf1c03let8c7r','-1009000002',1077,1745974800,'Наблюдение 77: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',150,2,1,0,'[]','drop','forward',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (359,'run_m9guf1c03let8c7r','-1009000001',1298,1745863200,'Field note 298: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,1,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (360,'run_m9guf1c03let8c7r','-1009000001',1180,1745924400,'Field note 180: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,0,0,1,'["https://example.org/note/180","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (361,'run_m9guf1c03let8c7r','-1009000001',1188,1745920800,'Field note 188: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,2,0,0,'[]','drop','emoji_or_punctuation_only',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (362,'run_m9guf1c03let8c7r','-1009000001',1276,1745874000,'Field note 276: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,0,0,0,'["https://example.org/note/276","https://example.org/\"q\""]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (363,'run_m9guf1c03let8c7r','-1009000002',1105,1745960400,'Field note 105: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,0,1,1,'[]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (364,'run_m9guf1c03let8c7r','-1009000001',1014,1746007200,'Field note 14: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,2,1,0,'[]','drop','language',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (365,'run_m9guf1c03let8c7r','-1009000001',1016,1746007200,'Field note 16: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,1,0,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (366,'run_m9guf1c03let8c7r','-1009000002',1319,1745852400,'Наблюдение 319: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',250,1,0,0,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (367,'run_m9guf1c03let8c7r','-1009000001',1006,1746014400,'Field note 6: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,0,0,0,'["https://example.org/note/6","https://example.org/\"q\""]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (368,'run_m9guf1c03let8c7r','-1009000002',1301,1745859600,'Field note 301: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,1,1,0,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (369,'run_m9guf1c03let8c7r','-1009000002',1099,1745964000,'Наблюдение 99: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',250,0,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (370,'run_m9guf1c03let8c7r','-1009000001',1192,1745917200,'Field note 192: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,0,0,0,'["https://example.org/note/192","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (371,'run_m9guf1c03let8c7r','-1009000002',1225,1745899200,'Field note 225: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,0,0,1,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (372,'run_m9guf1c03let8c7r','-1009000001',1104,1745964000,'Field note 104: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,2,0,0,'[]','drop','language',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (373,'run_m9guf1c03let8c7r','-1009000001',1036,1745996400,'Field note 36: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,0,0,0,'["https://example.org/note/36","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (374,'run_m9guf1c03let8c7r','-1009000002',1251,1745888400,'Field note 251: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,2,0,0,'[]','drop','too_short',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (375,'run_m9guf1c03let8c7r','-1009000001',1184,1745920800,'Field note 184: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,1,0,0,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (376,'run_m9guf1c03let8c7r','-1009000002',1187,1745920800,'Наблюдение 187: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',250,1,0,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (377,'run_m9guf1c03let8c7r','-1009000002',1027,1746003600,'Field note 27: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,0,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (378,'run_m9guf1c03let8c7r','-1009000002',1061,1745985600,'Field note 61: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,1,0,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (379,'run_m9guf1c03let8c7r','-1009000001',1162,1745931600,'Field note 162: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,0,0,0,'["https://example.org/note/162","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (380,'run_m9guf1c03let8c7r','-1009000001',1032,1746000000,'Field note 32: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,2,0,0,'[]','drop','no_text',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (381,'run_m9guf1c03let8c7r','-1009000002',1257,1745884800,'Field note 257: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,2,0,0,'[]','drop','forward',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (382,'run_m9guf1c03let8c7r','-1009000002',1283,1745870400,'Field note 283: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,1,0,0,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (383,'run_m9guf1c03let8c7r','-1009000002',1215,1745906400,'Field note 215: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,2,0,1,'[]','drop','link_only',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (384,'run_m9guf1c03let8c7r','-1009000001',1110,1745960400,'Наблюдение 110: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',200,2,0,1,'[]','drop','low_views',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (385,'run_m9guf1c03let8c7r','-1009000001',1052,1745989200,'Field note 52: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,1,0,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (386,'run_m9guf1c03let8c7r','-1009000002',1013,1746010800,'Field note 13: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,1,0,0,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (387,'run_m9guf1c03let8c7r','-1009000002',1231,1745895600,'Наблюдение 231: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',250,0,1,0,'[]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (388,'run_m9guf1c03let8c7r','-1009000001',1210,1745906400,'Field note 210: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,0,1,1,'["https://example.org/note/210","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (389,'run_m9guf1c03let8c7r','-1009000001',1046,1745992800,'Field note 46: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,1,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (390,'run_m9guf1c03let8c7r','-1009000002',1199,1745913600,'Field note 199: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,1,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (391,'run_m9guf1c03let8c7r','-1009000001',1198,1745913600,'Наблюдение 198: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',200,0,0,0,'["https://example.org/note/198","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (392,'run_m9guf1c03let8c7r','-1009000002',1089,1745971200,'Field note 89: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,2,0,0,'[]','drop','near_duplicate',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (393,'run_m9guf1c03let8c7r','-1009000002',1067,1745982000,'Field note 67: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,1,0,0,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (394,'run_m9guf1c03let8c7r','-1009000001',1040,1745996400,'Field note 40: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,1,0,1,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (395,'run_m9guf1c03let8c7r','-1009000001',1190,1745917200,'Field note 190: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,1,0,1,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (396,'run_m9guf1c03let8c7r','-1009000002',1023,1746003600,'Field note 23: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,2,0,0,'[]','drop','ad_pattern',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (397,'run_m9guf1c03let8c7r','-1009000002',1189,1745917200,'Field note 189: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,0,1,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (398,'run_m9guf1c03let8c7r','-1009000002',1239,1745892000,'Field note 239: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,2,0,0,'[]','drop','near_duplicate',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (399,'run_m9guf1c03let8c7r','-1009000001',1082,1745974800,'Field note 82: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,1,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (400,'run_m9guf1c03let8c7r','-1009000001',1174,1745928000,'Field note 174: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,0,0,0,'["https://example.org/note/174","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (401,'run_m9guf1c03let8c7r','-1009000001',1144,1745942400,'Field note 144: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,0,0,0,'["https://example.org/note/144","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (402,'run_m9guf1c03let8c7r','-1009000002',1259,1745881200,'Field note 259: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,1,1,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (403,'run_m9guf1c03let8c7r','-1009000002',1169,1745928000,'Field note 169: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,1,0,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (404,'run_m9guf1c03let8c7r','-1009000002',1095,1745967600,'Field note 95: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,2,0,1,'[]','drop','link_only',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (405,'run_m9guf1c03let8c7r','-1009000001',1268,1745877600,'Field note 268: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,1,0,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (406,'run_m9guf1c03let8c7r','-1009000001',1270,1745877600,'Field note 270: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,0,0,1,'["https://example.org/note/270","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (407,'run_m9guf1c03let8c7r','-1009000002',1221,1745902800,'Field note 221: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,2,0,0,'[]','drop','too_short',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (408,'run_m9guf1c03let8c7r','-1009000001',1116,1745956800,'Field note 116: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,2,0,0,'[]','drop','duplicate',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (409,'run_m9guf1c03let8c7r','-1009000002',1177,1745924400,'Field note 177: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,0,0,0,'[]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (410,'run_m9guf1c03let8c7r','-1009000002',1047,1745992800,'Field note 47: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,2,0,0,'[]','drop','forward',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (411,'run_m9guf1c03let8c7r','-1009000002',1303,1745859600,'Field note 303: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,0,0,0,'[]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (412,'run_m9guf1c03let8c7r','-1009000001',1224,1745899200,'Field note 224: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,2,1,0,'[]','drop','language',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (413,'run_m9guf1c03let8c7r','-1009000001',1050,1745989200,'Field note 50: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,2,0,1,'[]','drop','low_views',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (414,'run_m9guf1c03let8c7r','-1009000002',1229,1745899200,'Field note 229: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,1,0,0,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (415,'run_m9guf1c03let8c7r','-1009000001',1246,1745888400,'Field note 246: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,0,0,0,'["https://example.org/note/246","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (416,'run_m9guf1c03let8c7r','-1009000002',1291,1745866800,'Field note 291: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,0,0,0,'[]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (417,'run_m9guf1c03let8c7r','-1009000001',1202,1745913600,'Field note 202: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,1,0,0,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (418,'run_m9guf1c03let8c7r','-1009000001',1128,1745949600,'Field note 128: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,2,0,0,'[]','drop','emoji_or_punctuation_only',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (419,'run_m9guf1c03let8c7r','-1009000002',1131,1745949600,'Field note 131: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,2,0,0,'[]','drop','too_short',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (420,'run_m9guf1c03let8c7r','-1009000001',1286,1745870400,'Наблюдение 286: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',200,1,0,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (421,'run_m9guf1c03let8c7r','-1009000002',1049,1745989200,'Field note 49: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,1,1,0,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (422,'run_m9guf1c03let8c7r','-1009000001',1150,1745938800,'Field note 150: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,0,0,1,'["https://example.org/note/150","https://example.org/\"q\""]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (423,'run_m9guf1c03let8c7r','-1009000001',1012,1746010800,'Field note 12: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,0,0,0,'["https://example.org/note/12","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (424,'run_m9guf1c03let8c7r','-1009000001',1266,1745877600,'Field note 266: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,2,1,0,'[]','drop','duplicate',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (425,'run_m9guf1c03let8c7r','-1009000002',1269,1745877600,'Field note 269: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,2,0,0,'[]','drop','near_duplicate',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (426,'run_m9guf1c03let8c7r','-1009000001',1204,1745910000,'Field note 204: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,0,0,0,'["https://example.org/note/204","https://example.org/\"q\""]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (427,'run_m9guf1c03let8c7r','-1009000002',1097,1745967600,'Field note 97: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,1,0,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (428,'run_m9guf1c03let8c7r','-1009000001',1010,1746010800,'Field note 10: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,1,0,1,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (429,'run_m9guf1c03let8c7r','-1009000001',1178,1745924400,'Field note 178: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,1,0,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (430,'run_m9guf1c03let8c7r','-1009000001',1064,1745982000,'Field note 64: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,1,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (431,'run_m9guf1c03let8c7r','-1009000002',1207,1745910000,'Field note 207: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,0,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (432,'run_m9guf1c03let8c7r','-1009000001',1074,1745978400,'Field note 74: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,2,0,0,'[]','drop','language',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (433,'run_m9guf1c03let8c7r','-1009000002',1313,1745856000,'Field note 313: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,1,0,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (434,'run_m9guf1c03let8c7r','-1009000001',1154,1745935200,'Наблюдение 154: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',200,1,1,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (435,'run_m9guf1c03let8c7r','-1009000001',1264,1745881200,'Наблюдение 264: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',100,0,0,0,'["https://example.org/note/264","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (436,'run_m9guf1c03let8c7r','-1009000002',1125,1745953200,'Field note 125: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,2,0,1,'[]','drop','link_only',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (437,'run_m9guf1c03let8c7r','-1009000002',1265,1745881200,'Field note 265: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,1,0,1,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (438,'run_m9guf1c03let8c7r','-1009000002',1275,1745874000,'Наблюдение 275: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',250,2,0,1,'[]','drop','link_only',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (439,'run_m9guf1c03let8c7r','-1009000001',1024,1746003600,'Field note 24: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,0,0,0,'["https://example.org/note/24","https://example.org/\"q\""]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (440,'run_m9i9uw000ushe1z8','-1009000001',1002,1746014400,'Field note 2: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,2,0,0,'[]','drop','no_text',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (441,'run_m9i9uw000ushe1z8','-1009000001',1003,1746010800,'Field note 3: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,0,0,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (442,'run_m9i9uw000ushe1z8','-1009000001',1008,1746007200,'Field note 8: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,2,0,0,'[]','drop','emoji_or_punctuation_only',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (443,'run_m9i9uw000ushe1z8','-1009000001',1006,1746007200,'Field note 6: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,0,0,0,'["https://example.org/note/6","https://example.org/\"q\""]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (444,'run_m9i9uw000ushe1z8','-1009000001',1005,1746010800,'Field note 5: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,2,0,1,'[]','drop','link_only',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (445,'run_m9i9uw000ushe1z8','-1009000001',1000,1746014400,'Наблюдение 0: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',100,0,1,1,'["https://example.org/note/0","https://example.org/\"q\""]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (446,'run_m9i9uw000ushe1z8','-1009000001',1004,1746010800,'Field note 4: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,1,0,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (447,'run_m9i9uw000ushe1z8','-1009000001',1001,1746014400,'Field note 1: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,1,0,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (448,'run_m9i9uw000ushe1z8','-1009000001',1007,1746007200,'Field note 7: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,1,1,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (449,'run_m9jpaqo0q52b36po','-1009000002',1010,1746007200,'Field note 10: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,1,0,1,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}','{"keep":true,"gist":"Invented gist 10: the tide was low.","topic":"field notes","importance":3}');
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (450,'run_m9jpaqo0q52b36po','-1009000002',1007,1746010800,'Field note 7: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,1,1,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (451,'run_m9jpaqo0q52b36po','-1009000001',1005,1746010800,'Field note 5: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,2,0,1,'[]','drop','link_only',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (452,'run_m9jpaqo0q52b36po','-1009000002',1004,1746014400,'Field note 4: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,1,0,0,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (453,'run_m9jpaqo0q52b36po','-1009000001',1008,1746010800,'Field note 8: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,2,0,0,'[]','drop','emoji_or_punctuation_only',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (454,'run_m9jpaqo0q52b36po','-1009000002',1016,1746003600,'Field note 16: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,1,0,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (455,'run_m9jpaqo0q52b36po','7003',1006,1746010800,'Field note 6: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,0,0,0,'["https://example.org/note/6","https://example.org/\"q\""]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (456,'run_m9jpaqo0q52b36po','-1009000002',1001,1746014400,'Field note 1: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,1,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}','{"keep":false,"gist":"Invented gist 1: the tide was low.","topic":"field notes","importance":3}');
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (457,'run_m9jpaqo0q52b36po','-1009000001',1014,1746007200,'Field note 14: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,2,1,0,'[]','drop','language',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (458,'run_m9jpaqo0q52b36po','7003',1012,1746007200,'Field note 12: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,0,0,0,'["https://example.org/note/12","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (459,'run_m9jpaqo0q52b36po','-1009000002',1013,1746007200,'Field note 13: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,1,0,0,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (460,'run_m9jpaqo0q52b36po','7003',1015,1746003600,'Field note 15: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,0,0,1,'[]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (461,'run_m9jpaqo0q52b36po','-1009000001',1020,1746000000,'Field note 20: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,2,0,1,'[]','drop','low_views',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (462,'run_m9jpaqo0q52b36po','-1009000001',1011,1746007200,'Наблюдение 11: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',250,2,0,0,'[]','drop','too_short',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (463,'run_m9jpaqo0q52b36po','-1009000001',1017,1746003600,'Field note 17: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,2,0,0,'[]','drop','forward',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (464,'run_m9jpaqo0q52b36po','-1009000001',1002,1746014400,'Field note 2: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,2,0,0,'[]','drop','no_text',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (465,'run_m9jpaqo0q52b36po','-1009000002',1019,1746003600,'Field note 19: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,1,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}','{"keep":true,"gist":"Invented gist 19: the tide was low.","topic":"field notes","importance":3}');
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (466,'run_m9jpaqo0q52b36po','7003',1003,1746014400,'Field note 3: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,0,0,0,'[]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (467,'run_m9jpaqo0q52b36po','7003',1018,1746003600,'Field note 18: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,0,0,0,'["https://example.org/note/18","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}','{"keep":true,"gist":"Invented gist 18: the tide was low.","topic":"field notes","importance":2}');
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (468,'run_m9jpaqo0q52b36po','7003',1009,1746010800,'Field note 9: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,0,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}','{"keep":false,"gist":"Invented gist 9: the tide was low.","topic":"field notes","importance":2}');
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (469,'run_m9jpaqo0q52b36po','7003',1000,1746014400,'Наблюдение 0: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',100,0,1,1,'["https://example.org/note/0","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (470,'run_m9nzmao0rurub960','-1009000001',1008,1746007200,'Field note 8: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,2,0,0,'[]','drop','emoji_or_punctuation_only',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (471,'run_m9nzmao0rurub960','-1009000001',1000,1746014400,'Наблюдение 0: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',100,0,1,1,'["https://example.org/note/0","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (472,'run_m9nzmao0rurub960','7003',1009,1746007200,'Field note 9: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,0,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}','{"keep":false,"gist":"Invented gist 9: the tide was low.","topic":"field notes","importance":2}');
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (473,'run_m9nzmao0rurub960','-1009000001',1004,1746010800,'Field note 4: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,1,0,0,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (474,'run_m9nzmao0rurub960','-1009000001',1016,1746000000,'Field note 16: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,1,0,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (475,'run_m9nzmao0rurub960','7003',1005,1746010800,'Field note 5: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,2,0,1,'[]','drop','link_only',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (476,'run_m9nzmao0rurub960','-1009000001',1012,1746003600,'Field note 12: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,0,0,0,'["https://example.org/note/12","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (477,'run_m9nzmao0rurub960','7003',1001,1746014400,'Field note 1: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,1,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}','{"keep":false,"gist":"Invented gist 1: the tide was low.","topic":"field notes","importance":3}');
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (478,'run_m9nzmao0rurub960','7003',1011,1746007200,'Наблюдение 11: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',250,2,0,0,'[]','drop','too_short',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (479,'run_m9nzmao0rurub960','7003',1013,1746003600,'Field note 13: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,1,0,0,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (480,'run_m9nzmao0rurub960','7003',1003,1746014400,'Field note 3: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,0,0,0,'[]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (481,'run_m9nzmao0rurub960','-1009000001',1006,1746010800,'Field note 6: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,0,0,0,'["https://example.org/note/6","https://example.org/\"q\""]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (482,'run_m9nzmao0rurub960','7003',1017,1746000000,'Field note 17: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,2,0,0,'[]','drop','forward',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (483,'run_m9nzmao0rurub960','7003',1015,1746003600,'Field note 15: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,0,0,1,'[]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_error"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (484,'run_m9nzmao0rurub960','-1009000001',1002,1746014400,'Field note 2: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,2,0,0,'[]','drop','no_text',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (485,'run_m9nzmao0rurub960','-1009000001',1010,1746007200,'Field note 10: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,1,0,1,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}','{"keep":true,"gist":"Invented gist 10: the tide was low.","topic":"field notes","importance":3}');
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (486,'run_m9nzmao0rurub960','-1009000001',1014,1746003600,'Field note 14: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,2,1,0,'[]','drop','language',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (487,'run_m9nzmao0rurub960','7003',1007,1746010800,'Field note 7: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,1,1,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (488,'run_m9o1rgg05kvfmuhz','-1009000001',1002,1746014400,'Field note 2: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,2,0,0,'[]','drop','no_text',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (489,'run_m9o1rgg05kvfmuhz','-1009000001',1000,1746014400,'Наблюдение 0: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',100,0,1,1,'["https://example.org/note/0","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.1,"signal":0.9,"kind":"off_topic","keep":false,"reason":"jev_off_topic"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (490,'run_m9o1rgg05kvfmuhz','-1009000001',1004,1746010800,'Field note 4: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,1,0,0,'[]','keep',NULL,'{"relevance":0.1,"signal":0.9,"kind":"off_topic","keep":false,"reason":"jev_off_topic"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (491,'run_m9o1rgg05kvfmuhz','-1009000001',1006,1746007200,'Field note 6: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,0,0,0,'["https://example.org/note/6","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.1,"signal":0.9,"kind":"off_topic","keep":false,"reason":"jev_off_topic"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (492,'run_m9o1rgg05kvfmuhz','-1009000001',1003,1746010800,'Field note 3: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,0,0,0,'[]','keep',NULL,'{"relevance":0.8,"signal":0.9,"kind":"promotion","keep":false,"reason":"jev_promotion"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (493,'run_m9o1rgg05kvfmuhz','-1009000001',1001,1746014400,'Field note 1: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,1,0,0,'[]','keep',NULL,'{"relevance":0.8,"signal":0.9,"kind":"promotion","keep":false,"reason":"jev_promotion"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (494,'run_m9o1rgg05kvfmuhz','-1009000001',1005,1746010800,'Field note 5: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,2,0,1,'[]','drop','link_only',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (495,'run_m9qui000f8i4uoc0','7003',1018,1746003600,'Field note 18: the low tide showed an anemone, a limpet and ''two'' small crabs. Edited: three.',207,0,0,0,'["https://example.org/note/18","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.75,"signal":0.55,"kind":null,"keep":true,"reason":null}','{"keep":true,"gist":"Invented gist 18: the tide was low.","topic":"field notes","importance":2}');
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (496,'run_m9qui000f8i4uoc0','-1009000042',1019,1746003600,'Field note 19: the low tide showed an anemone, a limpet and ''two'' small crabs. Edited: three.',257,1,0,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (497,'run_m9qui000f8i4uoc0','-1009000002',1004,1746014400,'Field note 4: the low tide showed an anemone, a limpet and ''two'' small crabs. Edited: three.',107,1,0,0,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (498,'run_m9qui000f8i4uoc0','-1009000002',1000,1746014400,'Наблюдение 0: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',107,0,1,1,'["https://example.org/note/0","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.75,"signal":0.55,"kind":null,"keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (499,'run_m9qui000f8i4uoc0','7003',1010,1746010800,'Field note 10: the low tide showed an anemone, a limpet and ''two'' small crabs. Edited: three.',207,1,0,1,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (500,'run_m9qui000f8i4uoc0','-1009000002',1024,1746000000,'Field note 24: the low tide showed an anemone, a limpet and ''two'' small crabs. Edited: three.',107,0,0,0,'["https://example.org/note/24","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.2,"signal":0.8,"kind":"news","keep":false,"reason":"jev_off_topic"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (501,'run_m9qui000f8i4uoc0','-1009000001',1029,1746000000,'Field note 29: the low tide showed an anemone, a limpet and ''two'' small crabs. Edited: three.',157,2,0,0,'[]','drop','near_duplicate',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (502,'run_m9qui000f8i4uoc0','-1009000002',1020,1746003600,'Field note 20: the low tide showed an anemone, a limpet and ''two'' small crabs. Edited: three.',107,2,0,1,'[]','drop','low_views',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (503,'run_m9qui000f8i4uoc0','-1009000001',1009,1746010800,'Field note 9: the low tide showed an anemone, a limpet and ''two'' small crabs. Edited: three.',157,0,0,0,'[]','keep',NULL,'{"relevance":0.75,"signal":0.55,"kind":null,"keep":true,"reason":null}','{"keep":false,"gist":"Invented gist 9: the tide was low.","topic":"field notes","importance":2}');
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (504,'run_m9qui000f8i4uoc0','-1009000042',1007,1746010800,'Field note 7: the low tide showed an anemone, a limpet and ''two'' small crabs. Edited: three.',257,1,1,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}','{"keep":true,"gist":"Invented gist 7: the tide was low.","topic":"field notes","importance":3}');
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (505,'run_m9qui000f8i4uoc0','-1009000002',1032,1745996400,'Field note 32: the low tide showed an anemone, a limpet and ''two'' small crabs. Edited: three.',107,2,0,0,'[]','drop','no_text',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (506,'run_m9qui000f8i4uoc0','7003',1014,1746007200,'Field note 14: the low tide showed an anemone, a limpet and ''two'' small crabs. Edited: three.',207,2,1,0,'[]','drop','language',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (507,'run_m9qui000f8i4uoc0','-1009000042',1015,1746007200,'Field note 15: the low tide showed an anemone, a limpet and ''two'' small crabs. Edited: three.',257,0,0,1,'[]','keep',NULL,'{"relevance":0.2,"signal":0.8,"kind":"news","keep":false,"reason":"jev_off_topic"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (508,'run_m9qui000f8i4uoc0','-1009000042',1031,1745996400,'Field note 31: the low tide showed an anemone, a limpet and ''two'' small crabs. Edited: three.',257,1,0,0,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (509,'run_m9qui000f8i4uoc0','-1009000042',1027,1746000000,'Field note 27: the low tide showed an anemone, a limpet and ''two'' small crabs. Edited: three.',257,0,0,0,'[]','keep',NULL,'{"relevance":0.75,"signal":0.55,"kind":null,"keep":true,"reason":null}','{"keep":true,"gist":"Invented gist 27: the tide was low.","topic":"field notes","importance":2}');
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (510,'run_m9qui000f8i4uoc0','7003',1030,1745996400,'Field note 30: the low tide showed an anemone, a limpet and ''two'' small crabs. Edited: three.',207,0,0,1,'["https://example.org/note/30","https://example.org/\"q\""]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_refusal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (511,'run_m9qui000f8i4uoc0','-1009000042',1039,1745992800,'Field note 39: the low tide showed an anemone, a limpet and ''two'' small crabs. Edited: three.',257,0,0,0,'[]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_refusal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (512,'run_m9qui000f8i4uoc0','7003',1034,1745996400,'Field note 34: the low tide showed an anemone, a limpet and ''two'' small crabs. Edited: three.',207,1,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}','{"keep":true,"gist":"Invented gist 34: the tide was low.","topic":"field notes","importance":3}');
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (513,'run_m9qui000f8i4uoc0','-1009000042',1023,1746003600,'Field note 23: the low tide showed an anemone, a limpet and ''two'' small crabs. Edited: three.',257,2,0,0,'[]','drop','ad_pattern',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (514,'run_m9qui000f8i4uoc0','-1009000002',1008,1746010800,'Field note 8: the low tide showed an anemone, a limpet and ''two'' small crabs. Edited: three.',107,2,0,0,'[]','drop','emoji_or_punctuation_only',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (515,'run_m9qui000f8i4uoc0','-1009000042',1011,1746010800,'Наблюдение 11: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',257,2,0,0,'[]','drop','too_short',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (516,'run_m9qui000f8i4uoc0','-1009000042',1003,1746014400,'Field note 3: the low tide showed an anemone, a limpet and ''two'' small crabs. Edited: three.',257,0,0,0,'[]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_refusal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (517,'run_m9qui000f8i4uoc0','-1009000001',1021,1746003600,'Field note 21: the low tide showed an anemone, a limpet and ''two'' small crabs. Edited: three.',157,0,1,0,'[]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_refusal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (518,'run_m9qui000f8i4uoc0','-1009000002',1036,1745992800,'Field note 36: the low tide showed an anemone, a limpet and ''two'' small crabs. Edited: three.',107,0,0,0,'["https://example.org/note/36","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.75,"signal":0.55,"kind":null,"keep":true,"reason":null}','{"keep":true,"gist":"Invented gist 36: the tide was low.","topic":"field notes","importance":2}');
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (519,'run_m9qui000f8i4uoc0','-1009000002',1016,1746007200,'Field note 16: the low tide showed an anemone, a limpet and ''two'' small crabs. Edited: three.',107,1,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}','{"keep":true,"gist":"Invented gist 16: the tide was low.","topic":"field notes","importance":3}');
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (520,'run_m9qui000f8i4uoc0','-1009000001',1037,1745992800,'Field note 37: the low tide showed an anemone, a limpet and ''two'' small crabs. Edited: three.',157,1,0,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (521,'run_m9qui000f8i4uoc0','-1009000001',1013,1746007200,'Field note 13: the low tide showed an anemone, a limpet and ''two'' small crabs. Edited: three.',157,1,0,0,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (522,'run_m9qui000f8i4uoc0','-1009000001',1005,1746014400,'Field note 5: the low tide showed an anemone, a limpet and ''two'' small crabs. Edited: three.',157,2,0,1,'[]','drop','link_only',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (523,'run_m9qui000f8i4uoc0','-1009000042',1035,1745996400,'Field note 35: the low tide showed an anemone, a limpet and ''two'' small crabs. Edited: three.',257,2,1,1,'[]','drop','link_only',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (524,'run_m9qui000f8i4uoc0','-1009000001',1001,1746014400,'Field note 1: the low tide showed an anemone, a limpet and ''two'' small crabs. Edited: three.',157,1,0,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (525,'run_m9qui000f8i4uoc0','-1009000001',1033,1745996400,'Наблюдение 33: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',157,0,0,0,'[]','keep',NULL,'{"relevance":0.2,"signal":0.8,"kind":"news","keep":false,"reason":"jev_off_topic"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (526,'run_m9qui000f8i4uoc0','7003',1026,1746000000,'Field note 26: the low tide showed an anemone, a limpet and ''two'' small crabs. Edited: three.',207,2,0,0,'[]','drop','duplicate',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (527,'run_m9qui000f8i4uoc0','7003',1006,1746010800,'Field note 6: the low tide showed an anemone, a limpet and ''two'' small crabs. Edited: three.',207,0,0,0,'["https://example.org/note/6","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.2,"signal":0.8,"kind":"news","keep":false,"reason":"jev_off_topic"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (528,'run_m9qui000f8i4uoc0','7003',1038,1745992800,'Field note 38: the low tide showed an anemone, a limpet and ''two'' small crabs. Edited: three.',207,2,0,0,'[]','drop','emoji_or_punctuation_only',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (529,'run_m9qui000f8i4uoc0','-1009000001',1017,1746007200,'Field note 17: the low tide showed an anemone, a limpet and ''two'' small crabs. Edited: three.',157,2,0,0,'[]','drop','forward',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (530,'run_m9qui000f8i4uoc0','-1009000002',1012,1746007200,'Field note 12: the low tide showed an anemone, a limpet and ''two'' small crabs. Edited: three.',107,0,0,0,'["https://example.org/note/12","https://example.org/\"q\""]','keep',NULL,'{"relevance":0,"signal":0,"kind":null,"keep":false,"reason":"jev_refusal"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (531,'run_m9qui000f8i4uoc0','-1009000002',1028,1746000000,'Field note 28: the low tide showed an anemone, a limpet and ''two'' small crabs. Edited: three.',107,1,1,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (532,'run_m9qui000f8i4uoc0','7003',1002,1746014400,'Field note 2: the low tide showed an anemone, a limpet and ''two'' small crabs. Edited: three.',207,2,0,0,'[]','drop','no_text',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (533,'run_m9qui000f8i4uoc0','7003',1022,1746003600,'Наблюдение 22: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',207,1,0,0,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (534,'run_m9qui000f8i4uoc0','-1009000001',1025,1746000000,'Field note 25: the low tide showed an anemone, a limpet and ''two'' small crabs. Edited: three.',157,1,0,1,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}','{"keep":false,"gist":"Invented gist 25: the tide was low.","topic":"field notes","importance":3}');
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (535,'run_m9qui000f8i4uoc0','-1009000001',1,1746014400,'',0,0,0,1,'[]','drop','no_text',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (536,'run_m9qui000f8i4uoc0','-1009000001',2,1746014400,'A long note. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. The tide came in. ',0,0,0,1,'[]','keep',NULL,'{"reason":null,"keep":true,"kind":"opinion","signal":0.6666666666666666,"relevance":0.873415926535898}','{"importance":5,"topic":"field notes","gist":"A long note.","keep":true}');
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (537,'run_m9s9xuo0p4mjph0z','-1009000002',1009,1746007200,'Field note 9: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,0,0,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (538,'run_m9s9xuo0p4mjph0z','-1009000001',1002,1746014400,'Field note 2: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,2,0,0,'[]','drop','no_text',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (539,'run_m9s9xuo0p4mjph0z','-1009000002',1003,1746014400,'Field note 3: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,0,0,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (540,'run_m9s9xuo0p4mjph0z','-1009000002',1005,1746010800,'Field note 5: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,2,0,1,'[]','drop','link_only',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (541,'run_m9s9xuo0p4mjph0z','-1009000002',1007,1746010800,'Field note 7: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,1,1,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (542,'run_m9s9xuo0p4mjph0z','-1009000002',1011,1746007200,'Наблюдение 11: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',250,2,0,0,'[]','drop','too_short',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (543,'run_m9s9xuo0p4mjph0z','-1009000001',1006,1746010800,'Field note 6: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,0,0,0,'["https://example.org/note/6","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (544,'run_m9s9xuo0p4mjph0z','-1009000001',1008,1746007200,'Field note 8: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,2,0,0,'[]','drop','emoji_or_punctuation_only',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (545,'run_m9s9xuo0p4mjph0z','-1009000002',1001,1746014400,'Field note 1: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,1,0,0,'[]','keep',NULL,NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (546,'run_m9s9xuo0p4mjph0z','-1009000001',1000,1746014400,'Наблюдение 0: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',100,0,1,1,'["https://example.org/note/0","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (547,'run_m9s9xuo0p4mjph0z','-1009000001',1004,1746010800,'Field note 4: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,1,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (548,'run_m9s9xuo0p4mjph0z','-1009000001',1010,1746007200,'Field note 10: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,1,0,1,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (549,'run_m9tpdpc0fbxq55cq','-1009000001',1005,1746010800,'Field note 5: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,2,0,1,'[]','drop','link_only',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (550,'run_m9tpdpc0fbxq55cq','-1009000001',1002,1746014400,'Field note 2: the low tide showed an anemone, a limpet and ''two'' small crabs.',200,2,0,0,'[]','drop','no_text',NULL,NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (551,'run_m9tpdpc0fbxq55cq','-1009000001',1001,1746014400,'Field note 1: the low tide showed an anemone, a limpet and ''two'' small crabs.',150,1,0,0,'[]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"analysis","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (552,'run_m9tpdpc0fbxq55cq','-1009000001',1004,1746010800,'Field note 4: the low tide showed an anemone, a limpet and ''two'' small crabs.',100,1,0,0,'[]','keep',NULL,'{"relevance":0.8,"signal":0.7,"kind":"advert","keep":false,"reason":"jev_advert"}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (553,'run_m9tpdpc0fbxq55cq','-1009000001',1000,1746014400,'Наблюдение 0: отлив открыл "новую" заводь 🦀
Вторая строка <b>&</b>.',100,0,1,1,'["https://example.org/note/0","https://example.org/\"q\""]','keep',NULL,'{"relevance":0.92,"signal":0.8,"kind":"news","keep":true,"reason":null}',NULL);
INSERT INTO run_posts (rowid,run_id,channel_tg_id,msg_id,date,text,views,forwards,is_forward,has_media,links_json,prefilter,prefilter_reason,jev_json,llm_json) VALUES (554,'run_m9tpdpc0fbxq55cq','-1009000001',1003,1746010800,'Field note 3: the low tide showed an anemone, a limpet and ''two'' small crabs.',250,0,0,0,'[]','keep',NULL,'{"relevance":0.9,"signal":0.1,"kind":"news","keep":false,"reason":"jev_low_signal"}',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (12,12,'run_m9b4nmo0hpqqthgr',1744275601000,'phase','info','Invented event 0: "step" done','{"step":0,"names":["a","b"]}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (13,13,'run_m9b4nmo0hpqqthgr',1744275602000,'channel','warn','Invented event 1: "step" done',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (14,14,'run_m9b4nmo0hpqqthgr',1744275603000,'posts','error','Invented event 2: "step" done','{"step":2,"names":["a","b"]}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (15,15,'run_m9b4nmo0hpqqthgr',1744275604000,'prefilter','success','Invented event 3: "step" done',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (16,16,'run_m9b4nmo0hpqqthgr',1744275605000,'jev','info','Invented event 4: "step" done','{"step":4,"names":["a","b"]}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (17,17,'run_m9b4nmo0hpqqthgr',1744275606000,'llm','warn','Invented event 5: "step" done',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (18,18,'run_m9b4nmo0hpqqthgr',1744275607000,'expand','error','Invented event 6: "step" done','{"step":6,"names":["a","b"]}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (19,19,'run_m9b4nmo0hpqqthgr',1744275608000,'log','success','Invented event 7: "step" done',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (20,20,'run_m9b4nmo0hpqqthgr',1744275609000,'cost','info','Invented event 8: "step" done','{"step":8,"names":["a","b"]}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (21,21,'run_m9b4nmo0hpqqthgr',1744275610000,'done','warn','Invented event 9: "step" done',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (22,22,'run_m9b4nmo0hpqqthgr',1744275611000,'error','error','Invented event 10: "step" done','{"step":10,"names":["a","b"]}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (23,23,'run_m9dzjc00ilk07dsz',1744448401000,'phase','info','Invented event 0: "step" done','{"step":0,"names":["a","b"]}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (24,24,'run_m9dzjc00ilk07dsz',1744448402000,'channel','warn','Invented event 1: "step" done',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (25,25,'run_m9dzjc00ilk07dsz',1744448403000,'posts','error','Invented event 2: "step" done','{"step":2,"names":["a","b"]}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (26,26,'run_m9dzjc00ilk07dsz',1744448404000,'prefilter','success','Invented event 3: "step" done',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (27,27,'run_m9dzjc00ilk07dsz',1744448405000,'jev','info','Invented event 4: "step" done','{"step":4,"names":["a","b"]}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (28,28,'run_m9dzjc00ilk07dsz',1744448406000,'llm','warn','Invented event 5: "step" done',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (29,29,'run_m9dzjc00ilk07dsz',1744448407000,'expand','error','Invented event 6: "step" done','{"step":6,"names":["a","b"]}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (30,30,'run_m9dzjc00ilk07dsz',1744448408000,'log','success','Invented event 7: "step" done',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (31,31,'run_m9dzjc00ilk07dsz',1744448409000,'cost','info','Invented event 8: "step" done','{"step":8,"names":["a","b"]}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (32,32,'run_m9dzjc00ilk07dsz',1744448410000,'done','warn','Invented event 9: "step" done',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (33,33,'run_m9dzjc00ilk07dsz',1744448411000,'error','error','Invented event 10: "step" done','{"step":10,"names":["a","b"]}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (34,34,'run_m9dzjc00bwgjx7p6',1744448401000,'phase','info','Invented event 0: "step" done','{"step":0,"names":["a","b"]}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (35,35,'run_m9dzjc00bwgjx7p6',1744448402000,'channel','warn','Invented event 1: "step" done',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (36,36,'run_m9dzjc00bwgjx7p6',1744448403000,'posts','error','Invented event 2: "step" done','{"step":2,"names":["a","b"]}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (37,37,'run_m9dzjc00bwgjx7p6',1744448404000,'prefilter','success','Invented event 3: "step" done',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (38,38,'run_m9dzjc00bwgjx7p6',1744448405000,'jev','info','Invented event 4: "step" done','{"step":4,"names":["a","b"]}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (39,39,'run_m9dzjc00bwgjx7p6',1744448406000,'llm','warn','Invented event 5: "step" done',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (40,40,'run_m9dzjc00bwgjx7p6',1744448407000,'expand','error','Invented event 6: "step" done','{"step":6,"names":["a","b"]}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (41,41,'run_m9dzjc00bwgjx7p6',1744448408000,'log','success','Invented event 7: "step" done',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (42,42,'run_m9dzjc00bwgjx7p6',1744448409000,'cost','info','Invented event 8: "step" done','{"step":8,"names":["a","b"]}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (43,43,'run_m9dzjc00bwgjx7p6',1744448410000,'done','warn','Invented event 9: "step" done',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (44,44,'run_m9dzjc00bwgjx7p6',1744448411000,'error','error','Invented event 10: "step" done','{"step":10,"names":["a","b"]}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (45,45,'run_m9guf1c03let8c7r',1744621201000,'phase','info','Invented event 0: "step" done','{"step":0,"names":["a","b"]}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (46,46,'run_m9guf1c03let8c7r',1744621202000,'channel','warn','Invented event 1: "step" done',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (47,47,'run_m9guf1c03let8c7r',1744621203000,'posts','error','Invented event 2: "step" done','{"step":2,"names":["a","b"]}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (48,48,'run_m9guf1c03let8c7r',1744621204000,'prefilter','success','Invented event 3: "step" done',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (49,49,'run_m9guf1c03let8c7r',1744621205000,'jev','info','Invented event 4: "step" done','{"step":4,"names":["a","b"]}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (50,50,'run_m9guf1c03let8c7r',1744621206000,'llm','warn','Invented event 5: "step" done',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (51,51,'run_m9guf1c03let8c7r',1744621207000,'expand','error','Invented event 6: "step" done','{"step":6,"names":["a","b"]}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (52,52,'run_m9guf1c03let8c7r',1744621208000,'log','success','Invented event 7: "step" done',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (53,53,'run_m9guf1c03let8c7r',1744621209000,'cost','info','Invented event 8: "step" done','{"step":8,"names":["a","b"]}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (54,54,'run_m9guf1c03let8c7r',1744621210000,'done','warn','Invented event 9: "step" done',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (55,55,'run_m9guf1c03let8c7r',1744621211000,'error','error','Invented event 10: "step" done','{"step":10,"names":["a","b"]}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (56,56,'run_m9guf1c03let8c7r',1744621212000,'log','info','e11',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (57,57,'run_m9guf1c03let8c7r',1744621213000,'log','info','e12',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (58,58,'run_m9guf1c03let8c7r',1744621214000,'log','info','e13',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (59,59,'run_m9guf1c03let8c7r',1744621215000,'log','info','e14',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (60,60,'run_m9guf1c03let8c7r',1744621216000,'log','info','e15',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (61,61,'run_m9guf1c03let8c7r',1744621217000,'log','info','e16',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (62,62,'run_m9guf1c03let8c7r',1744621218000,'log','info','e17',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (63,63,'run_m9guf1c03let8c7r',1744621219000,'log','info','e18',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (64,64,'run_m9guf1c03let8c7r',1744621220000,'log','info','e19',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (65,65,'run_m9guf1c03let8c7r',1744621221000,'log','info','e20',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (66,66,'run_m9guf1c03let8c7r',1744621222000,'log','info','e21',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (67,67,'run_m9guf1c03let8c7r',1744621223000,'log','info','e22',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (68,68,'run_m9guf1c03let8c7r',1744621224000,'log','info','e23',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (69,69,'run_m9guf1c03let8c7r',1744621225000,'log','info','e24',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (70,70,'run_m9guf1c03let8c7r',1744621226000,'log','info','e25',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (71,71,'run_m9guf1c03let8c7r',1744621227000,'log','info','e26',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (72,72,'run_m9guf1c03let8c7r',1744621228000,'log','info','e27',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (73,73,'run_m9guf1c03let8c7r',1744621229000,'log','info','e28',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (74,74,'run_m9guf1c03let8c7r',1744621230000,'log','info','e29',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (75,75,'run_m9guf1c03let8c7r',1744621231000,'log','info','e30',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (76,76,'run_m9guf1c03let8c7r',1744621232000,'log','info','e31',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (77,77,'run_m9guf1c03let8c7r',1744621233000,'log','info','e32',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (78,78,'run_m9guf1c03let8c7r',1744621234000,'log','info','e33',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (79,79,'run_m9guf1c03let8c7r',1744621235000,'log','info','e34',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (80,80,'run_m9guf1c03let8c7r',1744621236000,'log','info','e35',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (81,81,'run_m9guf1c03let8c7r',1744621237000,'log','info','e36',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (82,82,'run_m9guf1c03let8c7r',1744621238000,'log','info','e37',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (83,83,'run_m9guf1c03let8c7r',1744621239000,'log','info','e38',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (84,84,'run_m9guf1c03let8c7r',1744621240000,'log','info','e39',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (85,85,'run_m9guf1c03let8c7r',1744621241000,'log','info','e40',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (86,86,'run_m9guf1c03let8c7r',1744621242000,'log','info','e41',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (87,87,'run_m9guf1c03let8c7r',1744621243000,'log','info','e42',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (88,88,'run_m9guf1c03let8c7r',1744621244000,'log','info','e43',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (89,89,'run_m9guf1c03let8c7r',1744621245000,'log','info','e44',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (90,90,'run_m9guf1c03let8c7r',1744621246000,'log','info','e45',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (91,91,'run_m9guf1c03let8c7r',1744621247000,'log','info','e46',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (92,92,'run_m9guf1c03let8c7r',1744621248000,'log','info','e47',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (93,93,'run_m9guf1c03let8c7r',1744621249000,'log','info','e48',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (94,94,'run_m9guf1c03let8c7r',1744621250000,'log','info','e49',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (95,95,'run_m9guf1c03let8c7r',1744621251000,'log','info','e50',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (96,96,'run_m9guf1c03let8c7r',1744621252000,'log','info','e51',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (97,97,'run_m9guf1c03let8c7r',1744621253000,'log','info','e52',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (98,98,'run_m9guf1c03let8c7r',1744621254000,'log','info','e53',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (99,99,'run_m9guf1c03let8c7r',1744621255000,'log','info','e54',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (100,100,'run_m9guf1c03let8c7r',1744621256000,'log','info','e55',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (101,101,'run_m9guf1c03let8c7r',1744621257000,'log','info','e56',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (102,102,'run_m9guf1c03let8c7r',1744621258000,'log','info','e57',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (103,103,'run_m9guf1c03let8c7r',1744621259000,'log','info','e58',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (104,104,'run_m9guf1c03let8c7r',1744621260000,'log','info','e59',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (105,105,'run_m9guf1c03let8c7r',1744621261000,'log','info','e60',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (106,106,'run_m9guf1c03let8c7r',1744621262000,'log','info','e61',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (107,107,'run_m9guf1c03let8c7r',1744621263000,'log','info','e62',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (108,108,'run_m9guf1c03let8c7r',1744621264000,'log','info','e63',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (109,109,'run_m9guf1c03let8c7r',1744621265000,'log','info','e64',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (110,110,'run_m9guf1c03let8c7r',1744621266000,'log','info','e65',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (111,111,'run_m9guf1c03let8c7r',1744621267000,'log','info','e66',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (112,112,'run_m9guf1c03let8c7r',1744621268000,'log','info','e67',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (113,113,'run_m9guf1c03let8c7r',1744621269000,'log','info','e68',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (114,114,'run_m9guf1c03let8c7r',1744621270000,'log','info','e69',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (115,115,'run_m9guf1c03let8c7r',1744621271000,'log','info','e70',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (116,116,'run_m9guf1c03let8c7r',1744621272000,'log','info','e71',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (117,117,'run_m9guf1c03let8c7r',1744621273000,'log','info','e72',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (118,118,'run_m9guf1c03let8c7r',1744621274000,'log','info','e73',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (119,119,'run_m9guf1c03let8c7r',1744621275000,'log','info','e74',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (120,120,'run_m9guf1c03let8c7r',1744621276000,'log','info','e75',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (121,121,'run_m9guf1c03let8c7r',1744621277000,'log','info','e76',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (122,122,'run_m9guf1c03let8c7r',1744621278000,'log','info','e77',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (123,123,'run_m9guf1c03let8c7r',1744621279000,'log','info','e78',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (124,124,'run_m9guf1c03let8c7r',1744621280000,'log','info','e79',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (125,125,'run_m9guf1c03let8c7r',1744621281000,'log','info','e80',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (126,126,'run_m9guf1c03let8c7r',1744621282000,'log','info','e81',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (127,127,'run_m9guf1c03let8c7r',1744621283000,'log','info','e82',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (128,128,'run_m9guf1c03let8c7r',1744621284000,'log','info','e83',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (129,129,'run_m9guf1c03let8c7r',1744621285000,'log','info','e84',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (130,130,'run_m9guf1c03let8c7r',1744621286000,'log','info','e85',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (131,131,'run_m9guf1c03let8c7r',1744621287000,'log','info','e86',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (132,132,'run_m9guf1c03let8c7r',1744621288000,'log','info','e87',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (133,133,'run_m9guf1c03let8c7r',1744621289000,'log','info','e88',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (134,134,'run_m9guf1c03let8c7r',1744621290000,'log','info','e89',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (135,135,'run_m9guf1c03let8c7r',1744621291000,'log','info','e90',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (136,136,'run_m9guf1c03let8c7r',1744621292000,'log','info','e91',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (137,137,'run_m9guf1c03let8c7r',1744621293000,'log','info','e92',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (138,138,'run_m9guf1c03let8c7r',1744621294000,'log','info','e93',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (139,139,'run_m9guf1c03let8c7r',1744621295000,'log','info','e94',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (140,140,'run_m9guf1c03let8c7r',1744621296000,'log','info','e95',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (141,141,'run_m9guf1c03let8c7r',1744621297000,'log','info','e96',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (142,142,'run_m9guf1c03let8c7r',1744621298000,'log','info','e97',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (143,143,'run_m9guf1c03let8c7r',1744621299000,'log','info','e98',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (144,144,'run_m9guf1c03let8c7r',1744621300000,'log','info','e99',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (145,145,'run_m9guf1c03let8c7r',1744621301000,'log','info','e100',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (146,146,'run_m9guf1c03let8c7r',1744621302000,'log','info','e101',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (147,147,'run_m9guf1c03let8c7r',1744621303000,'log','info','e102',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (148,148,'run_m9guf1c03let8c7r',1744621304000,'log','info','e103',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (149,149,'run_m9guf1c03let8c7r',1744621305000,'log','info','e104',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (150,150,'run_m9guf1c03let8c7r',1744621306000,'log','info','e105',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (151,151,'run_m9guf1c03let8c7r',1744621307000,'log','info','e106',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (152,152,'run_m9guf1c03let8c7r',1744621308000,'log','info','e107',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (153,153,'run_m9guf1c03let8c7r',1744621309000,'log','info','e108',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (154,154,'run_m9guf1c03let8c7r',1744621310000,'log','info','e109',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (155,155,'run_m9guf1c03let8c7r',1744621311000,'log','info','e110',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (156,156,'run_m9guf1c03let8c7r',1744621312000,'log','info','e111',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (157,157,'run_m9guf1c03let8c7r',1744621313000,'log','info','e112',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (158,158,'run_m9guf1c03let8c7r',1744621314000,'log','info','e113',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (159,159,'run_m9guf1c03let8c7r',1744621315000,'log','info','e114',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (160,160,'run_m9guf1c03let8c7r',1744621316000,'log','info','e115',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (161,161,'run_m9guf1c03let8c7r',1744621317000,'log','info','e116',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (162,162,'run_m9guf1c03let8c7r',1744621318000,'log','info','e117',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (163,163,'run_m9guf1c03let8c7r',1744621319000,'log','info','e118',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (164,164,'run_m9guf1c03let8c7r',1744621320000,'log','info','e119',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (165,165,'run_m9guf1c03let8c7r',1744621321000,'log','info','e120',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (166,166,'run_m9guf1c03let8c7r',1744621322000,'log','info','e121',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (167,167,'run_m9guf1c03let8c7r',1744621323000,'log','info','e122',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (168,168,'run_m9guf1c03let8c7r',1744621324000,'log','info','e123',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (169,169,'run_m9guf1c03let8c7r',1744621325000,'log','info','e124',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (170,170,'run_m9guf1c03let8c7r',1744621326000,'log','info','e125',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (171,171,'run_m9guf1c03let8c7r',1744621327000,'log','info','e126',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (172,172,'run_m9guf1c03let8c7r',1744621328000,'log','info','e127',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (173,173,'run_m9guf1c03let8c7r',1744621329000,'log','info','e128',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (174,174,'run_m9guf1c03let8c7r',1744621330000,'log','info','e129',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (175,175,'run_m9guf1c03let8c7r',1744621331000,'log','info','e130',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (176,176,'run_m9guf1c03let8c7r',1744621332000,'log','info','e131',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (177,177,'run_m9guf1c03let8c7r',1744621333000,'log','info','e132',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (178,178,'run_m9guf1c03let8c7r',1744621334000,'log','info','e133',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (179,179,'run_m9guf1c03let8c7r',1744621335000,'log','info','e134',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (180,180,'run_m9guf1c03let8c7r',1744621336000,'log','info','e135',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (181,181,'run_m9guf1c03let8c7r',1744621337000,'log','info','e136',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (182,182,'run_m9guf1c03let8c7r',1744621338000,'log','info','e137',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (183,183,'run_m9guf1c03let8c7r',1744621339000,'log','info','e138',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (184,184,'run_m9guf1c03let8c7r',1744621340000,'log','info','e139',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (185,185,'run_m9guf1c03let8c7r',1744621341000,'log','info','e140',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (186,186,'run_m9guf1c03let8c7r',1744621342000,'log','info','e141',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (187,187,'run_m9guf1c03let8c7r',1744621343000,'log','info','e142',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (188,188,'run_m9guf1c03let8c7r',1744621344000,'log','info','e143',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (189,189,'run_m9guf1c03let8c7r',1744621345000,'log','info','e144',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (190,190,'run_m9guf1c03let8c7r',1744621346000,'log','info','e145',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (191,191,'run_m9guf1c03let8c7r',1744621347000,'log','info','e146',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (192,192,'run_m9guf1c03let8c7r',1744621348000,'log','info','e147',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (193,193,'run_m9guf1c03let8c7r',1744621349000,'log','info','e148',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (194,194,'run_m9guf1c03let8c7r',1744621350000,'log','info','e149',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (195,195,'run_m9guf1c03let8c7r',1744621351000,'log','info','e150',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (196,196,'run_m9guf1c03let8c7r',1744621352000,'log','info','e151',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (197,197,'run_m9guf1c03let8c7r',1744621353000,'log','info','e152',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (198,198,'run_m9guf1c03let8c7r',1744621354000,'log','info','e153',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (199,199,'run_m9guf1c03let8c7r',1744621355000,'log','info','e154',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (200,200,'run_m9guf1c03let8c7r',1744621356000,'log','info','e155',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (201,201,'run_m9guf1c03let8c7r',1744621357000,'log','info','e156',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (202,202,'run_m9guf1c03let8c7r',1744621358000,'log','info','e157',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (203,203,'run_m9guf1c03let8c7r',1744621359000,'log','info','e158',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (204,204,'run_m9guf1c03let8c7r',1744621360000,'log','info','e159',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (205,205,'run_m9guf1c03let8c7r',1744621361000,'log','info','e160',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (206,206,'run_m9guf1c03let8c7r',1744621362000,'log','info','e161',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (207,207,'run_m9guf1c03let8c7r',1744621363000,'log','info','e162',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (208,208,'run_m9guf1c03let8c7r',1744621364000,'log','info','e163',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (209,209,'run_m9guf1c03let8c7r',1744621365000,'log','info','e164',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (210,210,'run_m9guf1c03let8c7r',1744621366000,'log','info','e165',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (211,211,'run_m9guf1c03let8c7r',1744621367000,'log','info','e166',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (212,212,'run_m9guf1c03let8c7r',1744621368000,'log','info','e167',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (213,213,'run_m9guf1c03let8c7r',1744621369000,'log','info','e168',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (214,214,'run_m9guf1c03let8c7r',1744621370000,'log','info','e169',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (215,215,'run_m9guf1c03let8c7r',1744621371000,'log','info','e170',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (216,216,'run_m9guf1c03let8c7r',1744621372000,'log','info','e171',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (217,217,'run_m9guf1c03let8c7r',1744621373000,'log','info','e172',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (218,218,'run_m9guf1c03let8c7r',1744621374000,'log','info','e173',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (219,219,'run_m9guf1c03let8c7r',1744621375000,'log','info','e174',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (220,220,'run_m9guf1c03let8c7r',1744621376000,'log','info','e175',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (221,221,'run_m9guf1c03let8c7r',1744621377000,'log','info','e176',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (222,222,'run_m9guf1c03let8c7r',1744621378000,'log','info','e177',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (223,223,'run_m9guf1c03let8c7r',1744621379000,'log','info','e178',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (224,224,'run_m9guf1c03let8c7r',1744621380000,'log','info','e179',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (225,225,'run_m9guf1c03let8c7r',1744621381000,'log','info','e180',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (226,226,'run_m9guf1c03let8c7r',1744621382000,'log','info','e181',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (227,227,'run_m9guf1c03let8c7r',1744621383000,'log','info','e182',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (228,228,'run_m9guf1c03let8c7r',1744621384000,'log','info','e183',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (229,229,'run_m9guf1c03let8c7r',1744621385000,'log','info','e184',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (230,230,'run_m9guf1c03let8c7r',1744621386000,'log','info','e185',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (231,231,'run_m9guf1c03let8c7r',1744621387000,'log','info','e186',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (232,232,'run_m9guf1c03let8c7r',1744621388000,'log','info','e187',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (233,233,'run_m9guf1c03let8c7r',1744621389000,'log','info','e188',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (234,234,'run_m9guf1c03let8c7r',1744621390000,'log','info','e189',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (235,235,'run_m9guf1c03let8c7r',1744621391000,'log','info','e190',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (236,236,'run_m9guf1c03let8c7r',1744621392000,'log','info','e191',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (237,237,'run_m9guf1c03let8c7r',1744621393000,'log','info','e192',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (238,238,'run_m9guf1c03let8c7r',1744621394000,'log','info','e193',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (239,239,'run_m9guf1c03let8c7r',1744621395000,'log','info','e194',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (240,240,'run_m9guf1c03let8c7r',1744621396000,'log','info','e195',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (241,241,'run_m9guf1c03let8c7r',1744621397000,'log','info','e196',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (242,242,'run_m9guf1c03let8c7r',1744621398000,'log','info','e197',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (243,243,'run_m9guf1c03let8c7r',1744621399000,'log','info','e198',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (244,244,'run_m9guf1c03let8c7r',1744621400000,'log','info','e199',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (245,245,'run_m9guf1c03let8c7r',1744621401000,'log','info','e200',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (246,246,'run_m9guf1c03let8c7r',1744621402000,'log','info','e201',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (247,247,'run_m9guf1c03let8c7r',1744621403000,'log','info','e202',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (248,248,'run_m9guf1c03let8c7r',1744621404000,'log','info','e203',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (249,249,'run_m9guf1c03let8c7r',1744621405000,'log','info','e204',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (250,250,'run_m9guf1c03let8c7r',1744621406000,'log','info','e205',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (251,251,'run_m9guf1c03let8c7r',1744621407000,'log','info','e206',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (252,252,'run_m9guf1c03let8c7r',1744621408000,'log','info','e207',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (253,253,'run_m9guf1c03let8c7r',1744621409000,'log','info','e208',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (254,254,'run_m9guf1c03let8c7r',1744621410000,'log','info','e209',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (255,255,'run_m9guf1c03let8c7r',1744621411000,'log','info','e210',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (256,256,'run_m9guf1c03let8c7r',1744621412000,'log','info','e211',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (257,257,'run_m9guf1c03let8c7r',1744621413000,'log','info','e212',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (258,258,'run_m9guf1c03let8c7r',1744621414000,'log','info','e213',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (259,259,'run_m9guf1c03let8c7r',1744621415000,'log','info','e214',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (260,260,'run_m9guf1c03let8c7r',1744621416000,'log','info','e215',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (261,261,'run_m9guf1c03let8c7r',1744621417000,'log','info','e216',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (262,262,'run_m9guf1c03let8c7r',1744621418000,'log','info','e217',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (263,263,'run_m9guf1c03let8c7r',1744621419000,'log','info','e218',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (264,264,'run_m9guf1c03let8c7r',1744621420000,'log','info','e219',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (265,265,'run_m9guf1c03let8c7r',1744621421000,'log','info','e220',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (266,266,'run_m9guf1c03let8c7r',1744621422000,'log','info','e221',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (267,267,'run_m9guf1c03let8c7r',1744621423000,'log','info','e222',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (268,268,'run_m9guf1c03let8c7r',1744621424000,'log','info','e223',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (269,269,'run_m9guf1c03let8c7r',1744621425000,'log','info','e224',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (270,270,'run_m9guf1c03let8c7r',1744621426000,'log','info','e225',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (271,271,'run_m9guf1c03let8c7r',1744621427000,'log','info','e226',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (272,272,'run_m9guf1c03let8c7r',1744621428000,'log','info','e227',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (273,273,'run_m9guf1c03let8c7r',1744621429000,'log','info','e228',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (274,274,'run_m9guf1c03let8c7r',1744621430000,'log','info','e229',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (275,275,'run_m9guf1c03let8c7r',1744621431000,'log','info','e230',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (276,276,'run_m9guf1c03let8c7r',1744621432000,'log','info','e231',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (277,277,'run_m9guf1c03let8c7r',1744621433000,'log','info','e232',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (278,278,'run_m9guf1c03let8c7r',1744621434000,'log','info','e233',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (279,279,'run_m9guf1c03let8c7r',1744621435000,'log','info','e234',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (280,280,'run_m9guf1c03let8c7r',1744621436000,'log','info','e235',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (281,281,'run_m9guf1c03let8c7r',1744621437000,'log','info','e236',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (282,282,'run_m9guf1c03let8c7r',1744621438000,'log','info','e237',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (283,283,'run_m9guf1c03let8c7r',1744621439000,'log','info','e238',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (284,284,'run_m9guf1c03let8c7r',1744621440000,'log','info','e239',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (285,285,'run_m9guf1c03let8c7r',1744621441000,'log','info','e240',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (286,286,'run_m9guf1c03let8c7r',1744621442000,'log','info','e241',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (287,287,'run_m9guf1c03let8c7r',1744621443000,'log','info','e242',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (288,288,'run_m9guf1c03let8c7r',1744621444000,'log','info','e243',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (289,289,'run_m9guf1c03let8c7r',1744621445000,'log','info','e244',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (290,290,'run_m9guf1c03let8c7r',1744621446000,'log','info','e245',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (291,291,'run_m9guf1c03let8c7r',1744621447000,'log','info','e246',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (292,292,'run_m9guf1c03let8c7r',1744621448000,'log','info','e247',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (293,293,'run_m9guf1c03let8c7r',1744621449000,'log','info','e248',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (294,294,'run_m9guf1c03let8c7r',1744621450000,'log','info','e249',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (295,295,'run_m9guf1c03let8c7r',1744621451000,'log','info','e250',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (296,296,'run_m9guf1c03let8c7r',1744621452000,'log','info','e251',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (297,297,'run_m9guf1c03let8c7r',1744621453000,'log','info','e252',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (298,298,'run_m9guf1c03let8c7r',1744621454000,'log','info','e253',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (299,299,'run_m9guf1c03let8c7r',1744621455000,'log','info','e254',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (300,300,'run_m9guf1c03let8c7r',1744621456000,'log','info','e255',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (301,301,'run_m9guf1c03let8c7r',1744621457000,'log','info','e256',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (302,302,'run_m9guf1c03let8c7r',1744621458000,'log','info','e257',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (303,303,'run_m9guf1c03let8c7r',1744621459000,'log','info','e258',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (304,304,'run_m9guf1c03let8c7r',1744621460000,'log','info','e259',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (305,305,'run_m9guf1c03let8c7r',1744621461000,'log','info','e260',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (306,306,'run_m9guf1c03let8c7r',1744621462000,'log','info','e261',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (307,307,'run_m9guf1c03let8c7r',1744621463000,'log','info','e262',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (308,308,'run_m9guf1c03let8c7r',1744621464000,'log','info','e263',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (309,309,'run_m9guf1c03let8c7r',1744621465000,'log','info','e264',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (310,310,'run_m9guf1c03let8c7r',1744621466000,'log','info','e265',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (311,311,'run_m9guf1c03let8c7r',1744621467000,'log','info','e266',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (312,312,'run_m9guf1c03let8c7r',1744621468000,'log','info','e267',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (313,313,'run_m9guf1c03let8c7r',1744621469000,'log','info','e268',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (314,314,'run_m9guf1c03let8c7r',1744621470000,'log','info','e269',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (315,315,'run_m9guf1c03let8c7r',1744621471000,'log','info','e270',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (316,316,'run_m9guf1c03let8c7r',1744621472000,'log','info','e271',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (317,317,'run_m9guf1c03let8c7r',1744621473000,'log','info','e272',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (318,318,'run_m9guf1c03let8c7r',1744621474000,'log','info','e273',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (319,319,'run_m9guf1c03let8c7r',1744621475000,'log','info','e274',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (320,320,'run_m9guf1c03let8c7r',1744621476000,'log','info','e275',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (321,321,'run_m9guf1c03let8c7r',1744621477000,'log','info','e276',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (322,322,'run_m9guf1c03let8c7r',1744621478000,'log','info','e277',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (323,323,'run_m9guf1c03let8c7r',1744621479000,'log','info','e278',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (324,324,'run_m9guf1c03let8c7r',1744621480000,'log','info','e279',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (325,325,'run_m9guf1c03let8c7r',1744621481000,'log','info','e280',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (326,326,'run_m9guf1c03let8c7r',1744621482000,'log','info','e281',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (327,327,'run_m9guf1c03let8c7r',1744621483000,'log','info','e282',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (328,328,'run_m9guf1c03let8c7r',1744621484000,'log','info','e283',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (329,329,'run_m9guf1c03let8c7r',1744621485000,'log','info','e284',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (330,330,'run_m9guf1c03let8c7r',1744621486000,'log','info','e285',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (331,331,'run_m9guf1c03let8c7r',1744621487000,'log','info','e286',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (332,332,'run_m9guf1c03let8c7r',1744621488000,'log','info','e287',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (333,333,'run_m9guf1c03let8c7r',1744621489000,'log','info','e288',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (334,334,'run_m9guf1c03let8c7r',1744621490000,'log','info','e289',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (335,335,'run_m9guf1c03let8c7r',1744621491000,'log','info','e290',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (336,336,'run_m9guf1c03let8c7r',1744621492000,'log','info','e291',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (337,337,'run_m9guf1c03let8c7r',1744621493000,'log','info','e292',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (338,338,'run_m9guf1c03let8c7r',1744621494000,'log','info','e293',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (339,339,'run_m9guf1c03let8c7r',1744621495000,'log','info','e294',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (340,340,'run_m9guf1c03let8c7r',1744621496000,'log','info','e295',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (341,341,'run_m9guf1c03let8c7r',1744621497000,'log','info','e296',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (342,342,'run_m9guf1c03let8c7r',1744621498000,'log','info','e297',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (343,343,'run_m9guf1c03let8c7r',1744621499000,'log','info','e298',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (344,344,'run_m9guf1c03let8c7r',1744621500000,'log','info','e299',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (345,345,'run_m9guf1c03let8c7r',1744621501000,'log','info','e300',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (346,346,'run_m9guf1c03let8c7r',1744621502000,'log','info','e301',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (347,347,'run_m9guf1c03let8c7r',1744621503000,'log','info','e302',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (348,348,'run_m9guf1c03let8c7r',1744621504000,'log','info','e303',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (349,349,'run_m9guf1c03let8c7r',1744621505000,'log','info','e304',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (350,350,'run_m9guf1c03let8c7r',1744621506000,'log','info','e305',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (351,351,'run_m9guf1c03let8c7r',1744621507000,'log','info','e306',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (352,352,'run_m9guf1c03let8c7r',1744621508000,'log','info','e307',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (353,353,'run_m9guf1c03let8c7r',1744621509000,'log','info','e308',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (354,354,'run_m9guf1c03let8c7r',1744621510000,'log','info','e309',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (355,355,'run_m9guf1c03let8c7r',1744621511000,'log','info','e310',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (356,356,'run_m9guf1c03let8c7r',1744621512000,'log','info','e311',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (357,357,'run_m9guf1c03let8c7r',1744621513000,'log','info','e312',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (358,358,'run_m9guf1c03let8c7r',1744621514000,'log','info','e313',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (359,359,'run_m9guf1c03let8c7r',1744621515000,'log','info','e314',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (360,360,'run_m9guf1c03let8c7r',1744621516000,'log','info','e315',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (361,361,'run_m9guf1c03let8c7r',1744621517000,'log','info','e316',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (362,362,'run_m9guf1c03let8c7r',1744621518000,'log','info','e317',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (363,363,'run_m9guf1c03let8c7r',1744621519000,'log','info','e318',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (364,364,'run_m9guf1c03let8c7r',1744621520000,'log','info','e319',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (365,365,'run_m9guf1c03let8c7r',1744621521000,'log','info','e320',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (366,366,'run_m9guf1c03let8c7r',1744621522000,'log','info','e321',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (367,367,'run_m9guf1c03let8c7r',1744621523000,'log','info','e322',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (368,368,'run_m9guf1c03let8c7r',1744621524000,'log','info','e323',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (369,369,'run_m9guf1c03let8c7r',1744621525000,'log','info','e324',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (370,370,'run_m9guf1c03let8c7r',1744621526000,'log','info','e325',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (371,371,'run_m9guf1c03let8c7r',1744621527000,'log','info','e326',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (372,372,'run_m9guf1c03let8c7r',1744621528000,'log','info','e327',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (373,373,'run_m9guf1c03let8c7r',1744621529000,'log','info','e328',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (374,374,'run_m9guf1c03let8c7r',1744621530000,'log','info','e329',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (375,375,'run_m9guf1c03let8c7r',1744621531000,'log','info','e330',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (376,376,'run_m9guf1c03let8c7r',1744621532000,'log','info','e331',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (377,377,'run_m9guf1c03let8c7r',1744621533000,'log','info','e332',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (378,378,'run_m9guf1c03let8c7r',1744621534000,'log','info','e333',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (379,379,'run_m9guf1c03let8c7r',1744621535000,'log','info','e334',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (380,380,'run_m9guf1c03let8c7r',1744621536000,'log','info','e335',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (381,381,'run_m9guf1c03let8c7r',1744621537000,'log','info','e336',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (382,382,'run_m9guf1c03let8c7r',1744621538000,'log','info','e337',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (383,383,'run_m9guf1c03let8c7r',1744621539000,'log','info','e338',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (384,384,'run_m9guf1c03let8c7r',1744621540000,'log','info','e339',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (385,385,'run_m9guf1c03let8c7r',1744621541000,'log','info','e340',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (386,386,'run_m9guf1c03let8c7r',1744621542000,'log','info','e341',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (387,387,'run_m9guf1c03let8c7r',1744621543000,'log','info','e342',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (388,388,'run_m9guf1c03let8c7r',1744621544000,'log','info','e343',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (389,389,'run_m9guf1c03let8c7r',1744621545000,'log','info','e344',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (390,390,'run_m9guf1c03let8c7r',1744621546000,'log','info','e345',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (391,391,'run_m9guf1c03let8c7r',1744621547000,'log','info','e346',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (392,392,'run_m9guf1c03let8c7r',1744621548000,'log','info','e347',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (393,393,'run_m9guf1c03let8c7r',1744621549000,'log','info','e348',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (394,394,'run_m9guf1c03let8c7r',1744621550000,'log','info','e349',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (395,395,'run_m9guf1c03let8c7r',1744621551000,'log','info','e350',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (396,396,'run_m9guf1c03let8c7r',1744621552000,'log','info','e351',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (397,397,'run_m9guf1c03let8c7r',1744621553000,'log','info','e352',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (398,398,'run_m9guf1c03let8c7r',1744621554000,'log','info','e353',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (399,399,'run_m9guf1c03let8c7r',1744621555000,'log','info','e354',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (400,400,'run_m9guf1c03let8c7r',1744621556000,'log','info','e355',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (401,401,'run_m9guf1c03let8c7r',1744621557000,'log','info','e356',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (402,402,'run_m9guf1c03let8c7r',1744621558000,'log','info','e357',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (403,403,'run_m9guf1c03let8c7r',1744621559000,'log','info','e358',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (404,404,'run_m9guf1c03let8c7r',1744621560000,'log','info','e359',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (405,405,'run_m9guf1c03let8c7r',1744621561000,'log','info','e360',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (406,406,'run_m9guf1c03let8c7r',1744621562000,'log','info','e361',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (407,407,'run_m9guf1c03let8c7r',1744621563000,'log','info','e362',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (408,408,'run_m9guf1c03let8c7r',1744621564000,'log','info','e363',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (409,409,'run_m9guf1c03let8c7r',1744621565000,'log','info','e364',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (410,410,'run_m9guf1c03let8c7r',1744621566000,'log','info','e365',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (411,411,'run_m9guf1c03let8c7r',1744621567000,'log','info','e366',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (412,412,'run_m9guf1c03let8c7r',1744621568000,'log','info','e367',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (413,413,'run_m9guf1c03let8c7r',1744621569000,'log','info','e368',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (414,414,'run_m9guf1c03let8c7r',1744621570000,'log','info','e369',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (415,415,'run_m9guf1c03let8c7r',1744621571000,'log','info','e370',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (416,416,'run_m9guf1c03let8c7r',1744621572000,'log','info','e371',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (417,417,'run_m9guf1c03let8c7r',1744621573000,'log','info','e372',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (418,418,'run_m9guf1c03let8c7r',1744621574000,'log','info','e373',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (419,419,'run_m9guf1c03let8c7r',1744621575000,'log','info','e374',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (420,420,'run_m9guf1c03let8c7r',1744621576000,'log','info','e375',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (421,421,'run_m9guf1c03let8c7r',1744621577000,'log','info','e376',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (422,422,'run_m9guf1c03let8c7r',1744621578000,'log','info','e377',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (423,423,'run_m9guf1c03let8c7r',1744621579000,'log','info','e378',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (424,424,'run_m9guf1c03let8c7r',1744621580000,'log','info','e379',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (425,425,'run_m9guf1c03let8c7r',1744621581000,'log','info','e380',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (426,426,'run_m9guf1c03let8c7r',1744621582000,'log','info','e381',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (427,427,'run_m9guf1c03let8c7r',1744621583000,'log','info','e382',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (428,428,'run_m9guf1c03let8c7r',1744621584000,'log','info','e383',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (429,429,'run_m9guf1c03let8c7r',1744621585000,'log','info','e384',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (430,430,'run_m9guf1c03let8c7r',1744621586000,'log','info','e385',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (431,431,'run_m9guf1c03let8c7r',1744621587000,'log','info','e386',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (432,432,'run_m9guf1c03let8c7r',1744621588000,'log','info','e387',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (433,433,'run_m9guf1c03let8c7r',1744621589000,'log','info','e388',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (434,434,'run_m9guf1c03let8c7r',1744621590000,'log','info','e389',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (435,435,'run_m9guf1c03let8c7r',1744621591000,'log','info','e390',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (436,436,'run_m9guf1c03let8c7r',1744621592000,'log','info','e391',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (437,437,'run_m9guf1c03let8c7r',1744621593000,'log','info','e392',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (438,438,'run_m9guf1c03let8c7r',1744621594000,'log','info','e393',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (439,439,'run_m9guf1c03let8c7r',1744621595000,'log','info','e394',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (440,440,'run_m9guf1c03let8c7r',1744621596000,'log','info','e395',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (441,441,'run_m9guf1c03let8c7r',1744621597000,'log','info','e396',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (442,442,'run_m9guf1c03let8c7r',1744621598000,'log','info','e397',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (443,443,'run_m9guf1c03let8c7r',1744621599000,'log','info','e398',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (444,444,'run_m9guf1c03let8c7r',1744621600000,'log','info','e399',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (445,445,'run_m9guf1c03let8c7r',1744621601000,'log','info','e400',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (446,446,'run_m9guf1c03let8c7r',1744621602000,'log','info','e401',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (447,447,'run_m9guf1c03let8c7r',1744621603000,'log','info','e402',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (448,448,'run_m9guf1c03let8c7r',1744621604000,'log','info','e403',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (449,449,'run_m9guf1c03let8c7r',1744621605000,'log','info','e404',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (450,450,'run_m9guf1c03let8c7r',1744621606000,'log','info','e405',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (451,451,'run_m9guf1c03let8c7r',1744621607000,'log','info','e406',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (452,452,'run_m9guf1c03let8c7r',1744621608000,'log','info','e407',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (453,453,'run_m9guf1c03let8c7r',1744621609000,'log','info','e408',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (454,454,'run_m9guf1c03let8c7r',1744621610000,'log','info','e409',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (455,455,'run_m9guf1c03let8c7r',1744621611000,'log','info','e410',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (456,456,'run_m9guf1c03let8c7r',1744621612000,'log','info','e411',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (457,457,'run_m9guf1c03let8c7r',1744621613000,'log','info','e412',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (458,458,'run_m9guf1c03let8c7r',1744621614000,'log','info','e413',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (459,459,'run_m9guf1c03let8c7r',1744621615000,'log','info','e414',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (460,460,'run_m9guf1c03let8c7r',1744621616000,'log','info','e415',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (461,461,'run_m9guf1c03let8c7r',1744621617000,'log','info','e416',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (462,462,'run_m9guf1c03let8c7r',1744621618000,'log','info','e417',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (463,463,'run_m9guf1c03let8c7r',1744621619000,'log','info','e418',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (464,464,'run_m9guf1c03let8c7r',1744621620000,'log','info','e419',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (465,465,'run_m9guf1c03let8c7r',1744621621000,'log','info','e420',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (466,466,'run_m9guf1c03let8c7r',1744621622000,'log','info','e421',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (467,467,'run_m9guf1c03let8c7r',1744621623000,'log','info','e422',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (468,468,'run_m9guf1c03let8c7r',1744621624000,'log','info','e423',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (469,469,'run_m9guf1c03let8c7r',1744621625000,'log','info','e424',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (470,470,'run_m9guf1c03let8c7r',1744621626000,'log','info','e425',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (471,471,'run_m9guf1c03let8c7r',1744621627000,'log','info','e426',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (472,472,'run_m9guf1c03let8c7r',1744621628000,'log','info','e427',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (473,473,'run_m9guf1c03let8c7r',1744621629000,'log','info','e428',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (474,474,'run_m9guf1c03let8c7r',1744621630000,'log','info','e429',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (475,475,'run_m9guf1c03let8c7r',1744621631000,'log','info','e430',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (476,476,'run_m9guf1c03let8c7r',1744621632000,'log','info','e431',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (477,477,'run_m9guf1c03let8c7r',1744621633000,'log','info','e432',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (478,478,'run_m9guf1c03let8c7r',1744621634000,'log','info','e433',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (479,479,'run_m9guf1c03let8c7r',1744621635000,'log','info','e434',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (480,480,'run_m9guf1c03let8c7r',1744621636000,'log','info','e435',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (481,481,'run_m9guf1c03let8c7r',1744621637000,'log','info','e436',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (482,482,'run_m9guf1c03let8c7r',1744621638000,'log','info','e437',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (483,483,'run_m9guf1c03let8c7r',1744621639000,'log','info','e438',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (484,484,'run_m9guf1c03let8c7r',1744621640000,'log','info','e439',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (485,485,'run_m9guf1c03let8c7r',1744621641000,'log','info','e440',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (486,486,'run_m9guf1c03let8c7r',1744621642000,'log','info','e441',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (487,487,'run_m9guf1c03let8c7r',1744621643000,'log','info','e442',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (488,488,'run_m9guf1c03let8c7r',1744621644000,'log','info','e443',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (489,489,'run_m9guf1c03let8c7r',1744621645000,'log','info','e444',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (490,490,'run_m9guf1c03let8c7r',1744621646000,'log','info','e445',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (491,491,'run_m9guf1c03let8c7r',1744621647000,'log','info','e446',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (492,492,'run_m9guf1c03let8c7r',1744621648000,'log','info','e447',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (493,493,'run_m9guf1c03let8c7r',1744621649000,'log','info','e448',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (494,494,'run_m9guf1c03let8c7r',1744621650000,'log','info','e449',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (495,495,'run_m9guf1c03let8c7r',1744621651000,'log','info','e450',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (496,496,'run_m9guf1c03let8c7r',1744621652000,'log','info','e451',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (497,497,'run_m9guf1c03let8c7r',1744621653000,'log','info','e452',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (498,498,'run_m9guf1c03let8c7r',1744621654000,'log','info','e453',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (499,499,'run_m9guf1c03let8c7r',1744621655000,'log','info','e454',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (500,500,'run_m9guf1c03let8c7r',1744621656000,'log','info','e455',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (501,501,'run_m9guf1c03let8c7r',1744621657000,'log','info','e456',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (502,502,'run_m9guf1c03let8c7r',1744621658000,'log','info','e457',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (503,503,'run_m9guf1c03let8c7r',1744621659000,'log','info','e458',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (504,504,'run_m9guf1c03let8c7r',1744621660000,'log','info','e459',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (505,505,'run_m9guf1c03let8c7r',1744621661000,'log','info','e460',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (506,506,'run_m9guf1c03let8c7r',1744621662000,'log','info','e461',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (507,507,'run_m9guf1c03let8c7r',1744621663000,'log','info','e462',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (508,508,'run_m9guf1c03let8c7r',1744621664000,'log','info','e463',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (509,509,'run_m9guf1c03let8c7r',1744621665000,'log','info','e464',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (510,510,'run_m9guf1c03let8c7r',1744621666000,'log','info','e465',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (511,511,'run_m9guf1c03let8c7r',1744621667000,'log','info','e466',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (512,512,'run_m9guf1c03let8c7r',1744621668000,'log','info','e467',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (513,513,'run_m9guf1c03let8c7r',1744621669000,'log','info','e468',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (514,514,'run_m9guf1c03let8c7r',1744621670000,'log','info','e469',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (515,515,'run_m9guf1c03let8c7r',1744621671000,'log','info','e470',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (516,516,'run_m9guf1c03let8c7r',1744621672000,'log','info','e471',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (517,517,'run_m9guf1c03let8c7r',1744621673000,'log','info','e472',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (518,518,'run_m9guf1c03let8c7r',1744621674000,'log','info','e473',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (519,519,'run_m9guf1c03let8c7r',1744621675000,'log','info','e474',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (520,520,'run_m9guf1c03let8c7r',1744621676000,'log','info','e475',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (521,521,'run_m9guf1c03let8c7r',1744621677000,'log','info','e476',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (522,522,'run_m9guf1c03let8c7r',1744621678000,'log','info','e477',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (523,523,'run_m9guf1c03let8c7r',1744621679000,'log','info','e478',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (524,524,'run_m9guf1c03let8c7r',1744621680000,'log','info','e479',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (525,525,'run_m9guf1c03let8c7r',1744621681000,'log','info','e480',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (526,526,'run_m9guf1c03let8c7r',1744621682000,'log','info','e481',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (527,527,'run_m9guf1c03let8c7r',1744621683000,'log','info','e482',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (528,528,'run_m9guf1c03let8c7r',1744621684000,'log','info','e483',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (529,529,'run_m9guf1c03let8c7r',1744621685000,'log','info','e484',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (530,530,'run_m9guf1c03let8c7r',1744621686000,'log','info','e485',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (531,531,'run_m9guf1c03let8c7r',1744621687000,'log','info','e486',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (532,532,'run_m9guf1c03let8c7r',1744621688000,'log','info','e487',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (533,533,'run_m9guf1c03let8c7r',1744621689000,'log','info','e488',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (534,534,'run_m9guf1c03let8c7r',1744621690000,'log','info','e489',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (535,535,'run_m9guf1c03let8c7r',1744621691000,'log','info','e490',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (536,536,'run_m9guf1c03let8c7r',1744621692000,'log','info','e491',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (537,537,'run_m9guf1c03let8c7r',1744621693000,'log','info','e492',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (538,538,'run_m9guf1c03let8c7r',1744621694000,'log','info','e493',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (539,539,'run_m9guf1c03let8c7r',1744621695000,'log','info','e494',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (540,540,'run_m9guf1c03let8c7r',1744621696000,'log','info','e495',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (541,541,'run_m9guf1c03let8c7r',1744621697000,'log','info','e496',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (542,542,'run_m9guf1c03let8c7r',1744621698000,'log','info','e497',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (543,543,'run_m9guf1c03let8c7r',1744621699000,'log','info','e498',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (544,544,'run_m9guf1c03let8c7r',1744621700000,'log','info','e499',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (545,545,'run_m9guf1c03let8c7r',1744621701000,'log','info','e500',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (546,546,'run_m9guf1c03let8c7r',1744621702000,'log','info','e501',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (547,547,'run_m9guf1c03let8c7r',1744621703000,'log','info','e502',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (548,548,'run_m9guf1c03let8c7r',1744621704000,'log','info','e503',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (549,549,'run_m9guf1c03let8c7r',1744621705000,'log','info','e504',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (550,550,'run_m9guf1c03let8c7r',1744621706000,'log','info','e505',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (551,551,'run_m9guf1c03let8c7r',1744621707000,'log','info','e506',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (552,552,'run_m9guf1c03let8c7r',1744621708000,'log','info','e507',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (553,553,'run_m9guf1c03let8c7r',1744621709000,'log','info','e508',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (554,554,'run_m9guf1c03let8c7r',1744621710000,'log','info','e509',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (555,555,'run_m9guf1c03let8c7r',1744621711000,'log','info','e510',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (556,556,'run_m9guf1c03let8c7r',1744621712000,'log','info','e511',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (557,557,'run_m9guf1c03let8c7r',1744621713000,'log','info','e512',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (558,558,'run_m9guf1c03let8c7r',1744621714000,'log','info','e513',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (559,559,'run_m9guf1c03let8c7r',1744621715000,'log','info','e514',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (560,560,'run_m9guf1c03let8c7r',1744621716000,'log','info','e515',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (561,561,'run_m9guf1c03let8c7r',1744621717000,'log','info','e516',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (562,562,'run_m9guf1c03let8c7r',1744621718000,'log','info','e517',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (563,563,'run_m9guf1c03let8c7r',1744621719000,'log','info','e518',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (564,564,'run_m9guf1c03let8c7r',1744621720000,'log','info','e519',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (565,565,'run_m9guf1c03let8c7r',1744621721000,'log','info','e520',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (566,566,'run_m9guf1c03let8c7r',1744621722000,'log','info','e521',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (567,567,'run_m9guf1c03let8c7r',1744621723000,'log','info','e522',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (568,568,'run_m9guf1c03let8c7r',1744621724000,'log','info','e523',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (569,569,'run_m9guf1c03let8c7r',1744621725000,'log','info','e524',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (570,570,'run_m9guf1c03let8c7r',1744621726000,'log','info','e525',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (571,571,'run_m9guf1c03let8c7r',1744621727000,'log','info','e526',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (572,572,'run_m9guf1c03let8c7r',1744621728000,'log','info','e527',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (573,573,'run_m9guf1c03let8c7r',1744621729000,'log','info','e528',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (574,574,'run_m9guf1c03let8c7r',1744621730000,'log','info','e529',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (575,575,'run_m9guf1c03let8c7r',1744621731000,'log','info','e530',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (576,576,'run_m9guf1c03let8c7r',1744621732000,'log','info','e531',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (577,577,'run_m9guf1c03let8c7r',1744621733000,'log','info','e532',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (578,578,'run_m9guf1c03let8c7r',1744621734000,'log','info','e533',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (579,579,'run_m9guf1c03let8c7r',1744621735000,'log','info','e534',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (580,580,'run_m9guf1c03let8c7r',1744621736000,'log','info','e535',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (581,581,'run_m9guf1c03let8c7r',1744621737000,'log','info','e536',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (582,582,'run_m9guf1c03let8c7r',1744621738000,'log','info','e537',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (583,583,'run_m9guf1c03let8c7r',1744621739000,'log','info','e538',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (584,584,'run_m9guf1c03let8c7r',1744621740000,'log','info','e539',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (585,585,'run_m9guf1c03let8c7r',1744621741000,'log','info','e540',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (586,586,'run_m9guf1c03let8c7r',1744621742000,'log','info','e541',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (587,587,'run_m9guf1c03let8c7r',1744621743000,'log','info','e542',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (588,588,'run_m9guf1c03let8c7r',1744621744000,'log','info','e543',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (589,589,'run_m9guf1c03let8c7r',1744621745000,'log','info','e544',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (590,590,'run_m9guf1c03let8c7r',1744621746000,'log','info','e545',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (591,591,'run_m9guf1c03let8c7r',1744621747000,'log','info','e546',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (592,592,'run_m9guf1c03let8c7r',1744621748000,'log','info','e547',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (593,593,'run_m9guf1c03let8c7r',1744621749000,'log','info','e548',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (594,594,'run_m9guf1c03let8c7r',1744621750000,'log','info','e549',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (595,595,'run_m9guf1c03let8c7r',1744621751000,'log','info','e550',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (596,596,'run_m9guf1c03let8c7r',1744621752000,'log','info','e551',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (597,597,'run_m9guf1c03let8c7r',1744621753000,'log','info','e552',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (598,598,'run_m9guf1c03let8c7r',1744621754000,'log','info','e553',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (599,599,'run_m9guf1c03let8c7r',1744621755000,'log','info','e554',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (600,600,'run_m9guf1c03let8c7r',1744621756000,'log','info','e555',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (601,601,'run_m9guf1c03let8c7r',1744621757000,'log','info','e556',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (602,602,'run_m9guf1c03let8c7r',1744621758000,'log','info','e557',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (603,603,'run_m9guf1c03let8c7r',1744621759000,'log','info','e558',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (604,604,'run_m9guf1c03let8c7r',1744621760000,'log','info','e559',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (605,605,'run_m9guf1c03let8c7r',1744621761000,'log','info','e560',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (606,606,'run_m9guf1c03let8c7r',1744621762000,'log','info','e561',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (607,607,'run_m9guf1c03let8c7r',1744621763000,'log','info','e562',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (608,608,'run_m9guf1c03let8c7r',1744621764000,'log','info','e563',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (609,609,'run_m9guf1c03let8c7r',1744621765000,'log','info','e564',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (610,610,'run_m9guf1c03let8c7r',1744621766000,'log','info','e565',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (611,611,'run_m9guf1c03let8c7r',1744621767000,'log','info','e566',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (612,612,'run_m9guf1c03let8c7r',1744621768000,'log','info','e567',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (613,613,'run_m9guf1c03let8c7r',1744621769000,'log','info','e568',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (614,614,'run_m9guf1c03let8c7r',1744621770000,'log','info','e569',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (615,615,'run_m9guf1c03let8c7r',1744621771000,'log','info','e570',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (616,616,'run_m9guf1c03let8c7r',1744621772000,'log','info','e571',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (617,617,'run_m9guf1c03let8c7r',1744621773000,'log','info','e572',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (618,618,'run_m9guf1c03let8c7r',1744621774000,'log','info','e573',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (619,619,'run_m9guf1c03let8c7r',1744621775000,'log','info','e574',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (620,620,'run_m9guf1c03let8c7r',1744621776000,'log','info','e575',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (621,621,'run_m9guf1c03let8c7r',1744621777000,'log','info','e576',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (622,622,'run_m9guf1c03let8c7r',1744621778000,'log','info','e577',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (623,623,'run_m9guf1c03let8c7r',1744621779000,'log','info','e578',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (624,624,'run_m9guf1c03let8c7r',1744621780000,'log','info','e579',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (625,625,'run_m9guf1c03let8c7r',1744621781000,'log','info','e580',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (626,626,'run_m9guf1c03let8c7r',1744621782000,'log','info','e581',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (627,627,'run_m9guf1c03let8c7r',1744621783000,'log','info','e582',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (628,628,'run_m9guf1c03let8c7r',1744621784000,'log','info','e583',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (629,629,'run_m9guf1c03let8c7r',1744621785000,'log','info','e584',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (630,630,'run_m9guf1c03let8c7r',1744621786000,'log','info','e585',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (631,631,'run_m9guf1c03let8c7r',1744621787000,'log','info','e586',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (632,632,'run_m9guf1c03let8c7r',1744621788000,'log','info','e587',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (633,633,'run_m9guf1c03let8c7r',1744621789000,'log','info','e588',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (634,634,'run_m9guf1c03let8c7r',1744621790000,'log','info','e589',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (635,635,'run_m9guf1c03let8c7r',1744621791000,'log','info','e590',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (636,636,'run_m9guf1c03let8c7r',1744621792000,'log','info','e591',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (637,637,'run_m9guf1c03let8c7r',1744621793000,'log','info','e592',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (638,638,'run_m9guf1c03let8c7r',1744621794000,'log','info','e593',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (639,639,'run_m9guf1c03let8c7r',1744621795000,'log','info','e594',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (640,640,'run_m9guf1c03let8c7r',1744621796000,'log','info','e595',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (641,641,'run_m9guf1c03let8c7r',1744621797000,'log','info','e596',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (642,642,'run_m9guf1c03let8c7r',1744621798000,'log','info','e597',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (643,643,'run_m9guf1c03let8c7r',1744621799000,'log','info','e598',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (644,644,'run_m9guf1c03let8c7r',1744621800000,'log','info','e599',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (645,645,'run_m9guf1c03let8c7r',1744621801000,'log','info','e600',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (646,646,'run_m9guf1c03let8c7r',1744621802000,'log','info','e601',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (647,647,'run_m9guf1c03let8c7r',1744621803000,'log','info','e602',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (648,648,'run_m9guf1c03let8c7r',1744621804000,'log','info','e603',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (649,649,'run_m9guf1c03let8c7r',1744621805000,'log','info','e604',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (650,650,'run_m9guf1c03let8c7r',1744621806000,'log','info','e605',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (651,651,'run_m9guf1c03let8c7r',1744621807000,'log','info','e606',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (652,652,'run_m9guf1c03let8c7r',1744621808000,'log','info','e607',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (653,653,'run_m9guf1c03let8c7r',1744621809000,'log','info','e608',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (654,654,'run_m9guf1c03let8c7r',1744621810000,'log','info','e609',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (655,655,'run_m9guf1c03let8c7r',1744621811000,'log','info','e610',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (656,656,'run_m9guf1c03let8c7r',1744621812000,'log','info','e611',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (657,657,'run_m9guf1c03let8c7r',1744621813000,'log','info','e612',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (658,658,'run_m9guf1c03let8c7r',1744621814000,'log','info','e613',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (659,659,'run_m9guf1c03let8c7r',1744621815000,'log','info','e614',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (660,660,'run_m9guf1c03let8c7r',1744621816000,'log','info','e615',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (661,661,'run_m9guf1c03let8c7r',1744621817000,'log','info','e616',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (662,662,'run_m9guf1c03let8c7r',1744621818000,'log','info','e617',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (663,663,'run_m9guf1c03let8c7r',1744621819000,'log','info','e618',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (664,664,'run_m9guf1c03let8c7r',1744621820000,'log','info','e619',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (665,665,'run_m9guf1c03let8c7r',1744621821000,'log','info','e620',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (666,666,'run_m9guf1c03let8c7r',1744621822000,'log','info','e621',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (667,667,'run_m9guf1c03let8c7r',1744621823000,'log','info','e622',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (668,668,'run_m9guf1c03let8c7r',1744621824000,'log','info','e623',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (669,669,'run_m9guf1c03let8c7r',1744621825000,'log','info','e624',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (670,670,'run_m9guf1c03let8c7r',1744621826000,'log','info','e625',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (671,671,'run_m9guf1c03let8c7r',1744621827000,'log','info','e626',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (672,672,'run_m9guf1c03let8c7r',1744621828000,'log','info','e627',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (673,673,'run_m9guf1c03let8c7r',1744621829000,'log','info','e628',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (674,674,'run_m9guf1c03let8c7r',1744621830000,'log','info','e629',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (675,675,'run_m9guf1c03let8c7r',1744621831000,'log','info','e630',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (676,676,'run_m9guf1c03let8c7r',1744621832000,'log','info','e631',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (677,677,'run_m9guf1c03let8c7r',1744621833000,'log','info','e632',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (678,678,'run_m9guf1c03let8c7r',1744621834000,'log','info','e633',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (679,679,'run_m9guf1c03let8c7r',1744621835000,'log','info','e634',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (680,680,'run_m9guf1c03let8c7r',1744621836000,'log','info','e635',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (681,681,'run_m9guf1c03let8c7r',1744621837000,'log','info','e636',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (682,682,'run_m9guf1c03let8c7r',1744621838000,'log','info','e637',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (683,683,'run_m9guf1c03let8c7r',1744621839000,'log','info','e638',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (684,684,'run_m9guf1c03let8c7r',1744621840000,'log','info','e639',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (685,685,'run_m9guf1c03let8c7r',1744621841000,'log','info','e640',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (686,686,'run_m9guf1c03let8c7r',1744621842000,'log','info','e641',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (687,687,'run_m9guf1c03let8c7r',1744621843000,'log','info','e642',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (688,688,'run_m9guf1c03let8c7r',1744621844000,'log','info','e643',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (689,689,'run_m9guf1c03let8c7r',1744621845000,'log','info','e644',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (690,690,'run_m9guf1c03let8c7r',1744621846000,'log','info','e645',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (691,691,'run_m9guf1c03let8c7r',1744621847000,'log','info','e646',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (692,692,'run_m9guf1c03let8c7r',1744621848000,'log','info','e647',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (693,693,'run_m9guf1c03let8c7r',1744621849000,'log','info','e648',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (694,694,'run_m9guf1c03let8c7r',1744621850000,'log','info','e649',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (695,695,'run_m9guf1c03let8c7r',1744621851000,'log','info','e650',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (696,696,'run_m9guf1c03let8c7r',1744621852000,'log','info','e651',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (697,697,'run_m9guf1c03let8c7r',1744621853000,'log','info','e652',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (698,698,'run_m9guf1c03let8c7r',1744621854000,'log','info','e653',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (699,699,'run_m9guf1c03let8c7r',1744621855000,'log','info','e654',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (700,700,'run_m9guf1c03let8c7r',1744621856000,'log','info','e655',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (701,701,'run_m9guf1c03let8c7r',1744621857000,'log','info','e656',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (702,702,'run_m9guf1c03let8c7r',1744621858000,'log','info','e657',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (703,703,'run_m9guf1c03let8c7r',1744621859000,'log','info','e658',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (704,704,'run_m9guf1c03let8c7r',1744621860000,'log','info','e659',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (705,705,'run_m9guf1c03let8c7r',1744621861000,'log','info','e660',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (706,706,'run_m9guf1c03let8c7r',1744621862000,'log','info','e661',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (707,707,'run_m9guf1c03let8c7r',1744621863000,'log','info','e662',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (708,708,'run_m9guf1c03let8c7r',1744621864000,'log','info','e663',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (709,709,'run_m9guf1c03let8c7r',1744621865000,'log','info','e664',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (710,710,'run_m9guf1c03let8c7r',1744621866000,'log','info','e665',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (711,711,'run_m9guf1c03let8c7r',1744621867000,'log','info','e666',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (712,712,'run_m9guf1c03let8c7r',1744621868000,'log','info','e667',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (713,713,'run_m9guf1c03let8c7r',1744621869000,'log','info','e668',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (714,714,'run_m9guf1c03let8c7r',1744621870000,'log','info','e669',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (715,715,'run_m9guf1c03let8c7r',1744621871000,'log','info','e670',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (716,716,'run_m9guf1c03let8c7r',1744621872000,'log','info','e671',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (717,717,'run_m9guf1c03let8c7r',1744621873000,'log','info','e672',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (718,718,'run_m9guf1c03let8c7r',1744621874000,'log','info','e673',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (719,719,'run_m9guf1c03let8c7r',1744621875000,'log','info','e674',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (720,720,'run_m9guf1c03let8c7r',1744621876000,'log','info','e675',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (721,721,'run_m9guf1c03let8c7r',1744621877000,'log','info','e676',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (722,722,'run_m9guf1c03let8c7r',1744621878000,'log','info','e677',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (723,723,'run_m9guf1c03let8c7r',1744621879000,'log','info','e678',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (724,724,'run_m9guf1c03let8c7r',1744621880000,'log','info','e679',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (725,725,'run_m9guf1c03let8c7r',1744621881000,'log','info','e680',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (726,726,'run_m9guf1c03let8c7r',1744621882000,'log','info','e681',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (727,727,'run_m9guf1c03let8c7r',1744621883000,'log','info','e682',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (728,728,'run_m9guf1c03let8c7r',1744621884000,'log','info','e683',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (729,729,'run_m9guf1c03let8c7r',1744621885000,'log','info','e684',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (730,730,'run_m9guf1c03let8c7r',1744621886000,'log','info','e685',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (731,731,'run_m9guf1c03let8c7r',1744621887000,'log','info','e686',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (732,732,'run_m9guf1c03let8c7r',1744621888000,'log','info','e687',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (733,733,'run_m9guf1c03let8c7r',1744621889000,'log','info','e688',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (734,734,'run_m9guf1c03let8c7r',1744621890000,'log','info','e689',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (735,735,'run_m9guf1c03let8c7r',1744621891000,'log','info','e690',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (736,736,'run_m9guf1c03let8c7r',1744621892000,'log','info','e691',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (737,737,'run_m9guf1c03let8c7r',1744621893000,'log','info','e692',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (738,738,'run_m9guf1c03let8c7r',1744621894000,'log','info','e693',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (739,739,'run_m9guf1c03let8c7r',1744621895000,'log','info','e694',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (740,740,'run_m9guf1c03let8c7r',1744621896000,'log','info','e695',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (741,741,'run_m9guf1c03let8c7r',1744621897000,'log','info','e696',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (742,742,'run_m9guf1c03let8c7r',1744621898000,'log','info','e697',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (743,743,'run_m9guf1c03let8c7r',1744621899000,'log','info','e698',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (744,744,'run_m9guf1c03let8c7r',1744621900000,'log','info','e699',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (745,745,'run_m9guf1c03let8c7r',1744621901000,'log','info','e700',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (746,746,'run_m9guf1c03let8c7r',1744621902000,'log','info','e701',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (747,747,'run_m9guf1c03let8c7r',1744621903000,'log','info','e702',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (748,748,'run_m9guf1c03let8c7r',1744621904000,'log','info','e703',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (749,749,'run_m9guf1c03let8c7r',1744621905000,'log','info','e704',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (750,750,'run_m9guf1c03let8c7r',1744621906000,'log','info','e705',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (751,751,'run_m9guf1c03let8c7r',1744621907000,'log','info','e706',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (752,752,'run_m9guf1c03let8c7r',1744621908000,'log','info','e707',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (753,753,'run_m9guf1c03let8c7r',1744621909000,'log','info','e708',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (754,754,'run_m9guf1c03let8c7r',1744621910000,'log','info','e709',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (755,755,'run_m9guf1c03let8c7r',1744621911000,'log','info','e710',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (756,756,'run_m9guf1c03let8c7r',1744621912000,'log','info','e711',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (757,757,'run_m9guf1c03let8c7r',1744621913000,'log','info','e712',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (758,758,'run_m9guf1c03let8c7r',1744621914000,'log','info','e713',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (759,759,'run_m9guf1c03let8c7r',1744621915000,'log','info','e714',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (760,760,'run_m9guf1c03let8c7r',1744621916000,'log','info','e715',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (761,761,'run_m9guf1c03let8c7r',1744621917000,'log','info','e716',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (762,762,'run_m9guf1c03let8c7r',1744621918000,'log','info','e717',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (763,763,'run_m9guf1c03let8c7r',1744621919000,'log','info','e718',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (764,764,'run_m9guf1c03let8c7r',1744621920000,'log','info','e719',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (765,765,'run_m9guf1c03let8c7r',1744621921000,'log','info','e720',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (766,766,'run_m9guf1c03let8c7r',1744621922000,'log','info','e721',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (767,767,'run_m9guf1c03let8c7r',1744621923000,'log','info','e722',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (768,768,'run_m9guf1c03let8c7r',1744621924000,'log','info','e723',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (769,769,'run_m9guf1c03let8c7r',1744621925000,'log','info','e724',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (770,770,'run_m9guf1c03let8c7r',1744621926000,'log','info','e725',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (771,771,'run_m9guf1c03let8c7r',1744621927000,'log','info','e726',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (772,772,'run_m9guf1c03let8c7r',1744621928000,'log','info','e727',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (773,773,'run_m9guf1c03let8c7r',1744621929000,'log','info','e728',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (774,774,'run_m9guf1c03let8c7r',1744621930000,'log','info','e729',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (775,775,'run_m9guf1c03let8c7r',1744621931000,'log','info','e730',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (776,776,'run_m9guf1c03let8c7r',1744621932000,'log','info','e731',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (777,777,'run_m9guf1c03let8c7r',1744621933000,'log','info','e732',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (778,778,'run_m9guf1c03let8c7r',1744621934000,'log','info','e733',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (779,779,'run_m9guf1c03let8c7r',1744621935000,'log','info','e734',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (780,780,'run_m9guf1c03let8c7r',1744621936000,'log','info','e735',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (781,781,'run_m9guf1c03let8c7r',1744621937000,'log','info','e736',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (782,782,'run_m9guf1c03let8c7r',1744621938000,'log','info','e737',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (783,783,'run_m9guf1c03let8c7r',1744621939000,'log','info','e738',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (784,784,'run_m9guf1c03let8c7r',1744621940000,'log','info','e739',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (785,785,'run_m9guf1c03let8c7r',1744621941000,'log','info','e740',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (786,786,'run_m9guf1c03let8c7r',1744621942000,'log','info','e741',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (787,787,'run_m9guf1c03let8c7r',1744621943000,'log','info','e742',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (788,788,'run_m9guf1c03let8c7r',1744621944000,'log','info','e743',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (789,789,'run_m9guf1c03let8c7r',1744621945000,'log','info','e744',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (790,790,'run_m9guf1c03let8c7r',1744621946000,'log','info','e745',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (791,791,'run_m9guf1c03let8c7r',1744621947000,'log','info','e746',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (792,792,'run_m9guf1c03let8c7r',1744621948000,'log','info','e747',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (793,793,'run_m9guf1c03let8c7r',1744621949000,'log','info','e748',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (794,794,'run_m9guf1c03let8c7r',1744621950000,'log','info','e749',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (795,795,'run_m9guf1c03let8c7r',1744621951000,'log','info','e750',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (796,796,'run_m9guf1c03let8c7r',1744621952000,'log','info','e751',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (797,797,'run_m9guf1c03let8c7r',1744621953000,'log','info','e752',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (798,798,'run_m9guf1c03let8c7r',1744621954000,'log','info','e753',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (799,799,'run_m9guf1c03let8c7r',1744621955000,'log','info','e754',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (800,800,'run_m9guf1c03let8c7r',1744621956000,'log','info','e755',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (801,801,'run_m9guf1c03let8c7r',1744621957000,'log','info','e756',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (802,802,'run_m9guf1c03let8c7r',1744621958000,'log','info','e757',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (803,803,'run_m9guf1c03let8c7r',1744621959000,'log','info','e758',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (804,804,'run_m9guf1c03let8c7r',1744621960000,'log','info','e759',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (805,805,'run_m9guf1c03let8c7r',1744621961000,'log','info','e760',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (806,806,'run_m9guf1c03let8c7r',1744621962000,'log','info','e761',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (807,807,'run_m9guf1c03let8c7r',1744621963000,'log','info','e762',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (808,808,'run_m9guf1c03let8c7r',1744621964000,'log','info','e763',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (809,809,'run_m9guf1c03let8c7r',1744621965000,'log','info','e764',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (810,810,'run_m9guf1c03let8c7r',1744621966000,'log','info','e765',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (811,811,'run_m9guf1c03let8c7r',1744621967000,'log','info','e766',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (812,812,'run_m9guf1c03let8c7r',1744621968000,'log','info','e767',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (813,813,'run_m9guf1c03let8c7r',1744621969000,'log','info','e768',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (814,814,'run_m9guf1c03let8c7r',1744621970000,'log','info','e769',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (815,815,'run_m9guf1c03let8c7r',1744621971000,'log','info','e770',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (816,816,'run_m9guf1c03let8c7r',1744621972000,'log','info','e771',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (817,817,'run_m9guf1c03let8c7r',1744621973000,'log','info','e772',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (818,818,'run_m9guf1c03let8c7r',1744621974000,'log','info','e773',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (819,819,'run_m9guf1c03let8c7r',1744621975000,'log','info','e774',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (820,820,'run_m9guf1c03let8c7r',1744621976000,'log','info','e775',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (821,821,'run_m9guf1c03let8c7r',1744621977000,'log','info','e776',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (822,822,'run_m9guf1c03let8c7r',1744621978000,'log','info','e777',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (823,823,'run_m9guf1c03let8c7r',1744621979000,'log','info','e778',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (824,824,'run_m9guf1c03let8c7r',1744621980000,'log','info','e779',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (825,825,'run_m9guf1c03let8c7r',1744621981000,'log','info','e780',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (826,826,'run_m9guf1c03let8c7r',1744621982000,'log','info','e781',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (827,827,'run_m9guf1c03let8c7r',1744621983000,'log','info','e782',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (828,828,'run_m9guf1c03let8c7r',1744621984000,'log','info','e783',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (829,829,'run_m9guf1c03let8c7r',1744621985000,'log','info','e784',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (830,830,'run_m9guf1c03let8c7r',1744621986000,'log','info','e785',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (831,831,'run_m9guf1c03let8c7r',1744621987000,'log','info','e786',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (832,832,'run_m9guf1c03let8c7r',1744621988000,'log','info','e787',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (833,833,'run_m9guf1c03let8c7r',1744621989000,'log','info','e788',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (834,834,'run_m9guf1c03let8c7r',1744621990000,'log','info','e789',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (835,835,'run_m9guf1c03let8c7r',1744621991000,'log','info','e790',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (836,836,'run_m9guf1c03let8c7r',1744621992000,'log','info','e791',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (837,837,'run_m9guf1c03let8c7r',1744621993000,'log','info','e792',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (838,838,'run_m9guf1c03let8c7r',1744621994000,'log','info','e793',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (839,839,'run_m9guf1c03let8c7r',1744621995000,'log','info','e794',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (840,840,'run_m9guf1c03let8c7r',1744621996000,'log','info','e795',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (841,841,'run_m9guf1c03let8c7r',1744621997000,'log','info','e796',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (842,842,'run_m9guf1c03let8c7r',1744621998000,'log','info','e797',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (843,843,'run_m9guf1c03let8c7r',1744621999000,'log','info','e798',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (844,844,'run_m9guf1c03let8c7r',1744622000000,'log','info','e799',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (845,845,'run_m9guf1c03let8c7r',1744622001000,'log','info','e800',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (846,846,'run_m9guf1c03let8c7r',1744622002000,'log','info','e801',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (847,847,'run_m9guf1c03let8c7r',1744622003000,'log','info','e802',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (848,848,'run_m9guf1c03let8c7r',1744622004000,'log','info','e803',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (849,849,'run_m9guf1c03let8c7r',1744622005000,'log','info','e804',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (850,850,'run_m9guf1c03let8c7r',1744622006000,'log','info','e805',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (851,851,'run_m9guf1c03let8c7r',1744622007000,'log','info','e806',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (852,852,'run_m9guf1c03let8c7r',1744622008000,'log','info','e807',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (853,853,'run_m9guf1c03let8c7r',1744622009000,'log','info','e808',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (854,854,'run_m9guf1c03let8c7r',1744622010000,'log','info','e809',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (855,855,'run_m9guf1c03let8c7r',1744622011000,'log','info','e810',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (856,856,'run_m9guf1c03let8c7r',1744622012000,'log','info','e811',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (857,857,'run_m9guf1c03let8c7r',1744622013000,'log','info','e812',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (858,858,'run_m9guf1c03let8c7r',1744622014000,'log','info','e813',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (859,859,'run_m9guf1c03let8c7r',1744622015000,'log','info','e814',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (860,860,'run_m9guf1c03let8c7r',1744622016000,'log','info','e815',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (861,861,'run_m9guf1c03let8c7r',1744622017000,'log','info','e816',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (862,862,'run_m9guf1c03let8c7r',1744622018000,'log','info','e817',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (863,863,'run_m9guf1c03let8c7r',1744622019000,'log','info','e818',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (864,864,'run_m9guf1c03let8c7r',1744622020000,'log','info','e819',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (865,865,'run_m9guf1c03let8c7r',1744622021000,'log','info','e820',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (866,866,'run_m9guf1c03let8c7r',1744622022000,'log','info','e821',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (867,867,'run_m9guf1c03let8c7r',1744622023000,'log','info','e822',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (868,868,'run_m9guf1c03let8c7r',1744622024000,'log','info','e823',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (869,869,'run_m9guf1c03let8c7r',1744622025000,'log','info','e824',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (870,870,'run_m9guf1c03let8c7r',1744622026000,'log','info','e825',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (871,871,'run_m9guf1c03let8c7r',1744622027000,'log','info','e826',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (872,872,'run_m9guf1c03let8c7r',1744622028000,'log','info','e827',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (873,873,'run_m9guf1c03let8c7r',1744622029000,'log','info','e828',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (874,874,'run_m9guf1c03let8c7r',1744622030000,'log','info','e829',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (875,875,'run_m9guf1c03let8c7r',1744622031000,'log','info','e830',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (876,876,'run_m9guf1c03let8c7r',1744622032000,'log','info','e831',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (877,877,'run_m9guf1c03let8c7r',1744622033000,'log','info','e832',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (878,878,'run_m9guf1c03let8c7r',1744622034000,'log','info','e833',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (879,879,'run_m9guf1c03let8c7r',1744622035000,'log','info','e834',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (880,880,'run_m9guf1c03let8c7r',1744622036000,'log','info','e835',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (881,881,'run_m9guf1c03let8c7r',1744622037000,'log','info','e836',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (882,882,'run_m9guf1c03let8c7r',1744622038000,'log','info','e837',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (883,883,'run_m9guf1c03let8c7r',1744622039000,'log','info','e838',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (884,884,'run_m9guf1c03let8c7r',1744622040000,'log','info','e839',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (885,885,'run_m9guf1c03let8c7r',1744622041000,'log','info','e840',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (886,886,'run_m9guf1c03let8c7r',1744622042000,'log','info','e841',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (887,887,'run_m9guf1c03let8c7r',1744622043000,'log','info','e842',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (888,888,'run_m9guf1c03let8c7r',1744622044000,'log','info','e843',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (889,889,'run_m9guf1c03let8c7r',1744622045000,'log','info','e844',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (890,890,'run_m9guf1c03let8c7r',1744622046000,'log','info','e845',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (891,891,'run_m9guf1c03let8c7r',1744622047000,'log','info','e846',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (892,892,'run_m9guf1c03let8c7r',1744622048000,'log','info','e847',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (893,893,'run_m9guf1c03let8c7r',1744622049000,'log','info','e848',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (894,894,'run_m9guf1c03let8c7r',1744622050000,'log','info','e849',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (895,895,'run_m9guf1c03let8c7r',1744622051000,'log','info','e850',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (896,896,'run_m9guf1c03let8c7r',1744622052000,'log','info','e851',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (897,897,'run_m9guf1c03let8c7r',1744622053000,'log','info','e852',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (898,898,'run_m9guf1c03let8c7r',1744622054000,'log','info','e853',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (899,899,'run_m9guf1c03let8c7r',1744622055000,'log','info','e854',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (900,900,'run_m9guf1c03let8c7r',1744622056000,'log','info','e855',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (901,901,'run_m9guf1c03let8c7r',1744622057000,'log','info','e856',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (902,902,'run_m9guf1c03let8c7r',1744622058000,'log','info','e857',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (903,903,'run_m9guf1c03let8c7r',1744622059000,'log','info','e858',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (904,904,'run_m9guf1c03let8c7r',1744622060000,'log','info','e859',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (905,905,'run_m9guf1c03let8c7r',1744622061000,'log','info','e860',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (906,906,'run_m9guf1c03let8c7r',1744622062000,'log','info','e861',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (907,907,'run_m9guf1c03let8c7r',1744622063000,'log','info','e862',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (908,908,'run_m9guf1c03let8c7r',1744622064000,'log','info','e863',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (909,909,'run_m9guf1c03let8c7r',1744622065000,'log','info','e864',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (910,910,'run_m9guf1c03let8c7r',1744622066000,'log','info','e865',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (911,911,'run_m9guf1c03let8c7r',1744622067000,'log','info','e866',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (912,912,'run_m9guf1c03let8c7r',1744622068000,'log','info','e867',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (913,913,'run_m9guf1c03let8c7r',1744622069000,'log','info','e868',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (914,914,'run_m9guf1c03let8c7r',1744622070000,'log','info','e869',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (915,915,'run_m9guf1c03let8c7r',1744622071000,'log','info','e870',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (916,916,'run_m9guf1c03let8c7r',1744622072000,'log','info','e871',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (917,917,'run_m9guf1c03let8c7r',1744622073000,'log','info','e872',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (918,918,'run_m9guf1c03let8c7r',1744622074000,'log','info','e873',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (919,919,'run_m9guf1c03let8c7r',1744622075000,'log','info','e874',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (920,920,'run_m9guf1c03let8c7r',1744622076000,'log','info','e875',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (921,921,'run_m9guf1c03let8c7r',1744622077000,'log','info','e876',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (922,922,'run_m9guf1c03let8c7r',1744622078000,'log','info','e877',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (923,923,'run_m9guf1c03let8c7r',1744622079000,'log','info','e878',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (924,924,'run_m9guf1c03let8c7r',1744622080000,'log','info','e879',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (925,925,'run_m9guf1c03let8c7r',1744622081000,'log','info','e880',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (926,926,'run_m9guf1c03let8c7r',1744622082000,'log','info','e881',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (927,927,'run_m9guf1c03let8c7r',1744622083000,'log','info','e882',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (928,928,'run_m9guf1c03let8c7r',1744622084000,'log','info','e883',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (929,929,'run_m9guf1c03let8c7r',1744622085000,'log','info','e884',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (930,930,'run_m9guf1c03let8c7r',1744622086000,'log','info','e885',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (931,931,'run_m9guf1c03let8c7r',1744622087000,'log','info','e886',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (932,932,'run_m9guf1c03let8c7r',1744622088000,'log','info','e887',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (933,933,'run_m9guf1c03let8c7r',1744622089000,'log','info','e888',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (934,934,'run_m9guf1c03let8c7r',1744622090000,'log','info','e889',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (935,935,'run_m9guf1c03let8c7r',1744622091000,'log','info','e890',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (936,936,'run_m9guf1c03let8c7r',1744622092000,'log','info','e891',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (937,937,'run_m9guf1c03let8c7r',1744622093000,'log','info','e892',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (938,938,'run_m9guf1c03let8c7r',1744622094000,'log','info','e893',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (939,939,'run_m9guf1c03let8c7r',1744622095000,'log','info','e894',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (940,940,'run_m9guf1c03let8c7r',1744622096000,'log','info','e895',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (941,941,'run_m9guf1c03let8c7r',1744622097000,'log','info','e896',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (942,942,'run_m9guf1c03let8c7r',1744622098000,'log','info','e897',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (943,943,'run_m9guf1c03let8c7r',1744622099000,'log','info','e898',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (944,944,'run_m9guf1c03let8c7r',1744622100000,'log','info','e899',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (945,945,'run_m9guf1c03let8c7r',1744622101000,'log','info','e900',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (946,946,'run_m9guf1c03let8c7r',1744622102000,'log','info','e901',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (947,947,'run_m9guf1c03let8c7r',1744622103000,'log','info','e902',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (948,948,'run_m9guf1c03let8c7r',1744622104000,'log','info','e903',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (949,949,'run_m9guf1c03let8c7r',1744622105000,'log','info','e904',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (950,950,'run_m9guf1c03let8c7r',1744622106000,'log','info','e905',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (951,951,'run_m9guf1c03let8c7r',1744622107000,'log','info','e906',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (952,952,'run_m9guf1c03let8c7r',1744622108000,'log','info','e907',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (953,953,'run_m9guf1c03let8c7r',1744622109000,'log','info','e908',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (954,954,'run_m9guf1c03let8c7r',1744622110000,'log','info','e909',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (955,955,'run_m9guf1c03let8c7r',1744622111000,'log','info','e910',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (956,956,'run_m9guf1c03let8c7r',1744622112000,'log','info','e911',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (957,957,'run_m9guf1c03let8c7r',1744622113000,'log','info','e912',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (958,958,'run_m9guf1c03let8c7r',1744622114000,'log','info','e913',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (959,959,'run_m9guf1c03let8c7r',1744622115000,'log','info','e914',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (960,960,'run_m9guf1c03let8c7r',1744622116000,'log','info','e915',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (961,961,'run_m9guf1c03let8c7r',1744622117000,'log','info','e916',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (962,962,'run_m9guf1c03let8c7r',1744622118000,'log','info','e917',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (963,963,'run_m9guf1c03let8c7r',1744622119000,'log','info','e918',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (964,964,'run_m9guf1c03let8c7r',1744622120000,'log','info','e919',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (965,965,'run_m9guf1c03let8c7r',1744622121000,'log','info','e920',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (966,966,'run_m9guf1c03let8c7r',1744622122000,'log','info','e921',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (967,967,'run_m9guf1c03let8c7r',1744622123000,'log','info','e922',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (968,968,'run_m9guf1c03let8c7r',1744622124000,'log','info','e923',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (969,969,'run_m9guf1c03let8c7r',1744622125000,'log','info','e924',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (970,970,'run_m9guf1c03let8c7r',1744622126000,'log','info','e925',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (971,971,'run_m9guf1c03let8c7r',1744622127000,'log','info','e926',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (972,972,'run_m9guf1c03let8c7r',1744622128000,'log','info','e927',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (973,973,'run_m9guf1c03let8c7r',1744622129000,'log','info','e928',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (974,974,'run_m9guf1c03let8c7r',1744622130000,'log','info','e929',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (975,975,'run_m9guf1c03let8c7r',1744622131000,'log','info','e930',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (976,976,'run_m9guf1c03let8c7r',1744622132000,'log','info','e931',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (977,977,'run_m9guf1c03let8c7r',1744622133000,'log','info','e932',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (978,978,'run_m9guf1c03let8c7r',1744622134000,'log','info','e933',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (979,979,'run_m9guf1c03let8c7r',1744622135000,'log','info','e934',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (980,980,'run_m9guf1c03let8c7r',1744622136000,'log','info','e935',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (981,981,'run_m9guf1c03let8c7r',1744622137000,'log','info','e936',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (982,982,'run_m9guf1c03let8c7r',1744622138000,'log','info','e937',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (983,983,'run_m9guf1c03let8c7r',1744622139000,'log','info','e938',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (984,984,'run_m9guf1c03let8c7r',1744622140000,'log','info','e939',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (985,985,'run_m9guf1c03let8c7r',1744622141000,'log','info','e940',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (986,986,'run_m9guf1c03let8c7r',1744622142000,'log','info','e941',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (987,987,'run_m9guf1c03let8c7r',1744622143000,'log','info','e942',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (988,988,'run_m9guf1c03let8c7r',1744622144000,'log','info','e943',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (989,989,'run_m9guf1c03let8c7r',1744622145000,'log','info','e944',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (990,990,'run_m9guf1c03let8c7r',1744622146000,'log','info','e945',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (991,991,'run_m9guf1c03let8c7r',1744622147000,'log','info','e946',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (992,992,'run_m9guf1c03let8c7r',1744622148000,'log','info','e947',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (993,993,'run_m9guf1c03let8c7r',1744622149000,'log','info','e948',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (994,994,'run_m9guf1c03let8c7r',1744622150000,'log','info','e949',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (995,995,'run_m9guf1c03let8c7r',1744622151000,'log','info','e950',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (996,996,'run_m9guf1c03let8c7r',1744622152000,'log','info','e951',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (997,997,'run_m9guf1c03let8c7r',1744622153000,'log','info','e952',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (998,998,'run_m9guf1c03let8c7r',1744622154000,'log','info','e953',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (999,999,'run_m9guf1c03let8c7r',1744622155000,'log','info','e954',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1000,1000,'run_m9guf1c03let8c7r',1744622156000,'log','info','e955',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1001,1001,'run_m9guf1c03let8c7r',1744622157000,'log','info','e956',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1002,1002,'run_m9guf1c03let8c7r',1744622158000,'log','info','e957',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1003,1003,'run_m9guf1c03let8c7r',1744622159000,'log','info','e958',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1004,1004,'run_m9guf1c03let8c7r',1744622160000,'log','info','e959',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1005,1005,'run_m9guf1c03let8c7r',1744622161000,'log','info','e960',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1006,1006,'run_m9guf1c03let8c7r',1744622162000,'log','info','e961',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1007,1007,'run_m9guf1c03let8c7r',1744622163000,'log','info','e962',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1008,1008,'run_m9guf1c03let8c7r',1744622164000,'log','info','e963',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1009,1009,'run_m9guf1c03let8c7r',1744622165000,'log','info','e964',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1010,1010,'run_m9guf1c03let8c7r',1744622166000,'log','info','e965',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1011,1011,'run_m9guf1c03let8c7r',1744622167000,'log','info','e966',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1012,1012,'run_m9guf1c03let8c7r',1744622168000,'log','info','e967',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1013,1013,'run_m9guf1c03let8c7r',1744622169000,'log','info','e968',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1014,1014,'run_m9guf1c03let8c7r',1744622170000,'log','info','e969',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1015,1015,'run_m9guf1c03let8c7r',1744622171000,'log','info','e970',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1016,1016,'run_m9guf1c03let8c7r',1744622172000,'log','info','e971',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1017,1017,'run_m9guf1c03let8c7r',1744622173000,'log','info','e972',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1018,1018,'run_m9guf1c03let8c7r',1744622174000,'log','info','e973',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1019,1019,'run_m9guf1c03let8c7r',1744622175000,'log','info','e974',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1020,1020,'run_m9guf1c03let8c7r',1744622176000,'log','info','e975',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1021,1021,'run_m9guf1c03let8c7r',1744622177000,'log','info','e976',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1022,1022,'run_m9guf1c03let8c7r',1744622178000,'log','info','e977',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1023,1023,'run_m9guf1c03let8c7r',1744622179000,'log','info','e978',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1024,1024,'run_m9guf1c03let8c7r',1744622180000,'log','info','e979',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1025,1025,'run_m9guf1c03let8c7r',1744622181000,'log','info','e980',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1026,1026,'run_m9guf1c03let8c7r',1744622182000,'log','info','e981',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1027,1027,'run_m9guf1c03let8c7r',1744622183000,'log','info','e982',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1028,1028,'run_m9guf1c03let8c7r',1744622184000,'log','info','e983',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1029,1029,'run_m9guf1c03let8c7r',1744622185000,'log','info','e984',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1030,1030,'run_m9guf1c03let8c7r',1744622186000,'log','info','e985',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1031,1031,'run_m9guf1c03let8c7r',1744622187000,'log','info','e986',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1032,1032,'run_m9guf1c03let8c7r',1744622188000,'log','info','e987',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1033,1033,'run_m9guf1c03let8c7r',1744622189000,'log','info','e988',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1034,1034,'run_m9guf1c03let8c7r',1744622190000,'log','info','e989',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1035,1035,'run_m9guf1c03let8c7r',1744622191000,'log','info','e990',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1036,1036,'run_m9guf1c03let8c7r',1744622192000,'log','info','e991',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1037,1037,'run_m9guf1c03let8c7r',1744622193000,'log','info','e992',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1038,1038,'run_m9guf1c03let8c7r',1744622194000,'log','info','e993',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1039,1039,'run_m9guf1c03let8c7r',1744622195000,'log','info','e994',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1040,1040,'run_m9guf1c03let8c7r',1744622196000,'log','info','e995',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1041,1041,'run_m9guf1c03let8c7r',1744622197000,'log','info','e996',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1042,1042,'run_m9guf1c03let8c7r',1744622198000,'log','info','e997',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1043,1043,'run_m9guf1c03let8c7r',1744622199000,'log','info','e998',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1044,1044,'run_m9guf1c03let8c7r',1744622200000,'log','info','e999',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1045,1045,'run_m9guf1c03let8c7r',1744622201000,'log','info','e1000',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1046,1046,'run_m9guf1c03let8c7r',1744622202000,'log','info','e1001',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1047,1047,'run_m9guf1c03let8c7r',1744622203000,'log','info','e1002',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1048,1048,'run_m9guf1c03let8c7r',1744622204000,'log','info','e1003',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1049,1049,'run_m9guf1c03let8c7r',1744622205000,'log','info','e1004',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1050,1050,'run_m9guf1c03let8c7r',1744622206000,'log','info','e1005',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1051,1051,'run_m9guf1c03let8c7r',1744622207000,'log','info','e1006',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1052,1052,'run_m9guf1c03let8c7r',1744622208000,'log','info','e1007',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1053,1053,'run_m9guf1c03let8c7r',1744622209000,'log','info','e1008',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1054,1054,'run_m9guf1c03let8c7r',1744622210000,'log','info','e1009',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1055,1055,'run_m9guf1c03let8c7r',1744622211000,'log','info','e1010',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1056,1056,'run_m9guf1c03let8c7r',1744622212000,'log','info','e1011',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1057,1057,'run_m9guf1c03let8c7r',1744622213000,'log','info','e1012',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1058,1058,'run_m9guf1c03let8c7r',1744622214000,'log','info','e1013',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1059,1059,'run_m9guf1c03let8c7r',1744622215000,'log','info','e1014',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1060,1060,'run_m9guf1c03let8c7r',1744622216000,'log','info','e1015',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1061,1061,'run_m9guf1c03let8c7r',1744622217000,'log','info','e1016',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1062,1062,'run_m9guf1c03let8c7r',1744622218000,'log','info','e1017',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1063,1063,'run_m9guf1c03let8c7r',1744622219000,'log','info','e1018',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1064,1064,'run_m9guf1c03let8c7r',1744622220000,'log','info','e1019',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1065,1065,'run_m9guf1c03let8c7r',1744622221000,'log','info','e1020',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1066,1066,'run_m9guf1c03let8c7r',1744622222000,'log','info','e1021',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1067,1067,'run_m9guf1c03let8c7r',1744622223000,'log','info','e1022',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1068,1068,'run_m9guf1c03let8c7r',1744622224000,'log','info','e1023',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1069,1069,'run_m9guf1c03let8c7r',1744622225000,'log','info','e1024',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1070,1070,'run_m9guf1c03let8c7r',1744622226000,'log','info','e1025',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1071,1071,'run_m9guf1c03let8c7r',1744622227000,'log','info','e1026',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1072,1072,'run_m9guf1c03let8c7r',1744622228000,'log','info','e1027',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1073,1073,'run_m9guf1c03let8c7r',1744622229000,'log','info','e1028',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1074,1074,'run_m9guf1c03let8c7r',1744622230000,'log','info','e1029',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1075,1075,'run_m9guf1c03let8c7r',1744622231000,'log','info','e1030',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1076,1076,'run_m9guf1c03let8c7r',1744622232000,'log','info','e1031',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1077,1077,'run_m9guf1c03let8c7r',1744622233000,'log','info','e1032',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1078,1078,'run_m9guf1c03let8c7r',1744622234000,'log','info','e1033',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1079,1079,'run_m9guf1c03let8c7r',1744622235000,'log','info','e1034',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1080,1080,'run_m9guf1c03let8c7r',1744622236000,'log','info','e1035',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1081,1081,'run_m9guf1c03let8c7r',1744622237000,'log','info','e1036',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1082,1082,'run_m9guf1c03let8c7r',1744622238000,'log','info','e1037',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1083,1083,'run_m9guf1c03let8c7r',1744622239000,'log','info','e1038',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1084,1084,'run_m9guf1c03let8c7r',1744622240000,'log','info','e1039',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1085,1085,'run_m9guf1c03let8c7r',1744622241000,'log','info','e1040',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1086,1086,'run_m9guf1c03let8c7r',1744622242000,'log','info','e1041',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1087,1087,'run_m9guf1c03let8c7r',1744622243000,'log','info','e1042',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1088,1088,'run_m9guf1c03let8c7r',1744622244000,'log','info','e1043',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1089,1089,'run_m9guf1c03let8c7r',1744622245000,'log','info','e1044',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1090,1090,'run_m9guf1c03let8c7r',1744622246000,'log','info','e1045',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1091,1091,'run_m9guf1c03let8c7r',1744622247000,'log','info','e1046',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1092,1092,'run_m9guf1c03let8c7r',1744622248000,'log','info','e1047',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1093,1093,'run_m9guf1c03let8c7r',1744622249000,'log','info','e1048',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1094,1094,'run_m9guf1c03let8c7r',1744622250000,'log','info','e1049',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1095,1095,'run_m9guf1c03let8c7r',1744622251000,'log','info','e1050',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1096,1096,'run_m9guf1c03let8c7r',1744622252000,'log','info','e1051',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1097,1097,'run_m9guf1c03let8c7r',1744622253000,'log','info','e1052',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1098,1098,'run_m9guf1c03let8c7r',1744622254000,'log','info','e1053',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1099,1099,'run_m9guf1c03let8c7r',1744622255000,'log','info','e1054',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1100,1100,'run_m9guf1c03let8c7r',1744622256000,'log','info','e1055',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1101,1101,'run_m9guf1c03let8c7r',1744622257000,'log','info','e1056',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1102,1102,'run_m9guf1c03let8c7r',1744622258000,'log','info','e1057',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1103,1103,'run_m9guf1c03let8c7r',1744622259000,'log','info','e1058',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1104,1104,'run_m9guf1c03let8c7r',1744622260000,'log','info','e1059',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1105,1105,'run_m9guf1c03let8c7r',1744622261000,'log','info','e1060',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1106,1106,'run_m9guf1c03let8c7r',1744622262000,'log','info','e1061',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1107,1107,'run_m9guf1c03let8c7r',1744622263000,'log','info','e1062',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1108,1108,'run_m9guf1c03let8c7r',1744622264000,'log','info','e1063',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1109,1109,'run_m9guf1c03let8c7r',1744622265000,'log','info','e1064',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1110,1110,'run_m9guf1c03let8c7r',1744622266000,'log','info','e1065',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1111,1111,'run_m9guf1c03let8c7r',1744622267000,'log','info','e1066',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1112,1112,'run_m9guf1c03let8c7r',1744622268000,'log','info','e1067',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1113,1113,'run_m9guf1c03let8c7r',1744622269000,'log','info','e1068',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1114,1114,'run_m9guf1c03let8c7r',1744622270000,'log','info','e1069',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1115,1115,'run_m9guf1c03let8c7r',1744622271000,'log','info','e1070',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1116,1116,'run_m9guf1c03let8c7r',1744622272000,'log','info','e1071',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1117,1117,'run_m9guf1c03let8c7r',1744622273000,'log','info','e1072',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1118,1118,'run_m9guf1c03let8c7r',1744622274000,'log','info','e1073',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1119,1119,'run_m9guf1c03let8c7r',1744622275000,'log','info','e1074',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1120,1120,'run_m9guf1c03let8c7r',1744622276000,'log','info','e1075',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1121,1121,'run_m9guf1c03let8c7r',1744622277000,'log','info','e1076',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1122,1122,'run_m9guf1c03let8c7r',1744622278000,'log','info','e1077',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1123,1123,'run_m9guf1c03let8c7r',1744622279000,'log','info','e1078',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1124,1124,'run_m9guf1c03let8c7r',1744622280000,'log','info','e1079',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1125,1125,'run_m9guf1c03let8c7r',1744622281000,'log','info','e1080',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1126,1126,'run_m9guf1c03let8c7r',1744622282000,'log','info','e1081',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1127,1127,'run_m9guf1c03let8c7r',1744622283000,'log','info','e1082',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1128,1128,'run_m9guf1c03let8c7r',1744622284000,'log','info','e1083',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1129,1129,'run_m9guf1c03let8c7r',1744622285000,'log','info','e1084',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1130,1130,'run_m9guf1c03let8c7r',1744622286000,'log','info','e1085',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1131,1131,'run_m9guf1c03let8c7r',1744622287000,'log','info','e1086',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1132,1132,'run_m9guf1c03let8c7r',1744622288000,'log','info','e1087',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1133,1133,'run_m9guf1c03let8c7r',1744622289000,'log','info','e1088',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1134,1134,'run_m9guf1c03let8c7r',1744622290000,'log','info','e1089',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1135,1135,'run_m9guf1c03let8c7r',1744622291000,'log','info','e1090',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1136,1136,'run_m9guf1c03let8c7r',1744622292000,'log','info','e1091',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1137,1137,'run_m9guf1c03let8c7r',1744622293000,'log','info','e1092',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1138,1138,'run_m9guf1c03let8c7r',1744622294000,'log','info','e1093',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1139,1139,'run_m9guf1c03let8c7r',1744622295000,'log','info','e1094',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1140,1140,'run_m9guf1c03let8c7r',1744622296000,'log','info','e1095',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1141,1141,'run_m9guf1c03let8c7r',1744622297000,'log','info','e1096',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1142,1142,'run_m9guf1c03let8c7r',1744622298000,'log','info','e1097',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1143,1143,'run_m9guf1c03let8c7r',1744622299000,'log','info','e1098',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1144,1144,'run_m9guf1c03let8c7r',1744622300000,'log','info','e1099',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1145,1145,'run_m9guf1c03let8c7r',1744622301000,'log','info','e1100',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1146,1146,'run_m9guf1c03let8c7r',1744622302000,'log','info','e1101',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1147,1147,'run_m9guf1c03let8c7r',1744622303000,'log','info','e1102',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1148,1148,'run_m9guf1c03let8c7r',1744622304000,'log','info','e1103',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1149,1149,'run_m9guf1c03let8c7r',1744622305000,'log','info','e1104',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1150,1150,'run_m9guf1c03let8c7r',1744622306000,'log','info','e1105',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1151,1151,'run_m9guf1c03let8c7r',1744622307000,'log','info','e1106',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1152,1152,'run_m9guf1c03let8c7r',1744622308000,'log','info','e1107',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1153,1153,'run_m9guf1c03let8c7r',1744622309000,'log','info','e1108',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1154,1154,'run_m9guf1c03let8c7r',1744622310000,'log','info','e1109',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1155,1155,'run_m9guf1c03let8c7r',1744622311000,'log','info','e1110',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1156,1156,'run_m9guf1c03let8c7r',1744622312000,'log','info','e1111',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1157,1157,'run_m9guf1c03let8c7r',1744622313000,'log','info','e1112',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1158,1158,'run_m9guf1c03let8c7r',1744622314000,'log','info','e1113',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1159,1159,'run_m9guf1c03let8c7r',1744622315000,'log','info','e1114',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1160,1160,'run_m9guf1c03let8c7r',1744622316000,'log','info','e1115',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1161,1161,'run_m9guf1c03let8c7r',1744622317000,'log','info','e1116',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1162,1162,'run_m9guf1c03let8c7r',1744622318000,'log','info','e1117',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1163,1163,'run_m9guf1c03let8c7r',1744622319000,'log','info','e1118',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1164,1164,'run_m9guf1c03let8c7r',1744622320000,'log','info','e1119',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1165,1165,'run_m9guf1c03let8c7r',1744622321000,'log','info','e1120',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1166,1166,'run_m9guf1c03let8c7r',1744622322000,'log','info','e1121',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1167,1167,'run_m9guf1c03let8c7r',1744622323000,'log','info','e1122',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1168,1168,'run_m9guf1c03let8c7r',1744622324000,'log','info','e1123',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1169,1169,'run_m9guf1c03let8c7r',1744622325000,'log','info','e1124',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1170,1170,'run_m9guf1c03let8c7r',1744622326000,'log','info','e1125',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1171,1171,'run_m9guf1c03let8c7r',1744622327000,'log','info','e1126',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1172,1172,'run_m9guf1c03let8c7r',1744622328000,'log','info','e1127',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1173,1173,'run_m9guf1c03let8c7r',1744622329000,'log','info','e1128',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1174,1174,'run_m9guf1c03let8c7r',1744622330000,'log','info','e1129',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1175,1175,'run_m9guf1c03let8c7r',1744622331000,'log','info','e1130',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1176,1176,'run_m9guf1c03let8c7r',1744622332000,'log','info','e1131',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1177,1177,'run_m9guf1c03let8c7r',1744622333000,'log','info','e1132',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1178,1178,'run_m9guf1c03let8c7r',1744622334000,'log','info','e1133',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1179,1179,'run_m9guf1c03let8c7r',1744622335000,'log','info','e1134',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1180,1180,'run_m9guf1c03let8c7r',1744622336000,'log','info','e1135',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1181,1181,'run_m9guf1c03let8c7r',1744622337000,'log','info','e1136',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1182,1182,'run_m9guf1c03let8c7r',1744622338000,'log','info','e1137',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1183,1183,'run_m9guf1c03let8c7r',1744622339000,'log','info','e1138',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1184,1184,'run_m9guf1c03let8c7r',1744622340000,'log','info','e1139',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1185,1185,'run_m9guf1c03let8c7r',1744622341000,'log','info','e1140',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1186,1186,'run_m9guf1c03let8c7r',1744622342000,'log','info','e1141',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1187,1187,'run_m9guf1c03let8c7r',1744622343000,'log','info','e1142',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1188,1188,'run_m9guf1c03let8c7r',1744622344000,'log','info','e1143',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1189,1189,'run_m9guf1c03let8c7r',1744622345000,'log','info','e1144',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1190,1190,'run_m9guf1c03let8c7r',1744622346000,'log','info','e1145',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1191,1191,'run_m9guf1c03let8c7r',1744622347000,'log','info','e1146',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1192,1192,'run_m9guf1c03let8c7r',1744622348000,'log','info','e1147',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1193,1193,'run_m9guf1c03let8c7r',1744622349000,'log','info','e1148',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1194,1194,'run_m9guf1c03let8c7r',1744622350000,'log','info','e1149',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1195,1195,'run_m9guf1c03let8c7r',1744622351000,'log','info','e1150',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1196,1196,'run_m9guf1c03let8c7r',1744622352000,'log','info','e1151',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1197,1197,'run_m9guf1c03let8c7r',1744622353000,'log','info','e1152',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1198,1198,'run_m9guf1c03let8c7r',1744622354000,'log','info','e1153',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1199,1199,'run_m9guf1c03let8c7r',1744622355000,'log','info','e1154',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1200,1200,'run_m9guf1c03let8c7r',1744622356000,'log','info','e1155',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1201,1201,'run_m9guf1c03let8c7r',1744622357000,'log','info','e1156',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1202,1202,'run_m9guf1c03let8c7r',1744622358000,'log','info','e1157',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1203,1203,'run_m9guf1c03let8c7r',1744622359000,'log','info','e1158',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1204,1204,'run_m9guf1c03let8c7r',1744622360000,'log','info','e1159',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1205,1205,'run_m9guf1c03let8c7r',1744622361000,'log','info','e1160',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1206,1206,'run_m9guf1c03let8c7r',1744622362000,'log','info','e1161',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1207,1207,'run_m9guf1c03let8c7r',1744622363000,'log','info','e1162',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1208,1208,'run_m9guf1c03let8c7r',1744622364000,'log','info','e1163',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1209,1209,'run_m9guf1c03let8c7r',1744622365000,'log','info','e1164',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1210,1210,'run_m9guf1c03let8c7r',1744622366000,'log','info','e1165',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1211,1211,'run_m9guf1c03let8c7r',1744622367000,'log','info','e1166',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1212,1212,'run_m9guf1c03let8c7r',1744622368000,'log','info','e1167',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1213,1213,'run_m9guf1c03let8c7r',1744622369000,'log','info','e1168',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1214,1214,'run_m9guf1c03let8c7r',1744622370000,'log','info','e1169',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1215,1215,'run_m9guf1c03let8c7r',1744622371000,'log','info','e1170',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1216,1216,'run_m9guf1c03let8c7r',1744622372000,'log','info','e1171',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1217,1217,'run_m9guf1c03let8c7r',1744622373000,'log','info','e1172',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1218,1218,'run_m9guf1c03let8c7r',1744622374000,'log','info','e1173',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1219,1219,'run_m9guf1c03let8c7r',1744622375000,'log','info','e1174',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1220,1220,'run_m9guf1c03let8c7r',1744622376000,'log','info','e1175',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1221,1221,'run_m9guf1c03let8c7r',1744622377000,'log','info','e1176',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1222,1222,'run_m9guf1c03let8c7r',1744622378000,'log','info','e1177',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1223,1223,'run_m9guf1c03let8c7r',1744622379000,'log','info','e1178',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1224,1224,'run_m9guf1c03let8c7r',1744622380000,'log','info','e1179',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1225,1225,'run_m9guf1c03let8c7r',1744622381000,'log','info','e1180',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1226,1226,'run_m9guf1c03let8c7r',1744622382000,'log','info','e1181',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1227,1227,'run_m9guf1c03let8c7r',1744622383000,'log','info','e1182',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1228,1228,'run_m9guf1c03let8c7r',1744622384000,'log','info','e1183',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1229,1229,'run_m9guf1c03let8c7r',1744622385000,'log','info','e1184',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1230,1230,'run_m9guf1c03let8c7r',1744622386000,'log','info','e1185',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1231,1231,'run_m9guf1c03let8c7r',1744622387000,'log','info','e1186',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1232,1232,'run_m9guf1c03let8c7r',1744622388000,'log','info','e1187',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1233,1233,'run_m9guf1c03let8c7r',1744622389000,'log','info','e1188',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1234,1234,'run_m9guf1c03let8c7r',1744622390000,'log','info','e1189',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1235,1235,'run_m9guf1c03let8c7r',1744622391000,'log','info','e1190',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1236,1236,'run_m9guf1c03let8c7r',1744622392000,'log','info','e1191',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1237,1237,'run_m9guf1c03let8c7r',1744622393000,'log','info','e1192',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1238,1238,'run_m9guf1c03let8c7r',1744622394000,'log','info','e1193',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1239,1239,'run_m9guf1c03let8c7r',1744622395000,'log','info','e1194',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1240,1240,'run_m9guf1c03let8c7r',1744622396000,'log','info','e1195',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1241,1241,'run_m9guf1c03let8c7r',1744622397000,'log','info','e1196',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1242,1242,'run_m9guf1c03let8c7r',1744622398000,'log','info','e1197',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1243,1243,'run_m9guf1c03let8c7r',1744622399000,'log','info','e1198',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1244,1244,'run_m9guf1c03let8c7r',1744622400000,'log','info','e1199',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1245,1245,'run_m9guf1c03let8c7r',1744622401000,'log','info','e1200',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1246,1246,'run_m9guf1c03let8c7r',1744622402000,'log','info','e1201',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1247,1247,'run_m9guf1c03let8c7r',1744622403000,'log','info','e1202',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1248,1248,'run_m9guf1c03let8c7r',1744622404000,'log','info','e1203',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1249,1249,'run_m9guf1c03let8c7r',1744622405000,'log','info','e1204',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1250,1250,'run_m9guf1c03let8c7r',1744622406000,'log','info','e1205',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1251,1251,'run_m9guf1c03let8c7r',1744622407000,'log','info','e1206',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1252,1252,'run_m9guf1c03let8c7r',1744622408000,'log','info','e1207',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1253,1253,'run_m9guf1c03let8c7r',1744622409000,'log','info','e1208',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1254,1254,'run_m9guf1c03let8c7r',1744622410000,'log','info','e1209',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1255,1255,'run_m9guf1c03let8c7r',1744622411000,'log','info','e1210',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1256,1256,'run_m9guf1c03let8c7r',1744622412000,'log','info','e1211',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1257,1257,'run_m9guf1c03let8c7r',1744622413000,'log','info','e1212',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1258,1258,'run_m9guf1c03let8c7r',1744622414000,'log','info','e1213',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1259,1259,'run_m9guf1c03let8c7r',1744622415000,'log','info','e1214',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1260,1260,'run_m9guf1c03let8c7r',1744622416000,'log','info','e1215',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1261,1261,'run_m9guf1c03let8c7r',1744622417000,'log','info','e1216',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1262,1262,'run_m9guf1c03let8c7r',1744622418000,'log','info','e1217',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1263,1263,'run_m9guf1c03let8c7r',1744622419000,'log','info','e1218',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1264,1264,'run_m9guf1c03let8c7r',1744622420000,'log','info','e1219',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1265,1265,'run_m9guf1c03let8c7r',1744622421000,'log','info','e1220',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1266,1266,'run_m9guf1c03let8c7r',1744622422000,'log','info','e1221',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1267,1267,'run_m9guf1c03let8c7r',1744622423000,'log','info','e1222',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1268,1268,'run_m9guf1c03let8c7r',1744622424000,'log','info','e1223',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1269,1269,'run_m9guf1c03let8c7r',1744622425000,'log','info','e1224',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1270,1270,'run_m9guf1c03let8c7r',1744622426000,'log','info','e1225',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1271,1271,'run_m9guf1c03let8c7r',1744622427000,'log','info','e1226',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1272,1272,'run_m9guf1c03let8c7r',1744622428000,'log','info','e1227',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1273,1273,'run_m9guf1c03let8c7r',1744622429000,'log','info','e1228',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1274,1274,'run_m9guf1c03let8c7r',1744622430000,'log','info','e1229',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1275,1275,'run_m9guf1c03let8c7r',1744622431000,'log','info','e1230',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1276,1276,'run_m9guf1c03let8c7r',1744622432000,'log','info','e1231',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1277,1277,'run_m9guf1c03let8c7r',1744622433000,'log','info','e1232',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1278,1278,'run_m9guf1c03let8c7r',1744622434000,'log','info','e1233',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1279,1279,'run_m9guf1c03let8c7r',1744622435000,'log','info','e1234',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1280,1280,'run_m9guf1c03let8c7r',1744622436000,'log','info','e1235',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1281,1281,'run_m9guf1c03let8c7r',1744622437000,'log','info','e1236',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1282,1282,'run_m9guf1c03let8c7r',1744622438000,'log','info','e1237',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1283,1283,'run_m9guf1c03let8c7r',1744622439000,'log','info','e1238',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1284,1284,'run_m9guf1c03let8c7r',1744622440000,'log','info','e1239',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1285,1285,'run_m9guf1c03let8c7r',1744622441000,'log','info','e1240',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1286,1286,'run_m9guf1c03let8c7r',1744622442000,'log','info','e1241',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1287,1287,'run_m9guf1c03let8c7r',1744622443000,'log','info','e1242',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1288,1288,'run_m9guf1c03let8c7r',1744622444000,'log','info','e1243',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1289,1289,'run_m9guf1c03let8c7r',1744622445000,'log','info','e1244',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1290,1290,'run_m9guf1c03let8c7r',1744622446000,'log','info','e1245',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1291,1291,'run_m9guf1c03let8c7r',1744622447000,'log','info','e1246',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1292,1292,'run_m9guf1c03let8c7r',1744622448000,'log','info','e1247',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1293,1293,'run_m9guf1c03let8c7r',1744622449000,'log','info','e1248',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1294,1294,'run_m9guf1c03let8c7r',1744622450000,'log','info','e1249',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1295,1295,'run_m9guf1c03let8c7r',1744622451000,'log','info','e1250',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1296,1296,'run_m9guf1c03let8c7r',1744622452000,'log','info','e1251',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1297,1297,'run_m9guf1c03let8c7r',1744622453000,'log','info','e1252',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1298,1298,'run_m9guf1c03let8c7r',1744622454000,'log','info','e1253',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1299,1299,'run_m9guf1c03let8c7r',1744622455000,'log','info','e1254',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1300,1300,'run_m9guf1c03let8c7r',1744622456000,'log','info','e1255',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1301,1301,'run_m9guf1c03let8c7r',1744622457000,'log','info','e1256',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1302,1302,'run_m9guf1c03let8c7r',1744622458000,'log','info','e1257',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1303,1303,'run_m9guf1c03let8c7r',1744622459000,'log','info','e1258',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1304,1304,'run_m9guf1c03let8c7r',1744622460000,'log','info','e1259',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1305,1305,'run_m9guf1c03let8c7r',1744622461000,'log','info','e1260',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1306,1306,'run_m9guf1c03let8c7r',1744622462000,'log','info','e1261',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1307,1307,'run_m9guf1c03let8c7r',1744622463000,'log','info','e1262',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1308,1308,'run_m9guf1c03let8c7r',1744622464000,'log','info','e1263',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1309,1309,'run_m9guf1c03let8c7r',1744622465000,'log','info','e1264',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1310,1310,'run_m9guf1c03let8c7r',1744622466000,'log','info','e1265',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1311,1311,'run_m9guf1c03let8c7r',1744622467000,'log','info','e1266',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1312,1312,'run_m9guf1c03let8c7r',1744622468000,'log','info','e1267',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1313,1313,'run_m9guf1c03let8c7r',1744622469000,'log','info','e1268',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1314,1314,'run_m9guf1c03let8c7r',1744622470000,'log','info','e1269',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1315,1315,'run_m9guf1c03let8c7r',1744622471000,'log','info','e1270',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1316,1316,'run_m9guf1c03let8c7r',1744622472000,'log','info','e1271',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1317,1317,'run_m9guf1c03let8c7r',1744622473000,'log','info','e1272',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1318,1318,'run_m9guf1c03let8c7r',1744622474000,'log','info','e1273',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1319,1319,'run_m9guf1c03let8c7r',1744622475000,'log','info','e1274',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1320,1320,'run_m9guf1c03let8c7r',1744622476000,'log','info','e1275',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1321,1321,'run_m9guf1c03let8c7r',1744622477000,'log','info','e1276',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1322,1322,'run_m9guf1c03let8c7r',1744622478000,'log','info','e1277',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1323,1323,'run_m9guf1c03let8c7r',1744622479000,'log','info','e1278',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1324,1324,'run_m9guf1c03let8c7r',1744622480000,'log','info','e1279',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1325,1325,'run_m9guf1c03let8c7r',1744622481000,'log','info','e1280',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1326,1326,'run_m9guf1c03let8c7r',1744622482000,'log','info','e1281',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1327,1327,'run_m9guf1c03let8c7r',1744622483000,'log','info','e1282',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1328,1328,'run_m9guf1c03let8c7r',1744622484000,'log','info','e1283',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1329,1329,'run_m9guf1c03let8c7r',1744622485000,'log','info','e1284',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1330,1330,'run_m9guf1c03let8c7r',1744622486000,'log','info','e1285',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1331,1331,'run_m9guf1c03let8c7r',1744622487000,'log','info','e1286',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1332,1332,'run_m9guf1c03let8c7r',1744622488000,'log','info','e1287',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1333,1333,'run_m9guf1c03let8c7r',1744622489000,'log','info','e1288',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1334,1334,'run_m9guf1c03let8c7r',1744622490000,'log','info','e1289',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1335,1335,'run_m9guf1c03let8c7r',1744622491000,'log','info','e1290',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1336,1336,'run_m9guf1c03let8c7r',1744622492000,'log','info','e1291',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1337,1337,'run_m9guf1c03let8c7r',1744622493000,'log','info','e1292',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1338,1338,'run_m9guf1c03let8c7r',1744622494000,'log','info','e1293',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1339,1339,'run_m9guf1c03let8c7r',1744622495000,'log','info','e1294',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1340,1340,'run_m9guf1c03let8c7r',1744622496000,'log','info','e1295',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1341,1341,'run_m9guf1c03let8c7r',1744622497000,'log','info','e1296',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1342,1342,'run_m9guf1c03let8c7r',1744622498000,'log','info','e1297',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1343,1343,'run_m9guf1c03let8c7r',1744622499000,'log','info','e1298',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1344,1344,'run_m9guf1c03let8c7r',1744622500000,'log','info','e1299',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1345,1345,'run_m9guf1c03let8c7r',1744622501000,'log','info','e1300',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1346,1346,'run_m9guf1c03let8c7r',1744622502000,'log','info','e1301',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1347,1347,'run_m9guf1c03let8c7r',1744622503000,'log','info','e1302',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1348,1348,'run_m9guf1c03let8c7r',1744622504000,'log','info','e1303',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1349,1349,'run_m9guf1c03let8c7r',1744622505000,'log','info','e1304',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1350,1350,'run_m9guf1c03let8c7r',1744622506000,'log','info','e1305',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1351,1351,'run_m9guf1c03let8c7r',1744622507000,'log','info','e1306',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1352,1352,'run_m9guf1c03let8c7r',1744622508000,'log','info','e1307',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1353,1353,'run_m9guf1c03let8c7r',1744622509000,'log','info','e1308',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1354,1354,'run_m9guf1c03let8c7r',1744622510000,'log','info','e1309',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1355,1355,'run_m9guf1c03let8c7r',1744622511000,'log','info','e1310',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1356,1356,'run_m9guf1c03let8c7r',1744622512000,'log','info','e1311',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1357,1357,'run_m9guf1c03let8c7r',1744622513000,'log','info','e1312',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1358,1358,'run_m9guf1c03let8c7r',1744622514000,'log','info','e1313',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1359,1359,'run_m9guf1c03let8c7r',1744622515000,'log','info','e1314',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1360,1360,'run_m9guf1c03let8c7r',1744622516000,'log','info','e1315',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1361,1361,'run_m9guf1c03let8c7r',1744622517000,'log','info','e1316',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1362,1362,'run_m9guf1c03let8c7r',1744622518000,'log','info','e1317',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1363,1363,'run_m9guf1c03let8c7r',1744622519000,'log','info','e1318',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1364,1364,'run_m9guf1c03let8c7r',1744622520000,'log','info','e1319',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1365,1365,'run_m9guf1c03let8c7r',1744622521000,'log','info','e1320',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1366,1366,'run_m9guf1c03let8c7r',1744622522000,'log','info','e1321',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1367,1367,'run_m9guf1c03let8c7r',1744622523000,'log','info','e1322',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1368,1368,'run_m9guf1c03let8c7r',1744622524000,'log','info','e1323',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1369,1369,'run_m9guf1c03let8c7r',1744622525000,'log','info','e1324',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1370,1370,'run_m9guf1c03let8c7r',1744622526000,'log','info','e1325',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1371,1371,'run_m9guf1c03let8c7r',1744622527000,'log','info','e1326',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1372,1372,'run_m9guf1c03let8c7r',1744622528000,'log','info','e1327',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1373,1373,'run_m9guf1c03let8c7r',1744622529000,'log','info','e1328',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1374,1374,'run_m9guf1c03let8c7r',1744622530000,'log','info','e1329',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1375,1375,'run_m9guf1c03let8c7r',1744622531000,'log','info','e1330',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1376,1376,'run_m9guf1c03let8c7r',1744622532000,'log','info','e1331',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1377,1377,'run_m9guf1c03let8c7r',1744622533000,'log','info','e1332',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1378,1378,'run_m9guf1c03let8c7r',1744622534000,'log','info','e1333',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1379,1379,'run_m9guf1c03let8c7r',1744622535000,'log','info','e1334',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1380,1380,'run_m9guf1c03let8c7r',1744622536000,'log','info','e1335',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1381,1381,'run_m9guf1c03let8c7r',1744622537000,'log','info','e1336',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1382,1382,'run_m9guf1c03let8c7r',1744622538000,'log','info','e1337',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1383,1383,'run_m9guf1c03let8c7r',1744622539000,'log','info','e1338',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1384,1384,'run_m9guf1c03let8c7r',1744622540000,'log','info','e1339',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1385,1385,'run_m9guf1c03let8c7r',1744622541000,'log','info','e1340',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1386,1386,'run_m9guf1c03let8c7r',1744622542000,'log','info','e1341',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1387,1387,'run_m9guf1c03let8c7r',1744622543000,'log','info','e1342',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1388,1388,'run_m9guf1c03let8c7r',1744622544000,'log','info','e1343',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1389,1389,'run_m9guf1c03let8c7r',1744622545000,'log','info','e1344',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1390,1390,'run_m9guf1c03let8c7r',1744622546000,'log','info','e1345',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1391,1391,'run_m9guf1c03let8c7r',1744622547000,'log','info','e1346',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1392,1392,'run_m9guf1c03let8c7r',1744622548000,'log','info','e1347',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1393,1393,'run_m9guf1c03let8c7r',1744622549000,'log','info','e1348',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1394,1394,'run_m9guf1c03let8c7r',1744622550000,'log','info','e1349',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1395,1395,'run_m9guf1c03let8c7r',1744622551000,'log','info','e1350',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1396,1396,'run_m9guf1c03let8c7r',1744622552000,'log','info','e1351',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1397,1397,'run_m9guf1c03let8c7r',1744622553000,'log','info','e1352',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1398,1398,'run_m9guf1c03let8c7r',1744622554000,'log','info','e1353',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1399,1399,'run_m9guf1c03let8c7r',1744622555000,'log','info','e1354',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1400,1400,'run_m9guf1c03let8c7r',1744622556000,'log','info','e1355',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1401,1401,'run_m9guf1c03let8c7r',1744622557000,'log','info','e1356',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1402,1402,'run_m9guf1c03let8c7r',1744622558000,'log','info','e1357',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1403,1403,'run_m9guf1c03let8c7r',1744622559000,'log','info','e1358',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1404,1404,'run_m9guf1c03let8c7r',1744622560000,'log','info','e1359',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1405,1405,'run_m9guf1c03let8c7r',1744622561000,'log','info','e1360',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1406,1406,'run_m9guf1c03let8c7r',1744622562000,'log','info','e1361',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1407,1407,'run_m9guf1c03let8c7r',1744622563000,'log','info','e1362',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1408,1408,'run_m9guf1c03let8c7r',1744622564000,'log','info','e1363',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1409,1409,'run_m9guf1c03let8c7r',1744622565000,'log','info','e1364',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1410,1410,'run_m9guf1c03let8c7r',1744622566000,'log','info','e1365',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1411,1411,'run_m9guf1c03let8c7r',1744622567000,'log','info','e1366',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1412,1412,'run_m9guf1c03let8c7r',1744622568000,'log','info','e1367',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1413,1413,'run_m9guf1c03let8c7r',1744622569000,'log','info','e1368',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1414,1414,'run_m9guf1c03let8c7r',1744622570000,'log','info','e1369',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1415,1415,'run_m9guf1c03let8c7r',1744622571000,'log','info','e1370',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1416,1416,'run_m9guf1c03let8c7r',1744622572000,'log','info','e1371',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1417,1417,'run_m9guf1c03let8c7r',1744622573000,'log','info','e1372',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1418,1418,'run_m9guf1c03let8c7r',1744622574000,'log','info','e1373',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1419,1419,'run_m9guf1c03let8c7r',1744622575000,'log','info','e1374',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1420,1420,'run_m9guf1c03let8c7r',1744622576000,'log','info','e1375',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1421,1421,'run_m9guf1c03let8c7r',1744622577000,'log','info','e1376',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1422,1422,'run_m9guf1c03let8c7r',1744622578000,'log','info','e1377',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1423,1423,'run_m9guf1c03let8c7r',1744622579000,'log','info','e1378',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1424,1424,'run_m9guf1c03let8c7r',1744622580000,'log','info','e1379',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1425,1425,'run_m9guf1c03let8c7r',1744622581000,'log','info','e1380',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1426,1426,'run_m9guf1c03let8c7r',1744622582000,'log','info','e1381',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1427,1427,'run_m9guf1c03let8c7r',1744622583000,'log','info','e1382',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1428,1428,'run_m9guf1c03let8c7r',1744622584000,'log','info','e1383',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1429,1429,'run_m9guf1c03let8c7r',1744622585000,'log','info','e1384',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1430,1430,'run_m9guf1c03let8c7r',1744622586000,'log','info','e1385',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1431,1431,'run_m9guf1c03let8c7r',1744622587000,'log','info','e1386',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1432,1432,'run_m9guf1c03let8c7r',1744622588000,'log','info','e1387',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1433,1433,'run_m9guf1c03let8c7r',1744622589000,'log','info','e1388',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1434,1434,'run_m9guf1c03let8c7r',1744622590000,'log','info','e1389',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1435,1435,'run_m9guf1c03let8c7r',1744622591000,'log','info','e1390',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1436,1436,'run_m9guf1c03let8c7r',1744622592000,'log','info','e1391',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1437,1437,'run_m9guf1c03let8c7r',1744622593000,'log','info','e1392',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1438,1438,'run_m9guf1c03let8c7r',1744622594000,'log','info','e1393',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1439,1439,'run_m9guf1c03let8c7r',1744622595000,'log','info','e1394',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1440,1440,'run_m9guf1c03let8c7r',1744622596000,'log','info','e1395',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1441,1441,'run_m9guf1c03let8c7r',1744622597000,'log','info','e1396',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1442,1442,'run_m9guf1c03let8c7r',1744622598000,'log','info','e1397',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1443,1443,'run_m9guf1c03let8c7r',1744622599000,'log','info','e1398',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1444,1444,'run_m9guf1c03let8c7r',1744622600000,'log','info','e1399',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1445,1445,'run_m9guf1c03let8c7r',1744622601000,'log','info','e1400',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1446,1446,'run_m9guf1c03let8c7r',1744622602000,'log','info','e1401',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1447,1447,'run_m9guf1c03let8c7r',1744622603000,'log','info','e1402',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1448,1448,'run_m9guf1c03let8c7r',1744622604000,'log','info','e1403',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1449,1449,'run_m9guf1c03let8c7r',1744622605000,'log','info','e1404',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1450,1450,'run_m9guf1c03let8c7r',1744622606000,'log','info','e1405',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1451,1451,'run_m9guf1c03let8c7r',1744622607000,'log','info','e1406',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1452,1452,'run_m9guf1c03let8c7r',1744622608000,'log','info','e1407',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1453,1453,'run_m9guf1c03let8c7r',1744622609000,'log','info','e1408',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1454,1454,'run_m9guf1c03let8c7r',1744622610000,'log','info','e1409',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1455,1455,'run_m9guf1c03let8c7r',1744622611000,'log','info','e1410',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1456,1456,'run_m9guf1c03let8c7r',1744622612000,'log','info','e1411',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1457,1457,'run_m9guf1c03let8c7r',1744622613000,'log','info','e1412',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1458,1458,'run_m9guf1c03let8c7r',1744622614000,'log','info','e1413',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1459,1459,'run_m9guf1c03let8c7r',1744622615000,'log','info','e1414',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1460,1460,'run_m9guf1c03let8c7r',1744622616000,'log','info','e1415',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1461,1461,'run_m9guf1c03let8c7r',1744622617000,'log','info','e1416',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1462,1462,'run_m9guf1c03let8c7r',1744622618000,'log','info','e1417',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1463,1463,'run_m9guf1c03let8c7r',1744622619000,'log','info','e1418',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1464,1464,'run_m9guf1c03let8c7r',1744622620000,'log','info','e1419',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1465,1465,'run_m9guf1c03let8c7r',1744622621000,'log','info','e1420',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1466,1466,'run_m9guf1c03let8c7r',1744622622000,'log','info','e1421',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1467,1467,'run_m9guf1c03let8c7r',1744622623000,'log','info','e1422',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1468,1468,'run_m9guf1c03let8c7r',1744622624000,'log','info','e1423',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1469,1469,'run_m9guf1c03let8c7r',1744622625000,'log','info','e1424',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1470,1470,'run_m9guf1c03let8c7r',1744622626000,'log','info','e1425',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1471,1471,'run_m9guf1c03let8c7r',1744622627000,'log','info','e1426',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1472,1472,'run_m9guf1c03let8c7r',1744622628000,'log','info','e1427',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1473,1473,'run_m9guf1c03let8c7r',1744622629000,'log','info','e1428',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1474,1474,'run_m9guf1c03let8c7r',1744622630000,'log','info','e1429',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1475,1475,'run_m9guf1c03let8c7r',1744622631000,'log','info','e1430',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1476,1476,'run_m9guf1c03let8c7r',1744622632000,'log','info','e1431',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1477,1477,'run_m9guf1c03let8c7r',1744622633000,'log','info','e1432',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1478,1478,'run_m9guf1c03let8c7r',1744622634000,'log','info','e1433',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1479,1479,'run_m9guf1c03let8c7r',1744622635000,'log','info','e1434',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1480,1480,'run_m9guf1c03let8c7r',1744622636000,'log','info','e1435',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1481,1481,'run_m9guf1c03let8c7r',1744622637000,'log','info','e1436',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1482,1482,'run_m9guf1c03let8c7r',1744622638000,'log','info','e1437',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1483,1483,'run_m9guf1c03let8c7r',1744622639000,'log','info','e1438',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1484,1484,'run_m9guf1c03let8c7r',1744622640000,'log','info','e1439',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1485,1485,'run_m9guf1c03let8c7r',1744622641000,'log','info','e1440',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1486,1486,'run_m9guf1c03let8c7r',1744622642000,'log','info','e1441',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1487,1487,'run_m9guf1c03let8c7r',1744622643000,'log','info','e1442',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1488,1488,'run_m9guf1c03let8c7r',1744622644000,'log','info','e1443',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1489,1489,'run_m9guf1c03let8c7r',1744622645000,'log','info','e1444',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1490,1490,'run_m9guf1c03let8c7r',1744622646000,'log','info','e1445',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1491,1491,'run_m9guf1c03let8c7r',1744622647000,'log','info','e1446',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1492,1492,'run_m9guf1c03let8c7r',1744622648000,'log','info','e1447',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1493,1493,'run_m9guf1c03let8c7r',1744622649000,'log','info','e1448',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1494,1494,'run_m9guf1c03let8c7r',1744622650000,'log','info','e1449',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1495,1495,'run_m9guf1c03let8c7r',1744622651000,'log','info','e1450',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1496,1496,'run_m9guf1c03let8c7r',1744622652000,'log','info','e1451',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1497,1497,'run_m9guf1c03let8c7r',1744622653000,'log','info','e1452',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1498,1498,'run_m9guf1c03let8c7r',1744622654000,'log','info','e1453',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1499,1499,'run_m9guf1c03let8c7r',1744622655000,'log','info','e1454',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1500,1500,'run_m9guf1c03let8c7r',1744622656000,'log','info','e1455',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1501,1501,'run_m9guf1c03let8c7r',1744622657000,'log','info','e1456',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1502,1502,'run_m9guf1c03let8c7r',1744622658000,'log','info','e1457',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1503,1503,'run_m9guf1c03let8c7r',1744622659000,'log','info','e1458',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1504,1504,'run_m9guf1c03let8c7r',1744622660000,'log','info','e1459',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1505,1505,'run_m9guf1c03let8c7r',1744622661000,'log','info','e1460',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1506,1506,'run_m9guf1c03let8c7r',1744622662000,'log','info','e1461',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1507,1507,'run_m9guf1c03let8c7r',1744622663000,'log','info','e1462',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1508,1508,'run_m9guf1c03let8c7r',1744622664000,'log','info','e1463',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1509,1509,'run_m9guf1c03let8c7r',1744622665000,'log','info','e1464',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1510,1510,'run_m9guf1c03let8c7r',1744622666000,'log','info','e1465',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1511,1511,'run_m9guf1c03let8c7r',1744622667000,'log','info','e1466',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1512,1512,'run_m9guf1c03let8c7r',1744622668000,'log','info','e1467',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1513,1513,'run_m9guf1c03let8c7r',1744622669000,'log','info','e1468',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1514,1514,'run_m9guf1c03let8c7r',1744622670000,'log','info','e1469',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1515,1515,'run_m9guf1c03let8c7r',1744622671000,'log','info','e1470',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1516,1516,'run_m9guf1c03let8c7r',1744622672000,'log','info','e1471',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1517,1517,'run_m9guf1c03let8c7r',1744622673000,'log','info','e1472',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1518,1518,'run_m9guf1c03let8c7r',1744622674000,'log','info','e1473',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1519,1519,'run_m9guf1c03let8c7r',1744622675000,'log','info','e1474',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1520,1520,'run_m9guf1c03let8c7r',1744622676000,'log','info','e1475',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1521,1521,'run_m9guf1c03let8c7r',1744622677000,'log','info','e1476',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1522,1522,'run_m9guf1c03let8c7r',1744622678000,'log','info','e1477',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1523,1523,'run_m9guf1c03let8c7r',1744622679000,'log','info','e1478',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1524,1524,'run_m9guf1c03let8c7r',1744622680000,'log','info','e1479',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1525,1525,'run_m9guf1c03let8c7r',1744622681000,'log','info','e1480',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1526,1526,'run_m9guf1c03let8c7r',1744622682000,'log','info','e1481',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1527,1527,'run_m9guf1c03let8c7r',1744622683000,'log','info','e1482',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1528,1528,'run_m9guf1c03let8c7r',1744622684000,'log','info','e1483',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1529,1529,'run_m9guf1c03let8c7r',1744622685000,'log','info','e1484',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1530,1530,'run_m9guf1c03let8c7r',1744622686000,'log','info','e1485',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1531,1531,'run_m9guf1c03let8c7r',1744622687000,'log','info','e1486',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1532,1532,'run_m9guf1c03let8c7r',1744622688000,'log','info','e1487',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1533,1533,'run_m9guf1c03let8c7r',1744622689000,'log','info','e1488',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1534,1534,'run_m9guf1c03let8c7r',1744622690000,'log','info','e1489',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1535,1535,'run_m9guf1c03let8c7r',1744622691000,'log','info','e1490',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1536,1536,'run_m9guf1c03let8c7r',1744622692000,'log','info','e1491',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1537,1537,'run_m9guf1c03let8c7r',1744622693000,'log','info','e1492',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1538,1538,'run_m9guf1c03let8c7r',1744622694000,'log','info','e1493',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1539,1539,'run_m9guf1c03let8c7r',1744622695000,'log','info','e1494',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1540,1540,'run_m9guf1c03let8c7r',1744622696000,'log','info','e1495',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1541,1541,'run_m9guf1c03let8c7r',1744622697000,'log','info','e1496',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1542,1542,'run_m9guf1c03let8c7r',1744622698000,'log','info','e1497',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1543,1543,'run_m9guf1c03let8c7r',1744622699000,'log','info','e1498',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1544,1544,'run_m9guf1c03let8c7r',1744622700000,'log','info','e1499',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1545,1545,'run_m9guf1c03let8c7r',1744622701000,'log','info','e1500',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1546,1546,'run_m9guf1c03let8c7r',1744622702000,'log','info','e1501',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1547,1547,'run_m9guf1c03let8c7r',1744622703000,'log','info','e1502',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1548,1548,'run_m9guf1c03let8c7r',1744622704000,'log','info','e1503',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1549,1549,'run_m9guf1c03let8c7r',1744622705000,'log','info','e1504',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1550,1550,'run_m9guf1c03let8c7r',1744622706000,'log','info','e1505',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1551,1551,'run_m9guf1c03let8c7r',1744622707000,'log','info','e1506',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1552,1552,'run_m9guf1c03let8c7r',1744622708000,'log','info','e1507',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1553,1553,'run_m9guf1c03let8c7r',1744622709000,'log','info','e1508',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1554,1554,'run_m9guf1c03let8c7r',1744622710000,'log','info','e1509',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1555,1555,'run_m9guf1c03let8c7r',1744622711000,'log','info','e1510',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1556,1556,'run_m9guf1c03let8c7r',1744622712000,'log','info','e1511',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1557,1557,'run_m9guf1c03let8c7r',1744622713000,'log','info','e1512',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1558,1558,'run_m9guf1c03let8c7r',1744622714000,'log','info','e1513',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1559,1559,'run_m9guf1c03let8c7r',1744622715000,'log','info','e1514',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1560,1560,'run_m9guf1c03let8c7r',1744622716000,'log','info','e1515',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1561,1561,'run_m9guf1c03let8c7r',1744622717000,'log','info','e1516',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1562,1562,'run_m9guf1c03let8c7r',1744622718000,'log','info','e1517',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1563,1563,'run_m9guf1c03let8c7r',1744622719000,'log','info','e1518',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1564,1564,'run_m9guf1c03let8c7r',1744622720000,'log','info','e1519',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1565,1565,'run_m9guf1c03let8c7r',1744622721000,'log','info','e1520',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1566,1566,'run_m9guf1c03let8c7r',1744622722000,'log','info','e1521',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1567,1567,'run_m9guf1c03let8c7r',1744622723000,'log','info','e1522',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1568,1568,'run_m9guf1c03let8c7r',1744622724000,'log','info','e1523',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1569,1569,'run_m9guf1c03let8c7r',1744622725000,'log','info','e1524',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1570,1570,'run_m9guf1c03let8c7r',1744622726000,'log','info','e1525',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1571,1571,'run_m9guf1c03let8c7r',1744622727000,'log','info','e1526',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1572,1572,'run_m9guf1c03let8c7r',1744622728000,'log','info','e1527',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1573,1573,'run_m9guf1c03let8c7r',1744622729000,'log','info','e1528',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1574,1574,'run_m9guf1c03let8c7r',1744622730000,'log','info','e1529',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1575,1575,'run_m9guf1c03let8c7r',1744622731000,'log','info','e1530',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1576,1576,'run_m9guf1c03let8c7r',1744622732000,'log','info','e1531',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1577,1577,'run_m9guf1c03let8c7r',1744622733000,'log','info','e1532',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1578,1578,'run_m9guf1c03let8c7r',1744622734000,'log','info','e1533',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1579,1579,'run_m9guf1c03let8c7r',1744622735000,'log','info','e1534',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1580,1580,'run_m9guf1c03let8c7r',1744622736000,'log','info','e1535',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1581,1581,'run_m9guf1c03let8c7r',1744622737000,'log','info','e1536',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1582,1582,'run_m9guf1c03let8c7r',1744622738000,'log','info','e1537',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1583,1583,'run_m9guf1c03let8c7r',1744622739000,'log','info','e1538',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1584,1584,'run_m9guf1c03let8c7r',1744622740000,'log','info','e1539',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1585,1585,'run_m9guf1c03let8c7r',1744622741000,'log','info','e1540',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1586,1586,'run_m9guf1c03let8c7r',1744622742000,'log','info','e1541',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1587,1587,'run_m9guf1c03let8c7r',1744622743000,'log','info','e1542',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1588,1588,'run_m9guf1c03let8c7r',1744622744000,'log','info','e1543',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1589,1589,'run_m9guf1c03let8c7r',1744622745000,'log','info','e1544',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1590,1590,'run_m9guf1c03let8c7r',1744622746000,'log','info','e1545',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1591,1591,'run_m9guf1c03let8c7r',1744622747000,'log','info','e1546',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1592,1592,'run_m9guf1c03let8c7r',1744622748000,'log','info','e1547',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1593,1593,'run_m9guf1c03let8c7r',1744622749000,'log','info','e1548',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1594,1594,'run_m9guf1c03let8c7r',1744622750000,'log','info','e1549',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1595,1595,'run_m9guf1c03let8c7r',1744622751000,'log','info','e1550',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1596,1596,'run_m9guf1c03let8c7r',1744622752000,'log','info','e1551',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1597,1597,'run_m9guf1c03let8c7r',1744622753000,'log','info','e1552',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1598,1598,'run_m9guf1c03let8c7r',1744622754000,'log','info','e1553',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1599,1599,'run_m9guf1c03let8c7r',1744622755000,'log','info','e1554',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1600,1600,'run_m9guf1c03let8c7r',1744622756000,'log','info','e1555',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1601,1601,'run_m9guf1c03let8c7r',1744622757000,'log','info','e1556',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1602,1602,'run_m9guf1c03let8c7r',1744622758000,'log','info','e1557',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1603,1603,'run_m9guf1c03let8c7r',1744622759000,'log','info','e1558',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1604,1604,'run_m9guf1c03let8c7r',1744622760000,'log','info','e1559',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1605,1605,'run_m9guf1c03let8c7r',1744622761000,'log','info','e1560',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1606,1606,'run_m9guf1c03let8c7r',1744622762000,'log','info','e1561',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1607,1607,'run_m9guf1c03let8c7r',1744622763000,'log','info','e1562',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1608,1608,'run_m9guf1c03let8c7r',1744622764000,'log','info','e1563',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1609,1609,'run_m9guf1c03let8c7r',1744622765000,'log','info','e1564',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1610,1610,'run_m9guf1c03let8c7r',1744622766000,'log','info','e1565',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1611,1611,'run_m9guf1c03let8c7r',1744622767000,'log','info','e1566',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1612,1612,'run_m9guf1c03let8c7r',1744622768000,'log','info','e1567',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1613,1613,'run_m9guf1c03let8c7r',1744622769000,'log','info','e1568',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1614,1614,'run_m9guf1c03let8c7r',1744622770000,'log','info','e1569',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1615,1615,'run_m9guf1c03let8c7r',1744622771000,'log','info','e1570',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1616,1616,'run_m9guf1c03let8c7r',1744622772000,'log','info','e1571',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1617,1617,'run_m9guf1c03let8c7r',1744622773000,'log','info','e1572',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1618,1618,'run_m9guf1c03let8c7r',1744622774000,'log','info','e1573',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1619,1619,'run_m9guf1c03let8c7r',1744622775000,'log','info','e1574',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1620,1620,'run_m9guf1c03let8c7r',1744622776000,'log','info','e1575',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1621,1621,'run_m9guf1c03let8c7r',1744622777000,'log','info','e1576',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1622,1622,'run_m9guf1c03let8c7r',1744622778000,'log','info','e1577',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1623,1623,'run_m9guf1c03let8c7r',1744622779000,'log','info','e1578',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1624,1624,'run_m9guf1c03let8c7r',1744622780000,'log','info','e1579',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1625,1625,'run_m9guf1c03let8c7r',1744622781000,'log','info','e1580',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1626,1626,'run_m9guf1c03let8c7r',1744622782000,'log','info','e1581',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1627,1627,'run_m9guf1c03let8c7r',1744622783000,'log','info','e1582',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1628,1628,'run_m9guf1c03let8c7r',1744622784000,'log','info','e1583',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1629,1629,'run_m9guf1c03let8c7r',1744622785000,'log','info','e1584',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1630,1630,'run_m9guf1c03let8c7r',1744622786000,'log','info','e1585',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1631,1631,'run_m9guf1c03let8c7r',1744622787000,'log','info','e1586',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1632,1632,'run_m9guf1c03let8c7r',1744622788000,'log','info','e1587',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1633,1633,'run_m9guf1c03let8c7r',1744622789000,'log','info','e1588',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1634,1634,'run_m9guf1c03let8c7r',1744622790000,'log','info','e1589',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1635,1635,'run_m9guf1c03let8c7r',1744622791000,'log','info','e1590',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1636,1636,'run_m9guf1c03let8c7r',1744622792000,'log','info','e1591',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1637,1637,'run_m9guf1c03let8c7r',1744622793000,'log','info','e1592',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1638,1638,'run_m9guf1c03let8c7r',1744622794000,'log','info','e1593',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1639,1639,'run_m9guf1c03let8c7r',1744622795000,'log','info','e1594',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1640,1640,'run_m9guf1c03let8c7r',1744622796000,'log','info','e1595',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1641,1641,'run_m9guf1c03let8c7r',1744622797000,'log','info','e1596',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1642,1642,'run_m9guf1c03let8c7r',1744622798000,'log','info','e1597',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1643,1643,'run_m9guf1c03let8c7r',1744622799000,'log','info','e1598',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1644,1644,'run_m9guf1c03let8c7r',1744622800000,'log','info','e1599',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1645,1645,'run_m9guf1c03let8c7r',1744622801000,'log','info','e1600',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1646,1646,'run_m9guf1c03let8c7r',1744622802000,'log','info','e1601',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1647,1647,'run_m9guf1c03let8c7r',1744622803000,'log','info','e1602',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1648,1648,'run_m9guf1c03let8c7r',1744622804000,'log','info','e1603',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1649,1649,'run_m9guf1c03let8c7r',1744622805000,'log','info','e1604',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1650,1650,'run_m9guf1c03let8c7r',1744622806000,'log','info','e1605',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1651,1651,'run_m9guf1c03let8c7r',1744622807000,'log','info','e1606',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1652,1652,'run_m9guf1c03let8c7r',1744622808000,'log','info','e1607',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1653,1653,'run_m9guf1c03let8c7r',1744622809000,'log','info','e1608',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1654,1654,'run_m9guf1c03let8c7r',1744622810000,'log','info','e1609',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1655,1655,'run_m9guf1c03let8c7r',1744622811000,'log','info','e1610',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1656,1656,'run_m9guf1c03let8c7r',1744622812000,'log','info','e1611',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1657,1657,'run_m9guf1c03let8c7r',1744622813000,'log','info','e1612',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1658,1658,'run_m9guf1c03let8c7r',1744622814000,'log','info','e1613',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1659,1659,'run_m9guf1c03let8c7r',1744622815000,'log','info','e1614',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1660,1660,'run_m9guf1c03let8c7r',1744622816000,'log','info','e1615',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1661,1661,'run_m9guf1c03let8c7r',1744622817000,'log','info','e1616',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1662,1662,'run_m9guf1c03let8c7r',1744622818000,'log','info','e1617',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1663,1663,'run_m9guf1c03let8c7r',1744622819000,'log','info','e1618',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1664,1664,'run_m9guf1c03let8c7r',1744622820000,'log','info','e1619',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1665,1665,'run_m9guf1c03let8c7r',1744622821000,'log','info','e1620',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1666,1666,'run_m9guf1c03let8c7r',1744622822000,'log','info','e1621',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1667,1667,'run_m9guf1c03let8c7r',1744622823000,'log','info','e1622',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1668,1668,'run_m9guf1c03let8c7r',1744622824000,'log','info','e1623',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1669,1669,'run_m9guf1c03let8c7r',1744622825000,'log','info','e1624',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1670,1670,'run_m9guf1c03let8c7r',1744622826000,'log','info','e1625',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1671,1671,'run_m9guf1c03let8c7r',1744622827000,'log','info','e1626',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1672,1672,'run_m9guf1c03let8c7r',1744622828000,'log','info','e1627',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1673,1673,'run_m9guf1c03let8c7r',1744622829000,'log','info','e1628',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1674,1674,'run_m9guf1c03let8c7r',1744622830000,'log','info','e1629',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1675,1675,'run_m9guf1c03let8c7r',1744622831000,'log','info','e1630',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1676,1676,'run_m9guf1c03let8c7r',1744622832000,'log','info','e1631',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1677,1677,'run_m9guf1c03let8c7r',1744622833000,'log','info','e1632',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1678,1678,'run_m9guf1c03let8c7r',1744622834000,'log','info','e1633',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1679,1679,'run_m9guf1c03let8c7r',1744622835000,'log','info','e1634',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1680,1680,'run_m9guf1c03let8c7r',1744622836000,'log','info','e1635',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1681,1681,'run_m9guf1c03let8c7r',1744622837000,'log','info','e1636',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1682,1682,'run_m9guf1c03let8c7r',1744622838000,'log','info','e1637',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1683,1683,'run_m9guf1c03let8c7r',1744622839000,'log','info','e1638',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1684,1684,'run_m9guf1c03let8c7r',1744622840000,'log','info','e1639',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1685,1685,'run_m9guf1c03let8c7r',1744622841000,'log','info','e1640',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1686,1686,'run_m9guf1c03let8c7r',1744622842000,'log','info','e1641',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1687,1687,'run_m9guf1c03let8c7r',1744622843000,'log','info','e1642',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1688,1688,'run_m9guf1c03let8c7r',1744622844000,'log','info','e1643',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1689,1689,'run_m9guf1c03let8c7r',1744622845000,'log','info','e1644',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1690,1690,'run_m9guf1c03let8c7r',1744622846000,'log','info','e1645',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1691,1691,'run_m9guf1c03let8c7r',1744622847000,'log','info','e1646',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1692,1692,'run_m9guf1c03let8c7r',1744622848000,'log','info','e1647',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1693,1693,'run_m9guf1c03let8c7r',1744622849000,'log','info','e1648',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1694,1694,'run_m9guf1c03let8c7r',1744622850000,'log','info','e1649',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1695,1695,'run_m9guf1c03let8c7r',1744622851000,'log','info','e1650',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1696,1696,'run_m9guf1c03let8c7r',1744622852000,'log','info','e1651',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1697,1697,'run_m9guf1c03let8c7r',1744622853000,'log','info','e1652',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1698,1698,'run_m9guf1c03let8c7r',1744622854000,'log','info','e1653',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1699,1699,'run_m9guf1c03let8c7r',1744622855000,'log','info','e1654',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1700,1700,'run_m9guf1c03let8c7r',1744622856000,'log','info','e1655',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1701,1701,'run_m9guf1c03let8c7r',1744622857000,'log','info','e1656',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1702,1702,'run_m9guf1c03let8c7r',1744622858000,'log','info','e1657',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1703,1703,'run_m9guf1c03let8c7r',1744622859000,'log','info','e1658',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1704,1704,'run_m9guf1c03let8c7r',1744622860000,'log','info','e1659',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1705,1705,'run_m9guf1c03let8c7r',1744622861000,'log','info','e1660',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1706,1706,'run_m9guf1c03let8c7r',1744622862000,'log','info','e1661',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1707,1707,'run_m9guf1c03let8c7r',1744622863000,'log','info','e1662',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1708,1708,'run_m9guf1c03let8c7r',1744622864000,'log','info','e1663',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1709,1709,'run_m9guf1c03let8c7r',1744622865000,'log','info','e1664',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1710,1710,'run_m9guf1c03let8c7r',1744622866000,'log','info','e1665',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1711,1711,'run_m9guf1c03let8c7r',1744622867000,'log','info','e1666',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1712,1712,'run_m9guf1c03let8c7r',1744622868000,'log','info','e1667',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1713,1713,'run_m9guf1c03let8c7r',1744622869000,'log','info','e1668',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1714,1714,'run_m9guf1c03let8c7r',1744622870000,'log','info','e1669',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1715,1715,'run_m9guf1c03let8c7r',1744622871000,'log','info','e1670',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1716,1716,'run_m9guf1c03let8c7r',1744622872000,'log','info','e1671',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1717,1717,'run_m9guf1c03let8c7r',1744622873000,'log','info','e1672',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1718,1718,'run_m9guf1c03let8c7r',1744622874000,'log','info','e1673',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1719,1719,'run_m9guf1c03let8c7r',1744622875000,'log','info','e1674',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1720,1720,'run_m9guf1c03let8c7r',1744622876000,'log','info','e1675',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1721,1721,'run_m9guf1c03let8c7r',1744622877000,'log','info','e1676',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1722,1722,'run_m9guf1c03let8c7r',1744622878000,'log','info','e1677',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1723,1723,'run_m9guf1c03let8c7r',1744622879000,'log','info','e1678',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1724,1724,'run_m9guf1c03let8c7r',1744622880000,'log','info','e1679',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1725,1725,'run_m9guf1c03let8c7r',1744622881000,'log','info','e1680',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1726,1726,'run_m9guf1c03let8c7r',1744622882000,'log','info','e1681',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1727,1727,'run_m9guf1c03let8c7r',1744622883000,'log','info','e1682',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1728,1728,'run_m9guf1c03let8c7r',1744622884000,'log','info','e1683',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1729,1729,'run_m9guf1c03let8c7r',1744622885000,'log','info','e1684',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1730,1730,'run_m9guf1c03let8c7r',1744622886000,'log','info','e1685',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1731,1731,'run_m9guf1c03let8c7r',1744622887000,'log','info','e1686',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1732,1732,'run_m9guf1c03let8c7r',1744622888000,'log','info','e1687',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1733,1733,'run_m9guf1c03let8c7r',1744622889000,'log','info','e1688',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1734,1734,'run_m9guf1c03let8c7r',1744622890000,'log','info','e1689',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1735,1735,'run_m9guf1c03let8c7r',1744622891000,'log','info','e1690',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1736,1736,'run_m9guf1c03let8c7r',1744622892000,'log','info','e1691',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1737,1737,'run_m9guf1c03let8c7r',1744622893000,'log','info','e1692',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1738,1738,'run_m9guf1c03let8c7r',1744622894000,'log','info','e1693',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1739,1739,'run_m9guf1c03let8c7r',1744622895000,'log','info','e1694',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1740,1740,'run_m9guf1c03let8c7r',1744622896000,'log','info','e1695',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1741,1741,'run_m9guf1c03let8c7r',1744622897000,'log','info','e1696',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1742,1742,'run_m9guf1c03let8c7r',1744622898000,'log','info','e1697',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1743,1743,'run_m9guf1c03let8c7r',1744622899000,'log','info','e1698',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1744,1744,'run_m9guf1c03let8c7r',1744622900000,'log','info','e1699',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1745,1745,'run_m9guf1c03let8c7r',1744622901000,'log','info','e1700',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1746,1746,'run_m9guf1c03let8c7r',1744622902000,'log','info','e1701',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1747,1747,'run_m9guf1c03let8c7r',1744622903000,'log','info','e1702',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1748,1748,'run_m9guf1c03let8c7r',1744622904000,'log','info','e1703',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1749,1749,'run_m9guf1c03let8c7r',1744622905000,'log','info','e1704',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1750,1750,'run_m9guf1c03let8c7r',1744622906000,'log','info','e1705',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1751,1751,'run_m9guf1c03let8c7r',1744622907000,'log','info','e1706',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1752,1752,'run_m9guf1c03let8c7r',1744622908000,'log','info','e1707',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1753,1753,'run_m9guf1c03let8c7r',1744622909000,'log','info','e1708',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1754,1754,'run_m9guf1c03let8c7r',1744622910000,'log','info','e1709',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1755,1755,'run_m9guf1c03let8c7r',1744622911000,'log','info','e1710',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1756,1756,'run_m9guf1c03let8c7r',1744622912000,'log','info','e1711',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1757,1757,'run_m9guf1c03let8c7r',1744622913000,'log','info','e1712',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1758,1758,'run_m9guf1c03let8c7r',1744622914000,'log','info','e1713',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1759,1759,'run_m9guf1c03let8c7r',1744622915000,'log','info','e1714',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1760,1760,'run_m9guf1c03let8c7r',1744622916000,'log','info','e1715',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1761,1761,'run_m9guf1c03let8c7r',1744622917000,'log','info','e1716',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1762,1762,'run_m9guf1c03let8c7r',1744622918000,'log','info','e1717',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1763,1763,'run_m9guf1c03let8c7r',1744622919000,'log','info','e1718',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1764,1764,'run_m9guf1c03let8c7r',1744622920000,'log','info','e1719',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1765,1765,'run_m9guf1c03let8c7r',1744622921000,'log','info','e1720',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1766,1766,'run_m9guf1c03let8c7r',1744622922000,'log','info','e1721',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1767,1767,'run_m9guf1c03let8c7r',1744622923000,'log','info','e1722',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1768,1768,'run_m9guf1c03let8c7r',1744622924000,'log','info','e1723',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1769,1769,'run_m9guf1c03let8c7r',1744622925000,'log','info','e1724',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1770,1770,'run_m9guf1c03let8c7r',1744622926000,'log','info','e1725',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1771,1771,'run_m9guf1c03let8c7r',1744622927000,'log','info','e1726',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1772,1772,'run_m9guf1c03let8c7r',1744622928000,'log','info','e1727',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1773,1773,'run_m9guf1c03let8c7r',1744622929000,'log','info','e1728',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1774,1774,'run_m9guf1c03let8c7r',1744622930000,'log','info','e1729',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1775,1775,'run_m9guf1c03let8c7r',1744622931000,'log','info','e1730',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1776,1776,'run_m9guf1c03let8c7r',1744622932000,'log','info','e1731',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1777,1777,'run_m9guf1c03let8c7r',1744622933000,'log','info','e1732',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1778,1778,'run_m9guf1c03let8c7r',1744622934000,'log','info','e1733',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1779,1779,'run_m9guf1c03let8c7r',1744622935000,'log','info','e1734',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1780,1780,'run_m9guf1c03let8c7r',1744622936000,'log','info','e1735',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1781,1781,'run_m9guf1c03let8c7r',1744622937000,'log','info','e1736',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1782,1782,'run_m9guf1c03let8c7r',1744622938000,'log','info','e1737',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1783,1783,'run_m9guf1c03let8c7r',1744622939000,'log','info','e1738',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1784,1784,'run_m9guf1c03let8c7r',1744622940000,'log','info','e1739',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1785,1785,'run_m9guf1c03let8c7r',1744622941000,'log','info','e1740',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1786,1786,'run_m9guf1c03let8c7r',1744622942000,'log','info','e1741',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1787,1787,'run_m9guf1c03let8c7r',1744622943000,'log','info','e1742',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1788,1788,'run_m9guf1c03let8c7r',1744622944000,'log','info','e1743',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1789,1789,'run_m9guf1c03let8c7r',1744622945000,'log','info','e1744',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1790,1790,'run_m9guf1c03let8c7r',1744622946000,'log','info','e1745',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1791,1791,'run_m9guf1c03let8c7r',1744622947000,'log','info','e1746',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1792,1792,'run_m9guf1c03let8c7r',1744622948000,'log','info','e1747',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1793,1793,'run_m9guf1c03let8c7r',1744622949000,'log','info','e1748',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1794,1794,'run_m9guf1c03let8c7r',1744622950000,'log','info','e1749',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1795,1795,'run_m9guf1c03let8c7r',1744622951000,'log','info','e1750',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1796,1796,'run_m9guf1c03let8c7r',1744622952000,'log','info','e1751',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1797,1797,'run_m9guf1c03let8c7r',1744622953000,'log','info','e1752',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1798,1798,'run_m9guf1c03let8c7r',1744622954000,'log','info','e1753',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1799,1799,'run_m9guf1c03let8c7r',1744622955000,'log','info','e1754',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1800,1800,'run_m9guf1c03let8c7r',1744622956000,'log','info','e1755',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1801,1801,'run_m9guf1c03let8c7r',1744622957000,'log','info','e1756',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1802,1802,'run_m9guf1c03let8c7r',1744622958000,'log','info','e1757',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1803,1803,'run_m9guf1c03let8c7r',1744622959000,'log','info','e1758',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1804,1804,'run_m9guf1c03let8c7r',1744622960000,'log','info','e1759',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1805,1805,'run_m9guf1c03let8c7r',1744622961000,'log','info','e1760',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1806,1806,'run_m9guf1c03let8c7r',1744622962000,'log','info','e1761',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1807,1807,'run_m9guf1c03let8c7r',1744622963000,'log','info','e1762',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1808,1808,'run_m9guf1c03let8c7r',1744622964000,'log','info','e1763',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1809,1809,'run_m9guf1c03let8c7r',1744622965000,'log','info','e1764',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1810,1810,'run_m9guf1c03let8c7r',1744622966000,'log','info','e1765',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1811,1811,'run_m9guf1c03let8c7r',1744622967000,'log','info','e1766',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1812,1812,'run_m9guf1c03let8c7r',1744622968000,'log','info','e1767',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1813,1813,'run_m9guf1c03let8c7r',1744622969000,'log','info','e1768',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1814,1814,'run_m9guf1c03let8c7r',1744622970000,'log','info','e1769',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1815,1815,'run_m9guf1c03let8c7r',1744622971000,'log','info','e1770',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1816,1816,'run_m9guf1c03let8c7r',1744622972000,'log','info','e1771',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1817,1817,'run_m9guf1c03let8c7r',1744622973000,'log','info','e1772',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1818,1818,'run_m9guf1c03let8c7r',1744622974000,'log','info','e1773',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1819,1819,'run_m9guf1c03let8c7r',1744622975000,'log','info','e1774',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1820,1820,'run_m9guf1c03let8c7r',1744622976000,'log','info','e1775',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1821,1821,'run_m9guf1c03let8c7r',1744622977000,'log','info','e1776',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1822,1822,'run_m9guf1c03let8c7r',1744622978000,'log','info','e1777',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1823,1823,'run_m9guf1c03let8c7r',1744622979000,'log','info','e1778',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1824,1824,'run_m9guf1c03let8c7r',1744622980000,'log','info','e1779',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1825,1825,'run_m9guf1c03let8c7r',1744622981000,'log','info','e1780',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1826,1826,'run_m9guf1c03let8c7r',1744622982000,'log','info','e1781',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1827,1827,'run_m9guf1c03let8c7r',1744622983000,'log','info','e1782',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1828,1828,'run_m9guf1c03let8c7r',1744622984000,'log','info','e1783',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1829,1829,'run_m9guf1c03let8c7r',1744622985000,'log','info','e1784',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1830,1830,'run_m9guf1c03let8c7r',1744622986000,'log','info','e1785',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1831,1831,'run_m9guf1c03let8c7r',1744622987000,'log','info','e1786',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1832,1832,'run_m9guf1c03let8c7r',1744622988000,'log','info','e1787',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1833,1833,'run_m9guf1c03let8c7r',1744622989000,'log','info','e1788',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1834,1834,'run_m9guf1c03let8c7r',1744622990000,'log','info','e1789',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1835,1835,'run_m9guf1c03let8c7r',1744622991000,'log','info','e1790',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1836,1836,'run_m9guf1c03let8c7r',1744622992000,'log','info','e1791',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1837,1837,'run_m9guf1c03let8c7r',1744622993000,'log','info','e1792',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1838,1838,'run_m9guf1c03let8c7r',1744622994000,'log','info','e1793',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1839,1839,'run_m9guf1c03let8c7r',1744622995000,'log','info','e1794',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1840,1840,'run_m9guf1c03let8c7r',1744622996000,'log','info','e1795',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1841,1841,'run_m9guf1c03let8c7r',1744622997000,'log','info','e1796',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1842,1842,'run_m9guf1c03let8c7r',1744622998000,'log','info','e1797',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1843,1843,'run_m9guf1c03let8c7r',1744622999000,'log','info','e1798',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1844,1844,'run_m9guf1c03let8c7r',1744623000000,'log','info','e1799',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1845,1845,'run_m9guf1c03let8c7r',1744623001000,'log','info','e1800',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1846,1846,'run_m9guf1c03let8c7r',1744623002000,'log','info','e1801',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1847,1847,'run_m9guf1c03let8c7r',1744623003000,'log','info','e1802',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1848,1848,'run_m9guf1c03let8c7r',1744623004000,'log','info','e1803',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1849,1849,'run_m9guf1c03let8c7r',1744623005000,'log','info','e1804',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1850,1850,'run_m9guf1c03let8c7r',1744623006000,'log','info','e1805',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1851,1851,'run_m9guf1c03let8c7r',1744623007000,'log','info','e1806',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1852,1852,'run_m9guf1c03let8c7r',1744623008000,'log','info','e1807',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1853,1853,'run_m9guf1c03let8c7r',1744623009000,'log','info','e1808',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1854,1854,'run_m9guf1c03let8c7r',1744623010000,'log','info','e1809',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1855,1855,'run_m9guf1c03let8c7r',1744623011000,'log','info','e1810',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1856,1856,'run_m9guf1c03let8c7r',1744623012000,'log','info','e1811',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1857,1857,'run_m9guf1c03let8c7r',1744623013000,'log','info','e1812',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1858,1858,'run_m9guf1c03let8c7r',1744623014000,'log','info','e1813',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1859,1859,'run_m9guf1c03let8c7r',1744623015000,'log','info','e1814',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1860,1860,'run_m9guf1c03let8c7r',1744623016000,'log','info','e1815',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1861,1861,'run_m9guf1c03let8c7r',1744623017000,'log','info','e1816',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1862,1862,'run_m9guf1c03let8c7r',1744623018000,'log','info','e1817',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1863,1863,'run_m9guf1c03let8c7r',1744623019000,'log','info','e1818',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1864,1864,'run_m9guf1c03let8c7r',1744623020000,'log','info','e1819',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1865,1865,'run_m9guf1c03let8c7r',1744623021000,'log','info','e1820',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1866,1866,'run_m9guf1c03let8c7r',1744623022000,'log','info','e1821',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1867,1867,'run_m9guf1c03let8c7r',1744623023000,'log','info','e1822',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1868,1868,'run_m9guf1c03let8c7r',1744623024000,'log','info','e1823',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1869,1869,'run_m9guf1c03let8c7r',1744623025000,'log','info','e1824',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1870,1870,'run_m9guf1c03let8c7r',1744623026000,'log','info','e1825',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1871,1871,'run_m9guf1c03let8c7r',1744623027000,'log','info','e1826',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1872,1872,'run_m9guf1c03let8c7r',1744623028000,'log','info','e1827',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1873,1873,'run_m9guf1c03let8c7r',1744623029000,'log','info','e1828',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1874,1874,'run_m9guf1c03let8c7r',1744623030000,'log','info','e1829',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1875,1875,'run_m9guf1c03let8c7r',1744623031000,'log','info','e1830',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1876,1876,'run_m9guf1c03let8c7r',1744623032000,'log','info','e1831',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1877,1877,'run_m9guf1c03let8c7r',1744623033000,'log','info','e1832',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1878,1878,'run_m9guf1c03let8c7r',1744623034000,'log','info','e1833',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1879,1879,'run_m9guf1c03let8c7r',1744623035000,'log','info','e1834',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1880,1880,'run_m9guf1c03let8c7r',1744623036000,'log','info','e1835',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1881,1881,'run_m9guf1c03let8c7r',1744623037000,'log','info','e1836',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1882,1882,'run_m9guf1c03let8c7r',1744623038000,'log','info','e1837',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1883,1883,'run_m9guf1c03let8c7r',1744623039000,'log','info','e1838',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1884,1884,'run_m9guf1c03let8c7r',1744623040000,'log','info','e1839',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1885,1885,'run_m9guf1c03let8c7r',1744623041000,'log','info','e1840',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1886,1886,'run_m9guf1c03let8c7r',1744623042000,'log','info','e1841',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1887,1887,'run_m9guf1c03let8c7r',1744623043000,'log','info','e1842',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1888,1888,'run_m9guf1c03let8c7r',1744623044000,'log','info','e1843',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1889,1889,'run_m9guf1c03let8c7r',1744623045000,'log','info','e1844',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1890,1890,'run_m9guf1c03let8c7r',1744623046000,'log','info','e1845',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1891,1891,'run_m9guf1c03let8c7r',1744623047000,'log','info','e1846',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1892,1892,'run_m9guf1c03let8c7r',1744623048000,'log','info','e1847',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1893,1893,'run_m9guf1c03let8c7r',1744623049000,'log','info','e1848',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1894,1894,'run_m9guf1c03let8c7r',1744623050000,'log','info','e1849',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1895,1895,'run_m9guf1c03let8c7r',1744623051000,'log','info','e1850',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1896,1896,'run_m9guf1c03let8c7r',1744623052000,'log','info','e1851',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1897,1897,'run_m9guf1c03let8c7r',1744623053000,'log','info','e1852',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1898,1898,'run_m9guf1c03let8c7r',1744623054000,'log','info','e1853',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1899,1899,'run_m9guf1c03let8c7r',1744623055000,'log','info','e1854',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1900,1900,'run_m9guf1c03let8c7r',1744623056000,'log','info','e1855',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1901,1901,'run_m9guf1c03let8c7r',1744623057000,'log','info','e1856',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1902,1902,'run_m9guf1c03let8c7r',1744623058000,'log','info','e1857',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1903,1903,'run_m9guf1c03let8c7r',1744623059000,'log','info','e1858',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1904,1904,'run_m9guf1c03let8c7r',1744623060000,'log','info','e1859',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1905,1905,'run_m9guf1c03let8c7r',1744623061000,'log','info','e1860',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1906,1906,'run_m9guf1c03let8c7r',1744623062000,'log','info','e1861',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1907,1907,'run_m9guf1c03let8c7r',1744623063000,'log','info','e1862',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1908,1908,'run_m9guf1c03let8c7r',1744623064000,'log','info','e1863',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1909,1909,'run_m9guf1c03let8c7r',1744623065000,'log','info','e1864',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1910,1910,'run_m9guf1c03let8c7r',1744623066000,'log','info','e1865',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1911,1911,'run_m9guf1c03let8c7r',1744623067000,'log','info','e1866',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1912,1912,'run_m9guf1c03let8c7r',1744623068000,'log','info','e1867',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1913,1913,'run_m9guf1c03let8c7r',1744623069000,'log','info','e1868',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1914,1914,'run_m9guf1c03let8c7r',1744623070000,'log','info','e1869',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1915,1915,'run_m9guf1c03let8c7r',1744623071000,'log','info','e1870',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1916,1916,'run_m9guf1c03let8c7r',1744623072000,'log','info','e1871',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1917,1917,'run_m9guf1c03let8c7r',1744623073000,'log','info','e1872',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1918,1918,'run_m9guf1c03let8c7r',1744623074000,'log','info','e1873',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1919,1919,'run_m9guf1c03let8c7r',1744623075000,'log','info','e1874',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1920,1920,'run_m9guf1c03let8c7r',1744623076000,'log','info','e1875',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1921,1921,'run_m9guf1c03let8c7r',1744623077000,'log','info','e1876',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1922,1922,'run_m9guf1c03let8c7r',1744623078000,'log','info','e1877',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1923,1923,'run_m9guf1c03let8c7r',1744623079000,'log','info','e1878',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1924,1924,'run_m9guf1c03let8c7r',1744623080000,'log','info','e1879',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1925,1925,'run_m9guf1c03let8c7r',1744623081000,'log','info','e1880',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1926,1926,'run_m9guf1c03let8c7r',1744623082000,'log','info','e1881',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1927,1927,'run_m9guf1c03let8c7r',1744623083000,'log','info','e1882',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1928,1928,'run_m9guf1c03let8c7r',1744623084000,'log','info','e1883',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1929,1929,'run_m9guf1c03let8c7r',1744623085000,'log','info','e1884',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1930,1930,'run_m9guf1c03let8c7r',1744623086000,'log','info','e1885',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1931,1931,'run_m9guf1c03let8c7r',1744623087000,'log','info','e1886',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1932,1932,'run_m9guf1c03let8c7r',1744623088000,'log','info','e1887',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1933,1933,'run_m9guf1c03let8c7r',1744623089000,'log','info','e1888',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1934,1934,'run_m9guf1c03let8c7r',1744623090000,'log','info','e1889',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1935,1935,'run_m9guf1c03let8c7r',1744623091000,'log','info','e1890',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1936,1936,'run_m9guf1c03let8c7r',1744623092000,'log','info','e1891',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1937,1937,'run_m9guf1c03let8c7r',1744623093000,'log','info','e1892',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1938,1938,'run_m9guf1c03let8c7r',1744623094000,'log','info','e1893',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1939,1939,'run_m9guf1c03let8c7r',1744623095000,'log','info','e1894',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1940,1940,'run_m9guf1c03let8c7r',1744623096000,'log','info','e1895',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1941,1941,'run_m9guf1c03let8c7r',1744623097000,'log','info','e1896',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1942,1942,'run_m9guf1c03let8c7r',1744623098000,'log','info','e1897',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1943,1943,'run_m9guf1c03let8c7r',1744623099000,'log','info','e1898',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1944,1944,'run_m9guf1c03let8c7r',1744623100000,'log','info','e1899',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1945,1945,'run_m9guf1c03let8c7r',1744623101000,'log','info','e1900',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1946,1946,'run_m9guf1c03let8c7r',1744623102000,'log','info','e1901',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1947,1947,'run_m9guf1c03let8c7r',1744623103000,'log','info','e1902',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1948,1948,'run_m9guf1c03let8c7r',1744623104000,'log','info','e1903',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1949,1949,'run_m9guf1c03let8c7r',1744623105000,'log','info','e1904',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1950,1950,'run_m9guf1c03let8c7r',1744623106000,'log','info','e1905',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1951,1951,'run_m9guf1c03let8c7r',1744623107000,'log','info','e1906',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1952,1952,'run_m9guf1c03let8c7r',1744623108000,'log','info','e1907',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1953,1953,'run_m9guf1c03let8c7r',1744623109000,'log','info','e1908',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1954,1954,'run_m9guf1c03let8c7r',1744623110000,'log','info','e1909',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1955,1955,'run_m9guf1c03let8c7r',1744623111000,'log','info','e1910',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1956,1956,'run_m9guf1c03let8c7r',1744623112000,'log','info','e1911',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1957,1957,'run_m9guf1c03let8c7r',1744623113000,'log','info','e1912',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1958,1958,'run_m9guf1c03let8c7r',1744623114000,'log','info','e1913',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1959,1959,'run_m9guf1c03let8c7r',1744623115000,'log','info','e1914',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1960,1960,'run_m9guf1c03let8c7r',1744623116000,'log','info','e1915',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1961,1961,'run_m9guf1c03let8c7r',1744623117000,'log','info','e1916',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1962,1962,'run_m9guf1c03let8c7r',1744623118000,'log','info','e1917',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1963,1963,'run_m9guf1c03let8c7r',1744623119000,'log','info','e1918',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1964,1964,'run_m9guf1c03let8c7r',1744623120000,'log','info','e1919',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1965,1965,'run_m9guf1c03let8c7r',1744623121000,'log','info','e1920',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1966,1966,'run_m9guf1c03let8c7r',1744623122000,'log','info','e1921',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1967,1967,'run_m9guf1c03let8c7r',1744623123000,'log','info','e1922',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1968,1968,'run_m9guf1c03let8c7r',1744623124000,'log','info','e1923',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1969,1969,'run_m9guf1c03let8c7r',1744623125000,'log','info','e1924',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1970,1970,'run_m9guf1c03let8c7r',1744623126000,'log','info','e1925',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1971,1971,'run_m9guf1c03let8c7r',1744623127000,'log','info','e1926',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1972,1972,'run_m9guf1c03let8c7r',1744623128000,'log','info','e1927',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1973,1973,'run_m9guf1c03let8c7r',1744623129000,'log','info','e1928',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1974,1974,'run_m9guf1c03let8c7r',1744623130000,'log','info','e1929',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1975,1975,'run_m9guf1c03let8c7r',1744623131000,'log','info','e1930',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1976,1976,'run_m9guf1c03let8c7r',1744623132000,'log','info','e1931',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1977,1977,'run_m9guf1c03let8c7r',1744623133000,'log','info','e1932',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1978,1978,'run_m9guf1c03let8c7r',1744623134000,'log','info','e1933',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1979,1979,'run_m9guf1c03let8c7r',1744623135000,'log','info','e1934',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1980,1980,'run_m9guf1c03let8c7r',1744623136000,'log','info','e1935',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1981,1981,'run_m9guf1c03let8c7r',1744623137000,'log','info','e1936',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1982,1982,'run_m9guf1c03let8c7r',1744623138000,'log','info','e1937',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1983,1983,'run_m9guf1c03let8c7r',1744623139000,'log','info','e1938',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1984,1984,'run_m9guf1c03let8c7r',1744623140000,'log','info','e1939',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1985,1985,'run_m9guf1c03let8c7r',1744623141000,'log','info','e1940',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1986,1986,'run_m9guf1c03let8c7r',1744623142000,'log','info','e1941',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1987,1987,'run_m9guf1c03let8c7r',1744623143000,'log','info','e1942',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1988,1988,'run_m9guf1c03let8c7r',1744623144000,'log','info','e1943',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1989,1989,'run_m9guf1c03let8c7r',1744623145000,'log','info','e1944',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1990,1990,'run_m9guf1c03let8c7r',1744623146000,'log','info','e1945',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1991,1991,'run_m9guf1c03let8c7r',1744623147000,'log','info','e1946',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1992,1992,'run_m9guf1c03let8c7r',1744623148000,'log','info','e1947',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1993,1993,'run_m9guf1c03let8c7r',1744623149000,'log','info','e1948',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1994,1994,'run_m9guf1c03let8c7r',1744623150000,'log','info','e1949',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1995,1995,'run_m9guf1c03let8c7r',1744623151000,'log','info','e1950',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1996,1996,'run_m9guf1c03let8c7r',1744623152000,'log','info','e1951',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1997,1997,'run_m9guf1c03let8c7r',1744623153000,'log','info','e1952',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1998,1998,'run_m9guf1c03let8c7r',1744623154000,'log','info','e1953',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (1999,1999,'run_m9guf1c03let8c7r',1744623155000,'log','info','e1954',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2000,2000,'run_m9guf1c03let8c7r',1744623156000,'log','info','e1955',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2001,2001,'run_m9guf1c03let8c7r',1744623157000,'log','info','e1956',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2002,2002,'run_m9guf1c03let8c7r',1744623158000,'log','info','e1957',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2003,2003,'run_m9guf1c03let8c7r',1744623159000,'log','info','e1958',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2004,2004,'run_m9guf1c03let8c7r',1744623160000,'log','info','e1959',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2005,2005,'run_m9guf1c03let8c7r',1744623161000,'log','info','e1960',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2006,2006,'run_m9guf1c03let8c7r',1744623162000,'log','info','e1961',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2007,2007,'run_m9guf1c03let8c7r',1744623163000,'log','info','e1962',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2008,2008,'run_m9guf1c03let8c7r',1744623164000,'log','info','e1963',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2009,2009,'run_m9guf1c03let8c7r',1744623165000,'log','info','e1964',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2010,2010,'run_m9guf1c03let8c7r',1744623166000,'log','info','e1965',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2011,2011,'run_m9guf1c03let8c7r',1744623167000,'log','info','e1966',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2012,2012,'run_m9guf1c03let8c7r',1744623168000,'log','info','e1967',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2013,2013,'run_m9guf1c03let8c7r',1744623169000,'log','info','e1968',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2014,2014,'run_m9guf1c03let8c7r',1744623170000,'log','info','e1969',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2015,2015,'run_m9guf1c03let8c7r',1744623171000,'log','info','e1970',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2016,2016,'run_m9guf1c03let8c7r',1744623172000,'log','info','e1971',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2017,2017,'run_m9guf1c03let8c7r',1744623173000,'log','info','e1972',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2018,2018,'run_m9guf1c03let8c7r',1744623174000,'log','info','e1973',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2019,2019,'run_m9guf1c03let8c7r',1744623175000,'log','info','e1974',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2020,2020,'run_m9guf1c03let8c7r',1744623176000,'log','info','e1975',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2021,2021,'run_m9guf1c03let8c7r',1744623177000,'log','info','e1976',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2022,2022,'run_m9guf1c03let8c7r',1744623178000,'log','info','e1977',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2023,2023,'run_m9guf1c03let8c7r',1744623179000,'log','info','e1978',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2024,2024,'run_m9guf1c03let8c7r',1744623180000,'log','info','e1979',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2025,2025,'run_m9guf1c03let8c7r',1744623181000,'log','info','e1980',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2026,2026,'run_m9guf1c03let8c7r',1744623182000,'log','info','e1981',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2027,2027,'run_m9guf1c03let8c7r',1744623183000,'log','info','e1982',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2028,2028,'run_m9guf1c03let8c7r',1744623184000,'log','info','e1983',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2029,2029,'run_m9guf1c03let8c7r',1744623185000,'log','info','e1984',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2030,2030,'run_m9guf1c03let8c7r',1744623186000,'log','info','e1985',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2031,2031,'run_m9guf1c03let8c7r',1744623187000,'log','info','e1986',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2032,2032,'run_m9guf1c03let8c7r',1744623188000,'log','info','e1987',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2033,2033,'run_m9guf1c03let8c7r',1744623189000,'log','info','e1988',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2034,2034,'run_m9guf1c03let8c7r',1744623190000,'log','info','e1989',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2035,2035,'run_m9guf1c03let8c7r',1744623191000,'log','info','e1990',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2036,2036,'run_m9guf1c03let8c7r',1744623192000,'log','info','e1991',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2037,2037,'run_m9guf1c03let8c7r',1744623193000,'log','info','e1992',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2038,2038,'run_m9guf1c03let8c7r',1744623194000,'log','info','e1993',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2039,2039,'run_m9guf1c03let8c7r',1744623195000,'log','info','e1994',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2040,2040,'run_m9guf1c03let8c7r',1744623196000,'log','info','e1995',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2041,2041,'run_m9guf1c03let8c7r',1744623197000,'log','info','e1996',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2042,2042,'run_m9guf1c03let8c7r',1744623198000,'log','info','e1997',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2043,2043,'run_m9guf1c03let8c7r',1744623199000,'log','info','e1998',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2044,2044,'run_m9guf1c03let8c7r',1744623200000,'log','info','e1999',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2045,2045,'run_m9guf1c03let8c7r',1744623201000,'log','info','e2000',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2046,2046,'run_m9guf1c03let8c7r',1744623202000,'log','info','e2001',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2047,2047,'run_m9guf1c03let8c7r',1744623203000,'log','info','e2002',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2048,2048,'run_m9guf1c03let8c7r',1744623204000,'log','info','e2003',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2049,2049,'run_m9guf1c03let8c7r',1744623205000,'log','info','e2004',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2050,2050,'run_m9guf1c03let8c7r',1744623206000,'log','info','e2005',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2051,2051,'run_m9i9uw000ushe1z8',1744707601000,'phase','info','Invented event 0: "step" done','{"step":0,"names":["a","b"]}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2052,2052,'run_m9i9uw000ushe1z8',1744707602000,'channel','warn','Invented event 1: "step" done',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2053,2053,'run_m9i9uw000ushe1z8',1744707603000,'posts','error','Invented event 2: "step" done','{"step":2,"names":["a","b"]}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2054,2054,'run_m9i9uw000ushe1z8',1744707604000,'prefilter','success','Invented event 3: "step" done',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2055,2055,'run_m9i9uw000ushe1z8',1744707605000,'jev','info','Invented event 4: "step" done','{"step":4,"names":["a","b"]}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2056,2056,'run_m9i9uw000ushe1z8',1744707606000,'llm','warn','Invented event 5: "step" done',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2057,2057,'run_m9i9uw000ushe1z8',1744707607000,'expand','error','Invented event 6: "step" done','{"step":6,"names":["a","b"]}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2058,2058,'run_m9i9uw000ushe1z8',1744707608000,'log','success','Invented event 7: "step" done',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2059,2059,'run_m9i9uw000ushe1z8',1744707609000,'cost','info','Invented event 8: "step" done','{"step":8,"names":["a","b"]}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2060,2060,'run_m9i9uw000ushe1z8',1744707610000,'done','warn','Invented event 9: "step" done',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2061,2061,'run_m9i9uw000ushe1z8',1744707611000,'error','error','Invented event 10: "step" done','{"step":10,"names":["a","b"]}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2062,2062,'run_m9jpaqo0q52b36po',1744794001000,'phase','info','Invented event 0: "step" done','{"step":0,"names":["a","b"]}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2063,2063,'run_m9jpaqo0q52b36po',1744794002000,'channel','warn','Invented event 1: "step" done',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2064,2064,'run_m9jpaqo0q52b36po',1744794003000,'posts','error','Invented event 2: "step" done','{"step":2,"names":["a","b"]}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2065,2065,'run_m9jpaqo0q52b36po',1744794004000,'prefilter','success','Invented event 3: "step" done',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2066,2066,'run_m9jpaqo0q52b36po',1744794005000,'jev','info','Invented event 4: "step" done','{"step":4,"names":["a","b"]}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2067,2067,'run_m9jpaqo0q52b36po',1744794006000,'llm','warn','Invented event 5: "step" done',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2068,2068,'run_m9jpaqo0q52b36po',1744794007000,'expand','error','Invented event 6: "step" done','{"step":6,"names":["a","b"]}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2069,2069,'run_m9jpaqo0q52b36po',1744794008000,'log','success','Invented event 7: "step" done',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2070,2070,'run_m9jpaqo0q52b36po',1744794009000,'cost','info','Invented event 8: "step" done','{"step":8,"names":["a","b"]}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2071,2071,'run_m9jpaqo0q52b36po',1744794010000,'done','warn','Invented event 9: "step" done',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2072,2072,'run_m9jpaqo0q52b36po',1744794011000,'error','error','Invented event 10: "step" done','{"step":10,"names":["a","b"]}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2073,2073,'run_m9l4qlc0g6gkw3mg',1744880401000,'phase','info','Invented event 0: "step" done','{"step":0,"names":["a","b"]}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2074,2074,'run_m9l4qlc0g6gkw3mg',1744880402000,'channel','warn','Invented event 1: "step" done',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2075,2075,'run_m9l4qlc0g6gkw3mg',1744880403000,'posts','error','Invented event 2: "step" done','{"step":2,"names":["a","b"]}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2076,2076,'run_m9l4qlc0g6gkw3mg',1744880404000,'prefilter','success','Invented event 3: "step" done',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2077,2077,'run_m9l4qlc0g6gkw3mg',1744880405000,'jev','info','Invented event 4: "step" done','{"step":4,"names":["a","b"]}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2078,2078,'run_m9l4qlc0g6gkw3mg',1744880406000,'llm','warn','Invented event 5: "step" done',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2079,2079,'run_m9l4qlc0g6gkw3mg',1744880407000,'expand','error','Invented event 6: "step" done','{"step":6,"names":["a","b"]}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2080,2080,'run_m9l4qlc0g6gkw3mg',1744880408000,'log','success','Invented event 7: "step" done',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2081,2081,'run_m9l4qlc0g6gkw3mg',1744880409000,'cost','info','Invented event 8: "step" done','{"step":8,"names":["a","b"]}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2082,2082,'run_m9l4qlc0g6gkw3mg',1744880410000,'done','warn','Invented event 9: "step" done',NULL);
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2083,2083,'run_m9l4qlc0g6gkw3mg',1744880411000,'error','error','Invented event 10: "step" done','{"step":10,"names":["a","b"]}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2084,2084,'run_m9nzmao0rurub960',1745053201000,'phase','info','Invented phase resolve_seeds','{"phase":"resolve_seeds"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2085,2085,'run_m9nzmao0rurub960',1745053202000,'phase','info','Invented phase crawl','{"phase":"crawl"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2086,2086,'run_m9nzmao0rurub960',1745053203000,'phase','info','Invented phase jev','{"phase":"jev"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2087,2087,'run_m9nzmao0rurub960',1745053204000,'phase','info','Invented phase llm_filter','{"phase":"llm_filter"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2088,2088,'run_m9nzmao0rurub960',1745053205000,'phase','info','Invented phase write','{"phase":"write"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2089,2089,'run_m9o1rgg05kvfmuhz',1745056801000,'phase','info','Invented phase resolve_seeds','{"phase":"resolve_seeds"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2090,2090,'run_m9o1rgg05kvfmuhz',1745056802000,'phase','info','Invented phase crawl','{"phase":"crawl"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2091,2091,'run_m9o1rgg05kvfmuhz',1745056803000,'phase','info','Invented phase jev','{"phase":"jev"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2092,2092,'run_m9qui000f8i4uoc0',1745226001000,'phase','info','Invented phase resolve_seeds','{"phase":"resolve_seeds"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2093,2093,'run_m9qui000f8i4uoc0',1745226002000,'phase','info','Invented phase crawl','{"phase":"crawl"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2094,2094,'run_m9qui000f8i4uoc0',1745226003000,'phase','info','Invented phase jev','{"phase":"jev"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2095,2095,'run_m9qui000f8i4uoc0',1745226004000,'phase','info','Invented phase llm_filter','{"phase":"llm_filter"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2096,2096,'run_m9qui000f8i4uoc0',1745226005000,'phase','info','Invented phase write','{"phase":"write"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2097,2097,'run_m9qui000f8i4uoc0',1745226006000,'phase','info','Invented phase proofread','{"phase":"proofread"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2098,2098,'run_m9qui000f8i4uoc0',1745226007000,'phase','info','Invented phase render','{"phase":"render"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2099,2099,'run_m9s9xuo0p4mjph0z',1745312401000,'phase','info','Invented phase resolve_seeds','{"phase":"resolve_seeds"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2100,2100,'run_m9s9xuo0p4mjph0z',1745312402000,'phase','info','Invented phase crawl','{"phase":"crawl"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2101,2101,'run_m9s9xuo0p4mjph0z',1745312403000,'phase','info','Invented phase jev','{"phase":"jev"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2102,2102,'run_m9s9xuo0p4mjph0z',1745312404000,'phase','info','Invented phase crawl','{"phase":"crawl"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2103,2103,'run_m9tpdpc0fbxq55cq',1745398801000,'phase','info','Invented phase resolve_seeds','{"phase":"resolve_seeds"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2104,2104,'run_m9tpdpc0fbxq55cq',1745398802000,'phase','info','Invented phase crawl','{"phase":"crawl"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2105,2105,'run_m9tpdpc0fbxq55cq',1745398803000,'phase','info','Invented phase jev','{"phase":"jev"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2106,2106,'run_m9tpdpc0fbxq55cq',1745398804000,'phase','info','Invented phase write','{"phase":"write"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2107,2107,'run_m9tpdpc0fbxq55cq',1745398805000,'phase','info','Invented phase proofread','{"phase":"proofread"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2108,2108,'run_m9tpdpc0fbxq55cq',1745398806000,'phase','info','Invented phase render','{"phase":"render"}');
INSERT INTO run_events (rowid,id,run_id,ts,type,level,message,data_json) VALUES (2109,2109,'run_m9v4tk00d9pc3ytg',1745485201000,'phase','info','Invented phase resolve_seeds','{"phase":"resolve_seeds"}');
INSERT INTO digests (rowid,id,project_id,run_id,title,subtitle,summary,html,doc_json,meta_json,created_at) VALUES (1,'dig_m9b50hmo4z68okn1','prj_m8zmznk0hulycy7e','run_m9b4nmo0hpqqthgr','Low tide, full pools','What the invented channels saw','The tide was **low** and the pools were full. "Quoted" & <marked>.','<!doctype html>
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
    <p class="kicker">Name at the time of writing · digestgram</p>
    <h1>Low tide, full pools</h1>
    <p class="subtitle">What the invented channels saw</p>
    <div class="dateline">
      <span>2025-04-23 12:00 UTC → 2025-04-30 12:00 UTC</span>
      <span>6 channels</span>
      <span>12 posts in digest</span>
      <span>depth 2</span>
    </div>
  </header>

  <div class="summary"><p>The tide was <strong>low</strong> and the pools were full. &quot;Quoted&quot; &amp; &lt;marked&gt;.</p></div>
  <ul class="themes"><li>tides</li><li>crabs</li></ul>
  <nav class="toc"><ol><li><a href="#what-happened">What happened</a></li></ol></nav>

  <section id="what-happened">
<h2>What happened</h2>
<p>An anemone was <strong>seen</strong> twice.</p>
<ul><li>One limpet</li><li>Two crabs</li></ul>
<ol><li>First</li><li>Second</li></ol>
<figure class="quote"><blockquote>The pool was deeper than last year.</blockquote><cite><a href="https://t.me/invented_pool/1001" target="_blank" rel="noopener noreferrer">Invented channel 001</a> · 2025-04-30 10:00 UTC</cite></figure>
<aside class="callout"><p class="callout-title">Note</p><p>Check the tide table. Заводь 🦀</p></aside>
</section>
  <section id="notable">
<h2>Worth opening</h2>
<ol class="notable"><li><a href="https://t.me/invented_pool/1001" target="_blank" rel="noopener noreferrer">Invented channel 001</a>
            <span class="why">The first count.</span>
            <span class="meta">2025-04-30 10:00 UTC · 321 views</span></li></ol>
</section>
  <section id="sources">
<h2>Sources</h2>
<ol class="sources"><li><a href="https://t.me/invented_pool/1001" target="_blank" rel="noopener noreferrer">Invented channel 001</a>
            <span class="meta">2025-04-30 10:00 UTC · 321 views</span>
            <p class="excerpt">The pool was deeper than last year.</p></li></ol>
</section>

  <footer class="colophon">
    <dl>
      <dt>Topic</dt><dd>Life in rock pools</dd>
      <dt>Funnel</dt><dd>40 posts read → 12 in digest</dd>
      <dt>Models</dt><dd>invented/writer · invented/filter · invented/jev</dd>
      <dt>Cost</dt><dd>$0.03</dd>
      <dt>Generated</dt><dd>2025-04-30 12:05 UTC</dd>
    </dl>
  </footer>
</article>
</body>
</html>','{"title":"Low tide, full pools","subtitle":"What the invented channels saw","summary":"The tide was **low** and the pools were full. \"Quoted\" & <marked>.","themes":["tides","crabs"],"sections":[{"id":"what_happened","heading":"What happened","blocks":[{"type":"paragraph","text":"An anemone was **seen** twice."},{"type":"bullets","items":["One limpet","Two crabs"]},{"type":"numbered","items":["First","Second"]},{"type":"quote","text":"The pool was deeper than last year.","postId":"q0"},{"type":"callout","title":"Note","text":"Check the tide table. Заводь 🦀"}]}],"notable":[{"postId":"q0","why":"The first count."}]}','{"projectName":"Name at the time of writing","topicStatement":"Life in rock pools","windowFrom":"2025-04-23 12:00 UTC","windowTo":"2025-04-30 12:00 UTC","channelsCount":6,"postsConsidered":40,"postsInDigest":12,"models":{"writer":"invented/writer","filter":"invented/filter","jev":"invented/jev"},"costUsd":0.0345,"generatedAt":"2025-04-30 12:05 UTC","depth":2,"appVersion":"0.3.1"}','2025-04-10T09:10:00.000Z');
INSERT INTO digests (rowid,id,project_id,run_id,title,subtitle,summary,html,doc_json,meta_json,created_at) VALUES (2,'dig_m9dzw6yojekkw62g','prj_m8zmznk0hulycy7e','run_m9dzjc00ilk07dsz','An older digest','What the invented channels saw','The tide was **low** and the pools were full. "Quoted" & <marked>.','<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>An older digest</title>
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
    <p class="kicker">Name at the time of writing · digestgram</p>
    <h1>An older digest</h1>
    <p class="subtitle">What the invented channels saw</p>
    <div class="dateline">
      <span>2025-04-23 12:00 UTC → 2025-04-30 12:00 UTC</span>
      <span>6 channels</span>
      <span>12 posts in digest</span>
      <span>depth 2</span>
    </div>
  </header>

  <div class="summary"><p>The tide was <strong>low</strong> and the pools were full. &quot;Quoted&quot; &amp; &lt;marked&gt;.</p></div>
  <ul class="themes"><li>tides</li><li>crabs</li></ul>
  <nav class="toc"><ol><li><a href="#what-happened">What happened</a></li></ol></nav>

  <section id="what-happened">
<h2>What happened</h2>
<p>An anemone was <strong>seen</strong> twice.</p>
<ul><li>One limpet</li><li>Two crabs</li></ul>
<ol><li>First</li><li>Second</li></ol>
<figure class="quote"><blockquote>The pool was deeper than last year.</blockquote><cite><a href="https://t.me/invented_pool/1001" target="_blank" rel="noopener noreferrer">Invented channel 001</a> · 2025-04-30 10:00 UTC</cite></figure>
<aside class="callout"><p class="callout-title">Note</p><p>Check the tide table. Заводь 🦀</p></aside>
</section>
  <section id="notable">
<h2>Worth opening</h2>
<ol class="notable"><li><a href="https://t.me/invented_pool/1001" target="_blank" rel="noopener noreferrer">Invented channel 001</a>
            <span class="why">The first count.</span>
            <span class="meta">2025-04-30 10:00 UTC · 321 views</span></li></ol>
</section>
  <section id="sources">
<h2>Sources</h2>
<ol class="sources"><li><a href="https://t.me/invented_pool/1001" target="_blank" rel="noopener noreferrer">Invented channel 001</a>
            <span class="meta">2025-04-30 10:00 UTC · 321 views</span>
            <p class="excerpt">The pool was deeper than last year.</p></li></ol>
</section>

  <footer class="colophon">
    <dl>
      <dt>Topic</dt><dd>Life in rock pools</dd>
      <dt>Funnel</dt><dd>40 posts read → 12 in digest</dd>
      <dt>Models</dt><dd>invented/writer · invented/jev</dd>
      <dt>Cost</dt><dd>$0.03</dd>
      <dt>Generated</dt><dd>2025-04-30 12:05 UTC</dd>
    </dl>
  </footer>
</article>
</body>
</html>','{"title":"An older digest","subtitle":"What the invented channels saw","summary":"The tide was **low** and the pools were full. \"Quoted\" & <marked>.","themes":["tides","crabs"],"sections":[{"id":"what_happened","heading":"What happened","blocks":[{"type":"paragraph","text":"An anemone was **seen** twice."},{"type":"bullets","items":["One limpet","Two crabs"]},{"type":"numbered","items":["First","Second"]},{"type":"quote","text":"The pool was deeper than last year.","postId":"q0"},{"type":"callout","title":"Note","text":"Check the tide table. Заводь 🦀"}]}],"notable":[{"postId":"q0","why":"The first count."}]}','{"projectName":"Name at the time of writing","topicStatement":"Life in rock pools","windowFrom":"2025-04-23 12:00 UTC","windowTo":"2025-04-30 12:00 UTC","channelsCount":6,"postsConsidered":40,"postsInDigest":12,"models":{"writer":"invented/writer","filter":null,"jev":"invented/jev"},"costUsd":0.0345,"generatedAt":"2025-04-30 12:05 UTC","depth":2}','2025-04-12T09:10:00.000Z');
INSERT INTO digests (rowid,id,project_id,run_id,title,subtitle,summary,html,doc_json,meta_json,created_at) VALUES (3,'dig_m9gurwaoyynk7tj8','prj_m8zmznk0hulycy7e','run_m9guf1c03let8c7r','A long week','What the invented channels saw','The tide was **low** and the pools were full. "Quoted" & <marked>.','<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>A long week</title>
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
    <p class="kicker">Name at the time of writing · digestgram</p>
    <h1>A long week</h1>
    <p class="subtitle">What the invented channels saw</p>
    <div class="dateline">
      <span>2025-04-23 12:00 UTC → 2025-04-30 12:00 UTC</span>
      <span>6 channels</span>
      <span>12 posts in digest</span>
      <span>depth 2</span>
    </div>
  </header>

  <div class="summary"><p>The tide was <strong>low</strong> and the pools were full. &quot;Quoted&quot; &amp; &lt;marked&gt;.</p></div>
  <ul class="themes"><li>tides</li><li>crabs</li></ul>
  <nav class="toc"><ol><li><a href="#what-happened">What happened</a></li></ol></nav>

  <section id="what-happened">
<h2>What happened</h2>
<p>An anemone was <strong>seen</strong> twice.</p>
<ul><li>One limpet</li><li>Two crabs</li></ul>
<ol><li>First</li><li>Second</li></ol>
<figure class="quote"><blockquote>The pool was deeper than last year.</blockquote><cite><a href="https://t.me/invented_pool/1001" target="_blank" rel="noopener noreferrer">Invented channel 001</a> · 2025-04-30 10:00 UTC</cite></figure>
<aside class="callout"><p class="callout-title">Note</p><p>Check the tide table. Заводь 🦀</p></aside>
</section>
  <section id="notable">
<h2>Worth opening</h2>
<ol class="notable"><li><a href="https://t.me/invented_pool/1001" target="_blank" rel="noopener noreferrer">Invented channel 001</a>
            <span class="why">The first count.</span>
            <span class="meta">2025-04-30 10:00 UTC · 321 views</span></li></ol>
</section>
  <section id="sources">
<h2>Sources</h2>
<ol class="sources"><li><a href="https://t.me/invented_pool/1001" target="_blank" rel="noopener noreferrer">Invented channel 001</a>
            <span class="meta">2025-04-30 10:00 UTC · 321 views</span>
            <p class="excerpt">The pool was deeper than last year.</p></li></ol>
</section>

  <footer class="colophon">
    <dl>
      <dt>Topic</dt><dd>Life in rock pools</dd>
      <dt>Funnel</dt><dd>320 posts read → 12 in digest</dd>
      <dt>Models</dt><dd>invented/writer · invented/filter · invented/jev</dd>
      <dt>Cost</dt><dd>$0.03</dd>
      <dt>Generated</dt><dd>2025-04-30 12:05 UTC</dd>
    </dl>
  </footer>
</article>
</body>
</html>','{"title":"A long week","subtitle":"What the invented channels saw","summary":"The tide was **low** and the pools were full. \"Quoted\" & <marked>.","themes":["tides","crabs"],"sections":[{"id":"what_happened","heading":"What happened","blocks":[{"type":"paragraph","text":"An anemone was **seen** twice."},{"type":"bullets","items":["One limpet","Two crabs"]},{"type":"numbered","items":["First","Second"]},{"type":"quote","text":"The pool was deeper than last year.","postId":"q0"},{"type":"callout","title":"Note","text":"Check the tide table. Заводь 🦀"}]}],"notable":[{"postId":"q0","why":"The first count."}]}','{"projectName":"Name at the time of writing","topicStatement":"Life in rock pools","windowFrom":"2025-04-23 12:00 UTC","windowTo":"2025-04-30 12:00 UTC","channelsCount":6,"postsConsidered":320,"postsInDigest":12,"models":{"writer":"invented/writer","filter":"invented/filter","jev":"invented/jev"},"costUsd":0.0345,"generatedAt":"2025-04-30 12:05 UTC","depth":2,"appVersion":"0.3.1"}','2025-04-14T09:10:00.000Z');
INSERT INTO digests (rowid,id,project_id,run_id,title,subtitle,summary,html,doc_json,meta_json,created_at) VALUES (4,'dig_m9mk6g00epwdjvgj','prj_m912fi80qju3nbbz',NULL,'Seed swap notes','What the invented channels saw','The tide was **low** and the pools were full. "Quoted" & <marked>.','<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Seed swap notes</title>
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
    <p class="kicker">Name at the time of writing · digestgram</p>
    <h1>Seed swap notes</h1>
    <p class="subtitle">What the invented channels saw</p>
    <div class="dateline">
      <span>2025-04-23 12:00 UTC → 2025-04-30 12:00 UTC</span>
      <span>6 channels</span>
      <span>12 posts in digest</span>
      <span>depth 2</span>
    </div>
  </header>

  <div class="summary"><p>The tide was <strong>low</strong> and the pools were full. &quot;Quoted&quot; &amp; &lt;marked&gt;.</p></div>
  <ul class="themes"><li>tides</li><li>crabs</li></ul>
  <nav class="toc"><ol><li><a href="#what-happened">What happened</a></li></ol></nav>

  <section id="what-happened">
<h2>What happened</h2>
<p>An anemone was <strong>seen</strong> twice.</p>
<ul><li>One limpet</li><li>Two crabs</li></ul>
<ol><li>First</li><li>Second</li></ol>
<figure class="quote"><blockquote>The pool was deeper than last year.</blockquote><cite><a href="https://t.me/invented_pool/1001" target="_blank" rel="noopener noreferrer">Invented channel 001</a> · 2025-04-30 10:00 UTC</cite></figure>
<aside class="callout"><p class="callout-title">Note</p><p>Check the tide table. Заводь 🦀</p></aside>
</section>
  <section id="notable">
<h2>Worth opening</h2>
<ol class="notable"><li><a href="https://t.me/invented_pool/1001" target="_blank" rel="noopener noreferrer">Invented channel 001</a>
            <span class="why">The first count.</span>
            <span class="meta">2025-04-30 10:00 UTC · 321 views</span></li></ol>
</section>
  <section id="sources">
<h2>Sources</h2>
<ol class="sources"><li><a href="https://t.me/invented_pool/1001" target="_blank" rel="noopener noreferrer">Invented channel 001</a>
            <span class="meta">2025-04-30 10:00 UTC · 321 views</span>
            <p class="excerpt">The pool was deeper than last year.</p></li></ol>
</section>

  <footer class="colophon">
    <dl>
      <dt>Topic</dt><dd>Life in rock pools</dd>
      <dt>Funnel</dt><dd>40 posts read → 12 in digest</dd>
      <dt>Models</dt><dd>invented/writer · invented/filter · invented/jev</dd>
      <dt>Cost</dt><dd>$0.03</dd>
      <dt>Generated</dt><dd>2025-04-30 12:05 UTC</dd>
    </dl>
  </footer>
</article>
</body>
</html>','{"title":"Seed swap notes","subtitle":"What the invented channels saw","summary":"The tide was **low** and the pools were full. \"Quoted\" & <marked>.","themes":["tides","crabs"],"sections":[{"id":"what_happened","heading":"What happened","blocks":[{"type":"paragraph","text":"An anemone was **seen** twice."},{"type":"bullets","items":["One limpet","Two crabs"]},{"type":"numbered","items":["First","Second"]},{"type":"quote","text":"The pool was deeper than last year.","postId":"q0"},{"type":"callout","title":"Note","text":"Check the tide table. Заводь 🦀"}]}],"notable":[{"postId":"q0","why":"The first count."}]}','{"projectName":"Name at the time of writing","topicStatement":"Life in rock pools","windowFrom":"2025-04-23 12:00 UTC","windowTo":"2025-04-30 12:00 UTC","channelsCount":6,"postsConsidered":40,"postsInDigest":12,"models":{"writer":"invented/writer","filter":"invented/filter","jev":"invented/jev"},"costUsd":0.0345,"generatedAt":"2025-04-30 12:05 UTC","depth":2,"appVersion":"0.3.1"}','2025-04-18T09:00:00.000Z');
INSERT INTO digests (rowid,id,project_id,run_id,title,subtitle,summary,html,doc_json,meta_json,created_at) VALUES (5,'dig_m9mk6g0073oonbmx','prj_m912fi80qju3nbbz','run_gone','Its run is gone','What the invented channels saw','The tide was **low** and the pools were full. "Quoted" & <marked>.','<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Its run is gone</title>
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
    <p class="kicker">Name at the time of writing · digestgram</p>
    <h1>Its run is gone</h1>
    <p class="subtitle">What the invented channels saw</p>
    <div class="dateline">
      <span>2025-04-23 12:00 UTC → 2025-04-30 12:00 UTC</span>
      <span>6 channels</span>
      <span>12 posts in digest</span>
      <span>depth 2</span>
    </div>
  </header>

  <div class="summary"><p>The tide was <strong>low</strong> and the pools were full. &quot;Quoted&quot; &amp; &lt;marked&gt;.</p></div>
  <ul class="themes"><li>tides</li><li>crabs</li></ul>
  <nav class="toc"><ol><li><a href="#what-happened">What happened</a></li></ol></nav>

  <section id="what-happened">
<h2>What happened</h2>
<p>An anemone was <strong>seen</strong> twice.</p>
<ul><li>One limpet</li><li>Two crabs</li></ul>
<ol><li>First</li><li>Second</li></ol>
<figure class="quote"><blockquote>The pool was deeper than last year.</blockquote><cite><a href="https://t.me/invented_pool/1001" target="_blank" rel="noopener noreferrer">Invented channel 001</a> · 2025-04-30 10:00 UTC</cite></figure>
<aside class="callout"><p class="callout-title">Note</p><p>Check the tide table. Заводь 🦀</p></aside>
</section>
  <section id="notable">
<h2>Worth opening</h2>
<ol class="notable"><li><a href="https://t.me/invented_pool/1001" target="_blank" rel="noopener noreferrer">Invented channel 001</a>
            <span class="why">The first count.</span>
            <span class="meta">2025-04-30 10:00 UTC · 321 views</span></li></ol>
</section>
  <section id="sources">
<h2>Sources</h2>
<ol class="sources"><li><a href="https://t.me/invented_pool/1001" target="_blank" rel="noopener noreferrer">Invented channel 001</a>
            <span class="meta">2025-04-30 10:00 UTC · 321 views</span>
            <p class="excerpt">The pool was deeper than last year.</p></li></ol>
</section>

  <footer class="colophon">
    <dl>
      <dt>Topic</dt><dd>Life in rock pools</dd>
      <dt>Funnel</dt><dd>40 posts read → 12 in digest</dd>
      <dt>Models</dt><dd>invented/writer · invented/filter · invented/jev</dd>
      <dt>Cost</dt><dd>$0.03</dd>
      <dt>Generated</dt><dd>2025-04-30 12:05 UTC</dd>
    </dl>
  </footer>
</article>
</body>
</html>','{"title":"Its run is gone","subtitle":"What the invented channels saw","summary":"The tide was **low** and the pools were full. \"Quoted\" & <marked>.","themes":["tides","crabs"],"sections":[{"id":"what_happened","heading":"What happened","blocks":[{"type":"paragraph","text":"An anemone was **seen** twice."},{"type":"bullets","items":["One limpet","Two crabs"]},{"type":"numbered","items":["First","Second"]},{"type":"quote","text":"The pool was deeper than last year.","postId":"q0"},{"type":"callout","title":"Note","text":"Check the tide table. Заводь 🦀"}]}],"notable":[{"postId":"q0","why":"The first count."}]}','{"projectName":"Name at the time of writing","topicStatement":"Life in rock pools","windowFrom":"2025-04-23 12:00 UTC","windowTo":"2025-04-30 12:00 UTC","channelsCount":6,"postsConsidered":40,"postsInDigest":12,"models":{"writer":"invented/writer","filter":"invented/filter","jev":"invented/jev"},"costUsd":0.0345,"generatedAt":"2025-04-30 12:05 UTC","depth":2,"appVersion":"0.3.1"}','2025-04-18T09:00:00.000Z');
INSERT INTO digests (rowid,id,project_id,run_id,title,subtitle,summary,html,doc_json,meta_json,created_at) VALUES (6,'dig_m9mk6g00azp5rx8t','prj_m8zmznk0hulycy7e',NULL,'It never had a run','What the invented channels saw','The tide was **low** and the pools were full. "Quoted" & <marked>.','<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>It never had a run</title>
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
    <p class="kicker">Name at the time of writing · digestgram</p>
    <h1>It never had a run</h1>
    <p class="subtitle">What the invented channels saw</p>
    <div class="dateline">
      <span>2025-04-23 12:00 UTC → 2025-04-30 12:00 UTC</span>
      <span>6 channels</span>
      <span>12 posts in digest</span>
      <span>depth 2</span>
    </div>
  </header>

  <div class="summary"><p>The tide was <strong>low</strong> and the pools were full. &quot;Quoted&quot; &amp; &lt;marked&gt;.</p></div>
  <ul class="themes"><li>tides</li><li>crabs</li></ul>
  <nav class="toc"><ol><li><a href="#what-happened">What happened</a></li></ol></nav>

  <section id="what-happened">
<h2>What happened</h2>
<p>An anemone was <strong>seen</strong> twice.</p>
<ul><li>One limpet</li><li>Two crabs</li></ul>
<ol><li>First</li><li>Second</li></ol>
<figure class="quote"><blockquote>The pool was deeper than last year.</blockquote><cite><a href="https://t.me/invented_pool/1001" target="_blank" rel="noopener noreferrer">Invented channel 001</a> · 2025-04-30 10:00 UTC</cite></figure>
<aside class="callout"><p class="callout-title">Note</p><p>Check the tide table. Заводь 🦀</p></aside>
</section>
  <section id="notable">
<h2>Worth opening</h2>
<ol class="notable"><li><a href="https://t.me/invented_pool/1001" target="_blank" rel="noopener noreferrer">Invented channel 001</a>
            <span class="why">The first count.</span>
            <span class="meta">2025-04-30 10:00 UTC · 321 views</span></li></ol>
</section>
  <section id="sources">
<h2>Sources</h2>
<ol class="sources"><li><a href="https://t.me/invented_pool/1001" target="_blank" rel="noopener noreferrer">Invented channel 001</a>
            <span class="meta">2025-04-30 10:00 UTC · 321 views</span>
            <p class="excerpt">The pool was deeper than last year.</p></li></ol>
</section>

  <footer class="colophon">
    <dl>
      <dt>Topic</dt><dd>Life in rock pools</dd>
      <dt>Funnel</dt><dd>40 posts read → 12 in digest</dd>
      <dt>Models</dt><dd>invented/writer · invented/filter · invented/jev</dd>
      <dt>Cost</dt><dd>$0.03</dd>
      <dt>Generated</dt><dd>2025-04-30 12:05 UTC</dd>
    </dl>
  </footer>
</article>
</body>
</html>','{"title":"It never had a run","subtitle":"What the invented channels saw","summary":"The tide was **low** and the pools were full. \"Quoted\" & <marked>.","themes":["tides","crabs"],"sections":[{"id":"what_happened","heading":"What happened","blocks":[{"type":"paragraph","text":"An anemone was **seen** twice."},{"type":"bullets","items":["One limpet","Two crabs"]},{"type":"numbered","items":["First","Second"]},{"type":"quote","text":"The pool was deeper than last year.","postId":"q0"},{"type":"callout","title":"Note","text":"Check the tide table. Заводь 🦀"}]}],"notable":[{"postId":"q0","why":"The first count."}]}','{"projectName":"Name at the time of writing","topicStatement":"Life in rock pools","windowFrom":"2025-04-23 12:00 UTC","windowTo":"2025-04-30 12:00 UTC","channelsCount":6,"postsConsidered":40,"postsInDigest":12,"models":{"writer":"invented/writer","filter":"invented/filter","jev":"invented/jev"},"costUsd":0.0345,"generatedAt":"2025-04-30 12:05 UTC","depth":2,"appVersion":"0.3.1"}','2025-04-18T09:00:00.000Z');
INSERT INTO digests (rowid,id,project_id,run_id,title,subtitle,summary,html,doc_json,meta_json,created_at) VALUES (7,'dig_m9tpqkaocqh1n158','prj_m92hvcw0d2zugoll','run_m9tpdpc0fbxq55cq','Stored, but its run does not know','What the invented channels saw','The tide was **low** and the pools were full. "Quoted" & <marked>.','<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Stored, but its run does not know</title>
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
    <p class="kicker">Name at the time of writing · digestgram</p>
    <h1>Stored, but its run does not know</h1>
    <p class="subtitle">What the invented channels saw</p>
    <div class="dateline">
      <span>2025-04-23 12:00 UTC → 2025-04-30 12:00 UTC</span>
      <span>6 channels</span>
      <span>12 posts in digest</span>
      <span>depth 2</span>
    </div>
  </header>

  <div class="summary"><p>The tide was <strong>low</strong> and the pools were full. &quot;Quoted&quot; &amp; &lt;marked&gt;.</p></div>
  <ul class="themes"><li>tides</li><li>crabs</li></ul>
  <nav class="toc"><ol><li><a href="#what-happened">What happened</a></li></ol></nav>

  <section id="what-happened">
<h2>What happened</h2>
<p>An anemone was <strong>seen</strong> twice.</p>
<ul><li>One limpet</li><li>Two crabs</li></ul>
<ol><li>First</li><li>Second</li></ol>
<figure class="quote"><blockquote>The pool was deeper than last year.</blockquote><cite><a href="https://t.me/invented_pool/1001" target="_blank" rel="noopener noreferrer">Invented channel 001</a> · 2025-04-30 10:00 UTC</cite></figure>
<aside class="callout"><p class="callout-title">Note</p><p>Check the tide table. Заводь 🦀</p></aside>
</section>
  <section id="notable">
<h2>Worth opening</h2>
<ol class="notable"><li><a href="https://t.me/invented_pool/1001" target="_blank" rel="noopener noreferrer">Invented channel 001</a>
            <span class="why">The first count.</span>
            <span class="meta">2025-04-30 10:00 UTC · 321 views</span></li></ol>
</section>
  <section id="sources">
<h2>Sources</h2>
<ol class="sources"><li><a href="https://t.me/invented_pool/1001" target="_blank" rel="noopener noreferrer">Invented channel 001</a>
            <span class="meta">2025-04-30 10:00 UTC · 321 views</span>
            <p class="excerpt">The pool was deeper than last year.</p></li></ol>
</section>

  <footer class="colophon">
    <dl>
      <dt>Topic</dt><dd>Life in rock pools</dd>
      <dt>Funnel</dt><dd>40 posts read → 12 in digest</dd>
      <dt>Models</dt><dd>invented/writer · invented/filter · invented/jev</dd>
      <dt>Cost</dt><dd>$0.03</dd>
      <dt>Generated</dt><dd>2025-04-30 12:05 UTC</dd>
    </dl>
  </footer>
</article>
</body>
</html>','{"title":"Stored, but its run does not know","subtitle":"What the invented channels saw","summary":"The tide was **low** and the pools were full. \"Quoted\" & <marked>.","themes":["tides","crabs"],"sections":[{"id":"what_happened","heading":"What happened","blocks":[{"type":"paragraph","text":"An anemone was **seen** twice."},{"type":"bullets","items":["One limpet","Two crabs"]},{"type":"numbered","items":["First","Second"]},{"type":"quote","text":"The pool was deeper than last year.","postId":"q0"},{"type":"callout","title":"Note","text":"Check the tide table. Заводь 🦀"}]}],"notable":[{"postId":"q0","why":"The first count."}]}','{"projectName":"Name at the time of writing","topicStatement":"Life in rock pools","windowFrom":"2025-04-23 12:00 UTC","windowTo":"2025-04-30 12:00 UTC","channelsCount":6,"postsConsidered":40,"postsInDigest":12,"models":{"writer":"invented/writer","filter":"invented/filter","jev":"invented/jev"},"costUsd":0.0345,"generatedAt":"2025-04-30 12:05 UTC","depth":2,"appVersion":"0.3.1"}','2025-04-23T09:10:00.000Z');
DELETE FROM sqlite_sequence;
INSERT INTO sqlite_sequence (name,seq) VALUES ('run_events',2109);
COMMIT;
