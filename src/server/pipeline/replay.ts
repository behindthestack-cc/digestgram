import { getConfig } from '../config.js';
import * as db from '../db.js';
import type { ReasoningEffort } from '../../shared/types.js';
import { NO_SURVIVORS_MESSAGE, selectDigestCorpus, type FilterPort } from './digestCorpus.js';
import { topicForProject } from './jev.js';
import type { WriterInput } from './writer.js';

/**
 * Replay of a stored run: rebuild the writer input the run sent, from what the run stored
 * plus the current project and config. The same selection runs behind a replay adapter of
 * the filter port, so the diagnostic scripts send what the run sent.
 */

export interface Provenance {
  field: string;
  value: unknown;
  source: string;
}

export interface Replay {
  input: WriterInput;
  /** Every value not taken from the run's own stored data, with where it came from. */
  provenance: Provenance[];
}

const CONFIG = 'current config';
const PROJECT = 'current project';

const utc = (d: Date) => d.toISOString().slice(0, 16).replace('T', ' ') + ' UTC';

/** The filter port that answers from the verdicts stored for the run. */
function replayFilterPort(runId: string): FilterPort {
  return async (inputs) => {
    const stored = new Map(db.listPosts(runId, { stage: 'llm', limit: 5000 }).map((p) => [`${p.channelTgId}:${p.msgId}`, p.llm]));
    const verdicts = new Map();
    for (const input of inputs) {
      const verdict = stored.get(input.key);
      if (verdict) verdicts.set(input.key, verdict);
    }
    return { verdicts, calls: 0, usage: { inputTokens: 0, outputTokens: 0, costUsd: 0 } };
  };
}

export async function replayWriterInput(runId: string, options: { effort?: ReasoningEffort } = {}): Promise<Replay> {
  const run = db.getRun(runId);
  if (!run) throw new Error(`Run ${runId} not found.`);
  const project = db.getProject(run.projectId);
  if (!project) throw new Error(`The project of run ${runId} no longer exists.`);
  const survivors = db.listPosts(runId, { stage: 'jev', limit: 5000 });
  if (survivors.length === 0) throw new Error(NO_SURVIVORS_MESSAGE);

  const cfg = getConfig();
  const settings = { ...cfg.llm, ...cfg.digest };
  const filterStage = run.stats.llmFilterUsed ? 'always' : 'never';
  const provenance: Provenance[] = [
    { field: 'filterStage', value: filterStage, source: 'run stats' },
    {
      field: 'selection settings',
      value: {
        autoSkipFilterMaxChars: settings.autoSkipFilterMaxChars,
        maxItemsForWriter: settings.maxItemsForWriter,
        writerMaxInputChars: settings.writerMaxInputChars,
        writerPostChars: settings.writerPostChars,
      },
      source: CONFIG,
    },
  ];

  const selected = await selectDigestCorpus(
    { posts: survivors, channels: db.listChannels(runId), settings: { ...settings, filterStage } },
    {
      filter: replayFilterPort(runId),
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
      { field: 'projectName', value: projectName, source: 'digest meta' },
      { field: 'windowFrom', value: windowFrom, source: 'digest meta' },
      { field: 'windowTo', value: windowTo, source: 'digest meta' },
    );
  } else {
    projectName = project.name;
    const start = new Date(run.stats.startedAt).getTime() - project.settings.lookbackHours * 3600_000;
    windowFrom = utc(new Date(Math.floor(start / 1000) * 1000));
    windowTo = utc(new Date(run.stats.finishedAt ?? run.stats.startedAt));
    provenance.push(
      { field: 'projectName', value: projectName, source: PROJECT },
      { field: 'windowFrom', value: windowFrom, source: 'run stats and current project lookbackHours' },
      { field: 'windowTo', value: windowTo, source: run.stats.finishedAt ? 'run stats' : 'run stats (the run never finished; its start)' },
    );
  }

  const topic = topicForProject(project);
  const language = project.settings.language || cfg.digest.language;
  const reasoningEffort = options.effort ?? project.settings.reasoningEffort;
  provenance.push(
    { field: 'description', value: project.brief.description, source: PROJECT },
    { field: 'topic', value: topic.topic, source: PROJECT },
    { field: 'exclusions', value: topic.exclusions, source: PROJECT },
    {
      field: 'language',
      value: language,
      source: project.settings.language ? PROJECT : CONFIG,
    },
    {
      field: 'reasoningEffort',
      value: reasoningEffort ?? null,
      source: options.effort ? 'caller' : PROJECT,
    },
  );

  return {
    input: {
      reasoningEffort,
      projectName,
      description: project.brief.description,
      topic: topic.topic,
      exclusions: topic.exclusions,
      language,
      windowFrom,
      windowTo,
      channels: selected.channels,
      posts: selected.selection,
    },
    provenance,
  };
}
