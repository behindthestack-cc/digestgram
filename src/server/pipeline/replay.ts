import { getConfig } from '../config.js';
import { effectiveEffort } from '../appSettings.js';
import { formatUtc } from '../util.js';
import * as db from '../db.js';
import { valueOf } from '../../shared/snapshotValue.js';
import type { Id, ReasoningEffort } from '../../shared/types.js';
import { topicForProject } from './brief.js';
import { NO_SURVIVORS_MESSAGE, NO_USAGE, corpusSettings, postKey, selectDigestCorpus, type FilterPort } from './digestCorpus.js';
import { buildWriterInput, type WriterInput } from './writer.js';

/**
 * Replay of a stored run: rebuild the writer input the run sent, from what the run stored
 * plus the current project and config. The same selection runs behind a replay adapter of
 * the filter port, so the diagnostic scripts send what the run sent.
 */

/** Where a reconstructed value came from. */
export const SOURCES = {
  config: 'current config',
  project: 'current project',
  criteria: "the selection's criteria",
  digestMeta: 'digest meta',
  runStats: 'run stats',
  runStatsStart: 'run stats (the run never finished; its start)',
  runStatsWindow: 'run stats lookbackHours',
  runStatsLookback: 'run stats and current project lookbackHours',
  caller: 'caller',
  settingsOrConfig: 'Settings override or config.yaml',
} as const;

export type ProvenanceSource = (typeof SOURCES)[keyof typeof SOURCES];

export interface Provenance {
  field: string;
  value: unknown;
  source: ProvenanceSource;
}

export interface Replay {
  input: WriterInput;
  /** Every value not taken from the run's own stored data, with where it came from. */
  provenance: Provenance[];
}

/** The filter port that answers from the verdicts of an analysis of the selection, keep or drop. */
export function replayFilterPort(selectionId: Id, analysisId: Id): FilterPort {
  return async (inputs) => {
    const stored = new Map(db.listPosts(selectionId, { analysisId }).map((p) => [postKey(p), p.llm]));
    const verdicts = new Map();
    for (const input of inputs) {
      const verdict = stored.get(input.key);
      if (verdict) verdicts.set(input.key, verdict);
    }
    return { verdicts, calls: 0, usage: NO_USAGE };
  };
}

export async function replayWriterInput(runId: string, options: { effort?: ReasoningEffort } = {}): Promise<Replay> {
  const run = db.getRun(runId);
  if (!run) throw new Error(`Run ${runId} not found.`);
  const project = db.getProject(run.projectId);
  if (!project) throw new Error(`The project of run ${runId} no longer exists.`);
  const collectionId = db.collectionOfRun(runId);
  const selectionId = db.selectionOfRun(runId);
  const survivors = db.listPosts(selectionId, { stage: 'jev' });
  if (survivors.length === 0) throw new Error(NO_SURVIVORS_MESSAGE);

  const cfg = getConfig();
  const settings = corpusSettings(cfg, run.stats.llmFilterUsed ? 'always' : 'never');
  const provenance: Provenance[] = [
    { field: 'filterStage', value: settings.filterStage, source: SOURCES.runStats },
    {
      field: 'selection settings',
      value: {
        autoSkipFilterMaxChars: settings.autoSkipFilterMaxChars,
        maxItemsForWriter: settings.maxItemsForWriter,
        writerMaxInputChars: settings.writerMaxInputChars,
        writerPostChars: settings.writerPostChars,
      },
      source: SOURCES.config,
    },
  ];

  const selected = await selectDigestCorpus(
    { posts: survivors, channels: db.listChannels(collectionId), settings },
    {
      filter: replayFilterPort(selectionId, db.analysisOfRun(runId)),
      reporter: { filterStarted() {}, event() {}, onBatch() {}, onBatchError() {} },
    },
  );

  const digest = run.digestId ? db.getDigest(run.digestId) : null;
  let projectName: string;
  let windowFrom: string;
  let windowTo: string;
  if (digest) {
    ({ projectName, windowFrom, windowTo } = digest.meta);
    provenance.push(
      { field: 'projectName', value: projectName, source: SOURCES.digestMeta },
      { field: 'windowFrom', value: windowFrom, source: SOURCES.digestMeta },
      { field: 'windowTo', value: windowTo, source: SOURCES.digestMeta },
    );
  } else {
    projectName = project.name;
    const start = new Date(run.stats.startedAt).getTime() - (run.stats.lookbackHours ?? project.settings.lookbackHours) * 3600_000;
    windowFrom = formatUtc(new Date(Math.floor(start / 1000) * 1000));
    windowTo = formatUtc(new Date(run.stats.finishedAt ?? run.stats.startedAt));
    provenance.push(
      { field: 'projectName', value: projectName, source: SOURCES.project },
      { field: 'windowFrom', value: windowFrom, source: run.stats.lookbackHours !== undefined ? SOURCES.runStatsWindow : SOURCES.runStatsLookback },
      { field: 'windowTo', value: windowTo, source: run.stats.finishedAt ? SOURCES.runStats : SOURCES.runStatsStart },
    );
  }

  const language = project.settings.language || cfg.digest.language;
  const reasoningEffort = options.effort ?? project.settings.reasoningEffort;
  const effortSource = options.effort ? SOURCES.caller : project.settings.reasoningEffort ? SOURCES.project : SOURCES.settingsOrConfig;
  // Only a digest written from a selection had criteria of its own; a run's were the project's.
  const criteria = run.kind === 'digest' ? db.selectionSnapshot(selectionId)?.criteria : undefined;
  const topicStatement = valueOf(criteria?.topicStatement);
  const coverage = valueOf(criteria?.coverage);
  const named = { name: projectName, brief: project.brief };
  const own = topicForProject(named);
  const input = buildWriterInput({
    project: named,
    fields: { ...own, topicStatement: topicStatement ?? own.topicStatement, coverage: coverage ?? own.coverage },
    reasoningEffort,
    language,
    windowFrom,
    windowTo,
    channels: selected.channels,
    posts: selected.selection,
  });
  provenance.push(
    { field: 'topic', value: input.topic, source: topicStatement === undefined ? SOURCES.project : SOURCES.criteria },
    { field: 'coverage', value: input.coverage, source: coverage === undefined ? SOURCES.project : SOURCES.criteria },
    { field: 'sections', value: input.sections, source: SOURCES.project },
    { field: 'sourceNote', value: input.sourceNote, source: SOURCES.project },
    {
      field: 'language',
      value: language,
      source: project.settings.language ? SOURCES.project : SOURCES.config,
    },
    {
      field: 'reasoningEffort',
      value: effectiveEffort(reasoningEffort),
      source: effortSource,
    },
  );

  return {
    input,
    provenance,
  };
}
