import { effectiveEffort, globalEffort } from '../appSettings.js';
import type { AppConfig } from '../config.js';
import * as db from '../db.js';
import { recorded, reconstructed, type AnalysisSnapshot, type Value } from '../snapshot.js';
import { paidUsage } from '../usage.js';
import { appVersion } from '../version.js';
import { errorMessage, formatUtc } from '../util.js';
import { valueOf } from '../../shared/snapshotValue.js';
import { isWithoutAnswer } from '../../shared/verdicts.js';
import type { Id, PostRecord, Project, ReasoningEffort } from '../../shared/types.js';
import { topicForProject, type BriefFields } from './brief.js';
import {
  FILTER_INPUT_CAP,
  MECHANICAL_GIST_CHARS,
  POST_OVERHEAD_CHARS,
  corpusSettings,
  noSurvivorsMessage,
  postKey,
  selectDigestCorpus,
} from './digestCorpus.js';
import { FILTER_POST_CHARS, FILTER_TEMPERATURE, filterWithLlm } from './llmFilter.js';
import { WRITER_MAX_CHANNELS, buildWriterInput, resolveLanguage, sectionIdsOrDefault, writeDigest } from './writer.js';
import { proofreadDigest } from './proofread.js';
import { renderDigestHtml, type SourceInfo } from './renderer.js';
import { INTERRUPTED_MESSAGE, type RunLedger } from './runLedger.js';

/**
 * The last part of a run: from a selection's surviving posts to a stored digest. "Run now" and the
 * job that writes a digest from any selection both go through here.
 */

/**
 * The number of what the code itself adds to the requests of a digest: the texts of the filter
 * model, the writer and the proofreader, and the rule that ranks the posts. The snapshot keeps it.
 * Raise it when one of them changes; tests/digestWording.test.ts notices.
 */
export const DIGEST_WORDING = 1;

/** A criterion of a selection; absent when nobody knows it, and the project's is taken. */
export interface Criteria {
  topicStatement?: string;
  coverage?: string[];
  filterRules?: string[];
}

/** Everything that shapes a digest, read once before it is started. */
export interface DigestShape {
  project: Pick<Project, 'id' | 'name' | 'brief'>;
  cfg: AppConfig;
  brief: BriefFields;
  language: string;
  /**
   * The effort to give a model call. It is the project's own, or nothing so that the gateway takes
   * the app's setting, as a run always did; should that setting have changed since the digest was
   * started, the value read then.
   */
  effortForCall(): ReasoningEffort | null | undefined;
  sinceUnix: number;
  windowEnd: Date;
  /** The model that judged the posts; null when Jev was off or unknown. */
  jevModel: string | null;
  snapshot: AnalysisSnapshot;
}

export interface ShapeInput {
  project: Project;
  cfg: AppConfig;
  criteria: Criteria;
  /** The start of the window as the collection knows it. */
  since: Value<number>;
  /** When the collection's reading ended, or how to stand in for it. */
  windowEnd: { at: Date; value: Value<number> };
  jev: Value<string | null>;
}

export function shapeDigest({ project, cfg, criteria, since, windowEnd, jev }: ShapeInput): DigestShape {
  const own = topicForProject(project);
  const fromProject = (['topicStatement', 'coverage', 'filterRules'] as const).filter((k) => criteria[k] === undefined);
  const brief: BriefFields = {
    ...own,
    topicStatement: criteria.topicStatement ?? own.topicStatement,
    coverage: criteria.coverage ?? own.coverage,
    filterRules: criteria.filterRules ?? own.filterRules,
  };
  const settings = project.settings;
  const language = settings.language || cfg.digest.language;
  const reasoningEffort = effectiveEffort(settings.reasoningEffort);
  // Without a known start, the window is the project's lookback before the end.
  const sinceUnix = valueOf(since) ?? unixSeconds(windowEnd.at) - settings.lookbackHours * 3600;
  const start =
    since.origin === 'unknown' ? reconstructed(sinceUnix, "the project's lookback before the end of the window") : since;
  const limits = corpusSettings(cfg);
  const snapshot: AnalysisSnapshot = {
    version: 2,
    projectName: recorded(project.name),
    topicStatement: recorded(brief.topicStatement),
    coverage: recorded(brief.coverage),
    filterRules: recorded(brief.filterRules),
    criteriaFromProject: recorded(fromProject),
    sections: recorded(brief.sections),
    sourceNote: recorded(brief.sourceNote),
    language: recorded(language),
    reasoningEffort: recorded(reasoningEffort),
    window: { sinceUnix: start, untilUnix: windowEnd.value },
    models: {
      writer: recorded(cfg.llm.writerModel),
      filter: recorded(cfg.llm.filterModel),
      proofread: recorded(cfg.llm.proofread ? cfg.llm.proofreadModel || cfg.llm.filterModel : null),
      jev,
    },
    proofreading: recorded(cfg.llm.proofread),
    wording: recorded(DIGEST_WORDING),
    limits: {
      filterStage: recorded(limits.filterStage),
      autoSkipFilterMaxChars: recorded(limits.autoSkipFilterMaxChars),
      filterInputCap: recorded(FILTER_INPUT_CAP),
      filterBatchPosts: recorded(cfg.llm.filterBatchPosts),
      filterPostChars: recorded(FILTER_POST_CHARS),
      filterTemperature: recorded(FILTER_TEMPERATURE),
      writerMaxInputChars: recorded(limits.writerMaxInputChars),
      postOverheadChars: recorded(POST_OVERHEAD_CHARS),
      mechanicalGistChars: recorded(MECHANICAL_GIST_CHARS),
      maxItemsForWriter: recorded(limits.maxItemsForWriter),
      writerPostChars: recorded(limits.writerPostChars),
      writerMaxChannels: recorded(WRITER_MAX_CHANNELS),
      writerMaxTokens: recorded(cfg.llm.writerMaxTokens),
      temperature: recorded(cfg.llm.temperature),
      sectionIds: recorded(sectionIdsOrDefault(cfg.digest.sections)),
    },
  };
  return {
    project,
    cfg,
    brief,
    language,
    effortForCall: () => settings.reasoningEffort ?? (globalEffort() === reasoningEffort ? undefined : reasoningEffort),
    sinceUnix,
    windowEnd: windowEnd.at,
    jevModel: valueOf(jev) ?? null,
    snapshot,
  };
}

const unixSeconds = (d: Date): number => Math.floor(d.getTime() / 1000);

/**
 * When a digest of this collection ends its window: the moment the reading ended, which every
 * digest of it shares. Where the collection doesn't know it, the snapshot says what stands in.
 */
export function windowEndOf(collectionId: Id): ShapeInput['windowEnd'] {
  const stored = db.readEndedOf(collectionId);
  if (stored.origin === 'recorded') {
    const at = new Date(stored.recorded);
    return { at, value: recorded(unixSeconds(at)) };
  }
  const guess = (time: string | number | Date, from: string) => {
    const at = new Date(time);
    return { at, value: reconstructed(unixSeconds(at), from) };
  };
  if (stored.origin === 'reconstructed') return guess(stored.reconstructed, stored.from);
  const finished = db.walkFinishedAt(collectionId);
  if (finished) return guess(finished, 'the end of the run that read the collection');
  // The next start of the server writes that message, however long after the walk stopped.
  const lastEvent = db.lastWalkEventAt(collectionId, INTERRUPTED_MESSAGE);
  if (lastEvent !== null) return guess(lastEvent, 'the last event of the run that read the collection');
  return guess(new Date(), 'the time this digest was started');
}

export interface DigestJob {
  runId: Id;
  collectionId: Id;
  selectionId: Id;
  shape: DigestShape;
  ledger: RunLedger;
  /** Asked until the writer starts; "Run now" doesn't pass it, as a run ignores a cancel after its walk. */
  cancelled?: () => boolean;
}

/** Writes and stores the digest; returns its id, or null when it was cancelled. Throws when it fails. */
export async function writeDigestFrom({ runId, collectionId, selectionId, shape, ledger, cancelled }: DigestJob): Promise<Id | null> {
  const { cfg, brief, project } = shape;
  const stats = ledger.stats;
  /** A failed call whose model answered was still paid for. */
  const chargeFailedCall = (err: unknown) => {
    const paid = paidUsage(err);
    if (paid) ledger.chargeChat(1, paid);
  };

  // ---------------------------------------------------------- corpus
  const survivors: PostRecord[] = db.listPosts(selectionId, { stage: 'jev' });
  if (survivors.length === 0) {
    throw new Error(noSurvivorsMessage(db.listPosts(selectionId).filter((p) => isWithoutAnswer(p.jev?.reason)).length));
  }
  if (cancelled?.()) return null;

  // ---------------------------------------------------------- digest corpus
  const selected = await selectDigestCorpus(
    { posts: survivors, channels: db.listChannels(collectionId), settings: corpusSettings(cfg) },
    {
      filter: (inputs, callbacks) => filterWithLlm(inputs, brief, { reasoningEffort: shape.effortForCall(), ...callbacks }),
      reporter: {
        filterStarted: () => ledger.phase('llm_filter'),
        event: (level, message, data) => ledger.event('llm', level, message, data),
        onBatch: ({ batch, total, kept }) =>
          ledger.event('llm', 'info', `Filter batch ${batch}/${total}: ${kept} kept`, { batch, total, kept }),
        onBatchError: ({ batch, total, error }) =>
          ledger.event('llm', 'warn', `Filter batch ${batch}/${total} failed: ${error}`, { batch, total }),
      },
    },
  );
  if (selected.filterUsed) {
    ledger.chargeChat(selected.calls, selected.usage);
    // The verdicts belong to the analysis, so it begins here; storing the digest finishes it.
    const analysisId = db.createRunAnalysis(runId, shape.snapshot);
    for (const { channelTgId, msgId, verdict } of selected.verdicts) {
      db.setLlmVerdict(analysisId, channelTgId, msgId, verdict);
    }
  }
  ledger.digestCorpusSelected(selected.corpus.length, { filterModelRan: selected.filterUsed });
  if (selected.filterUsed) ledger.checkpoint();
  if (cancelled?.()) return null;

  // ---------------------------------------------------------- writer
  ledger.phase('write');
  const { selection: writerPosts, channels } = selected;

  const windowFrom = new Date(shape.sinceUnix * 1000);
  const writerInput = buildWriterInput({
    project,
    fields: brief,
    reasoningEffort: shape.effortForCall(),
    language: shape.language,
    windowFrom: formatUtc(windowFrom),
    windowTo: formatUtc(shape.windowEnd),
    channels,
    posts: writerPosts,
  });
  const written = await writeDigest(writerInput).catch((err: unknown) => {
    chargeFailedCall(err);
    throw err;
  });
  ledger.chargeChat(1, written.usage);
  ledger.writerSelection(writerPosts.length);
  ledger.event('llm', 'success', `Digest written by ${written.model}${written.repaired ? ' (after one repair round)' : ''}`, {
    model: written.model,
    posts: writerPosts.length,
    costUsd: written.usage.costUsd,
  });
  ledger.checkpoint();

  // ---------------------------------------------------------- proofread
  let doc = written.doc;
  if (cfg.llm.proofread) {
    ledger.phase('proofread');
    try {
      const proofread = await proofreadDigest(doc, { language: resolveLanguage(writerInput), reasoningEffort: shape.effortForCall() });
      doc = proofread.doc;
      ledger.chargeChat(1, proofread.usage);
      ledger.event('llm', 'success', `Digest proofread by ${proofread.model}`, {
        model: proofread.model,
        costUsd: proofread.usage.costUsd,
      });
    } catch (err) {
      chargeFailedCall(err);
      ledger.event('llm', 'warn', `Proofreading failed, the digest keeps the writer's wording: ${errorMessage(err)}`);
    }
    ledger.checkpoint();
  } else {
    ledger.event('phase', 'info', 'Proofreading skipped (llm.proofread is off)', { phase: 'proofread', skipped: true });
  }

  // ---------------------------------------------------------- render + store
  ledger.phase('render');
  const sources = new Map<string, SourceInfo>();
  for (const post of db.listPosts(selectionId)) {
    sources.set(postKey(post), {
      url: post.url,
      channel: post.channelTitle ?? post.channelTgId,
      username: post.channelUsername ?? null,
      date: post.date,
      views: post.views,
      text: post.text,
    });
  }

  const meta = {
    projectName: project.name,
    topicStatement: brief.topicStatement,
    windowFrom: formatUtc(windowFrom),
    windowTo: formatUtc(shape.windowEnd),
    channelsCount: stats.funnel.channelsFetched,
    postsConsidered: stats.funnel.postsFetched,
    postsInDigest: writerPosts.length,
    models: {
      writer: written.model,
      filter: stats.llmFilterUsed ? cfg.llm.filterModel : null,
      jev: shape.jevModel,
    },
    costUsd: stats.cost.totalUsd,
    generatedAt: formatUtc(new Date()),
    depth: stats.depthReached,
    appVersion: appVersion(),
  };

  const html = renderDigestHtml({ doc, meta, sources });
  const digest = db.createDigest({
    projectId: project.id,
    runId,
    snapshot: shape.snapshot,
    title: doc.title,
    subtitle: doc.subtitle,
    summary: doc.summary,
    html,
    doc,
    meta,
  });
  return digest.id;
}
