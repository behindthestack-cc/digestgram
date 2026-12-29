// The modules of the server, the lowest level first (ADR 0012). Each may import itself and the modules of the levels
// that stand earlier in this list, types included, and never one beside it. `npm run typecheck` reads this through
// scripts/check-modules.mjs; there is no other copy of it.
//   files:   folders (with a slash) and files of src/server/; `*` stands for a part of a name
//   entries: the files that other modules may import. A module of one folder names them from that folder, one with
//            loose files from src/server/. Of a module without entries they may import every file but its routes:
//            ADR 0012 says which and why.
export const levels = [
  [
    { name: 'base', files: ['util.ts', 'version.ts', 'stop.ts'] },
    { name: 'database', files: ['db/', 'db.ts', 'sqlite.ts', 'config.ts', 'snapshot*.ts'] },
  ],
  [{ name: 'settings', files: ['secrets.ts', 'appSettings.ts'] }],
  [{ name: 'models', files: ['llm.ts', 'structuredChat.ts', 'usage.ts', 'outputLimit.ts', 'writerLimit.ts', 'failureWords.ts', 'models/'], entries: ['llm.ts', 'structuredChat.ts', 'usage.ts', 'outputLimit.ts', 'writerLimit.ts', 'failureWords.ts', 'models/claudeCode.ts', 'models/mostOutput.ts', 'models/roles.ts', 'models/usageStop.ts'] }],
  [
    { name: 'http', files: ['http/'] },
    { name: 'runs', files: ['runs.ts', 'runs/'], entries: ['runs.ts'] }, // imports no feature (ADR 0010)
    { name: 'telegram', files: ['telegram.ts', 'telegramCount.ts', 'telegramLog.ts', 'postCounts.ts'], entries: ['telegram.ts', 'telegramCount.ts'] },
  ],
  [
    { name: 'days', files: ['days/'], entries: ['findings.ts'] },
    { name: 'filter', files: ['filter/'] },
    { name: 'readers', files: ['readers/'] },
  ],
  [
    { name: 'reconciler', files: ['reconciler/', 'commenterNumbers.ts'] },
    { name: 'selections', files: ['selections/'] },
  ],
  [
    { name: 'combine', files: ['combine/'], entries: ['job.ts', 'overview.ts', 'read.ts', 'template.ts'] },
    { name: 'comments', files: ['comments/'], entries: ['cost.ts', 'job.ts', 'judge.ts', 'plan.ts', 'reliability.ts'] },
  ],
  [{ name: 'combined', files: ['combined/'], entries: ['criteria.ts', 'sides.ts'] }],
  [
    { name: 'changes', files: ['changes/'], entries: ['compare.ts', 'coverage.ts', 'load.ts'] },
    { name: 'questions', files: ['questions/'], entries: ['commentsAsked.ts', 'estimate.ts', 'formDefaults.ts', 'job.ts', 'madeFor.ts', 'missing.ts', 'mix.ts', 'origins.ts', 'posts.ts', 'postsLanguage.ts', 'prompt.ts', 'prompts.ts', 'reading.ts', 'request.ts', 'snapshotFor.ts', 'supplied.ts', 'task.ts', 'view.ts'] },
  ],
  [
    { name: 'pipeline', files: ['pipeline/'], entries: ['criteriaSelection.ts', 'digest.ts', 'digestAgain.ts', 'digestCorpus.ts', 'digestEstimate.ts', 'digestLimits.ts', 'digestPrompt.ts', 'expansionGate.ts', 'lookback.ts', 'mtprotoTelegram.ts', 'proofread.ts', 'renderer.ts', 'run.ts', 'runPlan.ts', 'runWalk.ts', 'sources.ts', 'walk.ts', 'walkLedger.ts', 'writer.ts'] },
    { name: 'scopeCheck', files: ['scopeCheck/'], entries: ['attach.ts', 'facts.ts', 'job.ts', 'linked.ts', 'ofCriteria.ts', 'prices.ts', 'projectSettings.ts', 'switches.ts', 'values.ts'] },
  ],
  [
    { name: 'analyses', files: ['analyses/'], entries: [] },
    { name: 'projects', files: ['projects.ts', 'interview.ts', 'planner.ts', 'sample.ts', 'walkTopicSuggestion.ts', 'walkTopicCost.ts'] },
    { name: 'refresh', files: ['refresh/'], entries: ['takeover.ts'] },
  ],
  [{ name: 'findingNews', files: ['findingNews/'], entries: ['answer.ts', 'compare.ts'] }],
  [{ name: 'export', files: ['export/'], entries: [] }],
  [{ name: 'server', files: ['main.ts', 'api.ts', 'api/', 'atStart.ts', 'runNow.ts', 'thenRun.ts'] }],
];
