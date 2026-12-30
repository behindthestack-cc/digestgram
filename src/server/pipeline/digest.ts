import { effectiveEffort, readerEffort, globalEffort } from '../appSettings.js';
import { getConfig, type AppConfig } from '../config.js';
import * as db from '../db.js';
import { recorded, reconstructed, temperatureSent, type DigestSnapshot, type Value } from '../snapshot.js';
import { paidUsage } from '../usage.js';
import { appVersion } from '../version.js';
import { errorMessage, formatUtc, readersAtOnce } from '../util.js';
import { stopsAll } from '../failureWords.js';
import { citedKeys } from '../db/cited.js';
import { inTransaction } from '../db/parts.js';
import { jevGaveNoAnswer, survivingPostIds } from '../db/selectionPosts.js';
import { inTurns, slices, type Turns } from '../readers/turns.js';
import { valueOf } from '../../shared/snapshotValue.js';
import { effortSent, modelName, onSubscription, spentOf, tokensOf } from '../../shared/subscription.js';
import type { Id, LlmVerdict, PostRecord, Project, ReasoningEffort, RunStats } from '../../shared/types.js';
import { topicForProject, type BriefFields } from '../filter/brief.js';
import { digestModels, hasOwnRoom, inputBudget, writerRoom, type DigestModels } from './digestLimits.js';
import { mostOutputOf } from '../models/mostOutput.js';
import { DIGEST_WRITER_INSTRUCTIONS, ownInstructions } from './digestPrompt.js';
import { DEFAULT_LENGTH, type DigestLength } from '../../shared/digestLength.js';
import {
  FULL_SHARE,
  GIST_CHARS,
  MECHANICAL_GIST_CHARS,
  noSurvivorsMessage,
  postKey,
  selectWriterPosts,
} from './digestCorpus.js';
import { digestOriginRecord } from './digestOrigins.js';
import { DIGEST_INSTRUCTIONS, DIGEST_PART_POSTS, digestParts, digestReaderTask, verdictOf } from './digestTask.js';
import { readParts, TOO_MANY_REQUESTS } from '../readers/read.js';
import { readerPosts } from '../readers/split.js';
import { countWords } from '../../shared/words.js';
import { WRITER_MAX_CHANNELS, buildWriterInput, resolveLanguage, sectionIdsOrDefault, writeDigest } from './writer.js';
import { quotesLine } from './quotes.js';
import { proofreadDigest } from './proofread.js';
import { renderDigestHtml } from './renderer.js';
import { sourcesOf } from './sources.js';
import { heldAtStop } from '../stop.js';
import { INTERRUPTED_MESSAGE, type RunStatsView, type RunLedger } from '../runs.js';

/**
 * The last part of a run: from a selection's surviving posts to a stored digest. "Run now" and the
 * job that writes a digest from any selection both go through here.
 */

/** The temperature of the readers of a digest. */
export const READER_TEMPERATURE = 0.1;

/**
 * The number of what the code itself adds to the requests of a digest: the texts of the readers,
 * the writer and the proofreader, and the rules that rank and choose the posts. The snapshot keeps it.
 * Raise it when one of them changes; tests/digestWording.test.ts notices.
 */
export const DIGEST_WORDING = 4;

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
  length: DigestLength;
  /** The project's own instructions for the writer; null for the app's. */
  writerInstructions: string | null;
  /** The writer's budget of posts in characters, and the tokens it may answer in. */
  writerMaxInputChars: number;
  writerMaxTokens: number;
  /** The most tokens the writer's model writes, where the list of models says it. */
  modelMaxOutput?: number;
  /** The model that judged the posts; null when Jev was off or unknown. */
  jevModel: string | null;
  models: DigestModels;
  snapshot: DigestSnapshot;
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
  length: DigestLength;
  /** The most tokens the writer's model writes, where the list of models says it. */
  modelMaxOutput?: number;
  /** Those that an earlier digest recorded; else those the config and the switch say. */
  models?: DigestModels;
}

export function shapeDigest({ project, cfg, criteria, since, windowEnd, jev, length, modelMaxOutput, models = digestModels(cfg) }: ShapeInput): DigestShape {
  const own = topicForProject(project);
  const fromProject = (['topicStatement', 'coverage', 'filterRules'] as const).filter((k) => criteria[k] === undefined);
  const brief: BriefFields = {
    ...own,
    topicStatement: criteria.topicStatement ?? own.topicStatement,
    coverage: criteria.coverage ?? own.coverage,
    filterRules: criteria.filterRules ?? own.filterRules,
  };
  const settings = project.settings;
  const writerInstructions = ownInstructions(settings.digestInstructions);
  const writerMaxInputChars = inputBudget(cfg, length);
  const writerMaxTokens = writerRoom(cfg, length, modelMaxOutput);
  const language = settings.language || cfg.digest.language;
  const reasoningEffort = effectiveEffort(settings.reasoningEffort);
  // Without a known start, the window is the project's lookback before the end.
  const sinceUnix = valueOf(since) ?? unixSeconds(windowEnd.at) - settings.lookbackHours * 3600;
  const start =
    since.origin === 'unknown' ? reconstructed(sinceUnix, "the project's lookback before the end of the window") : since;
  const snapshot: DigestSnapshot = {
    version: 3,
    kind: 'digest',
    projectName: recorded(project.name),
    topicStatement: recorded(brief.topicStatement),
    coverage: recorded(brief.coverage),
    filterRules: recorded(brief.filterRules),
    criteriaFromProject: recorded(fromProject),
    sections: recorded(brief.sections),
    sourceNote: recorded(brief.sourceNote),
    language: recorded(language),
    reasoningEffort: recorded(effortSent(models.writer, reasoningEffort)),
    readerReasoningEffort: recorded(effortSent(models.reader, readerEffort())),
    window: { sinceUnix: start, untilUnix: windowEnd.value },
    instructions: recorded(DIGEST_INSTRUCTIONS),
    length: recorded(length),
    writerInstructions: recorded(writerInstructions ?? DIGEST_WRITER_INSTRUCTIONS),
    ownInstructions: recorded(writerInstructions !== null),
    models: {
      writer: recorded(models.writer),
      reader: recorded(models.reader),
      proofread: recorded(cfg.llm.proofread ? models.proofread : null),
      jev,
    },
    proofreading: recorded(cfg.llm.proofread),
    wording: recorded(DIGEST_WORDING),
    quotesChecked: recorded(true),
    limits: {
      partChars: recorded(cfg.analysis.partChars),
      partPosts: recorded(DIGEST_PART_POSTS),
      readerTemperature: temperatureSent(models.reader, READER_TEMPERATURE),
      writerMaxInputChars: recorded(writerMaxInputChars),
      fullShare: recorded(FULL_SHARE),
      gistChars: recorded(GIST_CHARS),
      mechanicalGistChars: recorded(MECHANICAL_GIST_CHARS),
      writerMaxChannels: recorded(WRITER_MAX_CHANNELS),
      writerMaxTokens: recorded(writerMaxTokens),
      temperature: temperatureSent(models.writer, cfg.llm.temperature),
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
    length,
    writerInstructions,
    writerMaxInputChars,
    writerMaxTokens,
    modelMaxOutput,
    jevModel: valueOf(jev) ?? null,
    models,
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

/** The closing sentence of a run that ends with a digest. */
export const digestReady = ({ funnel }: RunStatsView): string => `Digest ready (${funnel.postsInDigest} posts from ${funnel.channelsFetched} channels)`;

export interface DigestJob {
  /** Starts the check beside the digest (#148). */
  startCheck(runId: Id, selectionId: Id): void;
  runId: Id;
  collectionId: Id;
  selectionId: Id;
  shape: DigestShape;
  ledger: RunLedger;
  /** Asked until the writer starts. */
  cancelled?: () => boolean;
  /** What readers said of posts in an attempt that didn't get to its end (#161): they aren't read again. */
  known?: Map<number, LlmVerdict>;
}

const markStopped = (stats: RunStats): void => void (stats.stopped = true);

function* survivingPosts(selectionId: Id): Turns<PostRecord[]> {
  const ids = survivingPostIds(selectionId);
  yield;
  return yield* slices(ids, (slice) => db.listPosts(selectionId, { ids: slice }));
}

/** The surviving posts as `listPosts` gives them, read in turns: a large selection has many. */
export const survivorsOf = (selectionId: Id): Promise<PostRecord[]> => inTurns(survivingPosts(selectionId));

/** Writes and stores the digest; returns its id, or null when it was cancelled. Throws when it fails. */
export async function writeDigestFrom({ runId, collectionId, selectionId, shape, ledger, cancelled, known, startCheck }: DigestJob): Promise<Id | null> {
  // Beside the digest (#148): it is never waited for and changes nothing of it.
  startCheck(runId, selectionId);
  const { cfg, brief, project } = shape;
  const stats = ledger.stats;
  /** A failed call whose model answered was still paid for. */
  const chargeFailedCall = (err: unknown) => {
    const paid = paidUsage(err);
    if (paid) ledger.chargeChat(1, paid);
  };

  // ---------------------------------------------------------- corpus
  const survivors = await survivorsOf(selectionId);
  if (survivors.length === 0) {
    throw new Error(noSurvivorsMessage(jevGaveNoAnswer(selectionId)));
  }
  if (cancelled?.()) return null;

  // ---------------------------------------------------------- readers
  const read = await readSelection({ runId, shape, survivors, ledger, cancelled, known });
  if (read === null) return null;

  // ---------------------------------------------------------- writer
  ledger.phase('write');
  const selected = selectWriterPosts({ posts: read, channels: db.listChannels(collectionId), maxInputChars: shape.writerMaxInputChars });
  const { full: writerPosts, gists } = selected;

  const windowFrom = new Date(shape.sinceUnix * 1000);
  const writerInput = buildWriterInput({
    project,
    fields: brief,
    reasoningEffort: shape.effortForCall(),
    language: shape.language,
    windowFrom: formatUtc(windowFrom),
    windowTo: formatUtc(shape.windowEnd),
    channels: selected.channels,
    posts: writerPosts,
    gists,
    length: shape.length,
    instructions: shape.writerInstructions,
    // Without it the request takes the room of the config, which can be another than a refresh repeats.
    maxTokens: hasOwnRoom(shape.length) || cfg.llm.writerMaxTokens !== getConfig().llm.writerMaxTokens ? shape.writerMaxTokens : undefined,
    modelMaxOutput: shape.modelMaxOutput,
    sectionIds: cfg.digest.sections,
  });
  // The models of `shape`, which its snapshot names: a refresh has those of the digest it repeats.
  const written = await writeDigest(writerInput, { model: shape.models.writer, temperature: cfg.llm.temperature }).catch((err: unknown) => {
    chargeFailedCall(err);
    // What the readers said is kept, and the digest can be continued.
    if (stopsAll(err)) ledger.count(markStopped);
    throw err;
  });
  ledger.chargeChat(1, written.usage);
  ledger.count((stats) => {
    if (shape.length && shape.length !== DEFAULT_LENGTH) stats.digestLength = shape.length;
    stats.funnel.postsInDigest = writerPosts.length + gists.length;
    stats.funnel.postsInFull = writerPosts.length;
    stats.funnel.postsAsGist = gists.length;
  });
  ledger.event('llm', 'success', `Digest written by ${modelName(written.model)}${written.repaired ? ' (after one repair round)' : ''}`, {
    model: written.model,
    posts: writerPosts.length,
    gists: gists.length,
    ...spentOf(written.usage),
  });
  const quotes = written.quotes && quotesLine(written.quotes);
  if (quotes) ledger.event('llm', 'info', quotes);
  if (written.leftOut) ledger.event('llm', 'info', `Left out for want of a sentence of its own: ${written.leftOut.join('; ')}.`);
  ledger.checkpoint();

  // ---------------------------------------------------------- proofread
  let doc = written.doc;
  if (cfg.llm.proofread) {
    ledger.phase('proofread');
    const model = shape.models.proofread;
    try {
      const proofread = await proofreadDigest(doc, {
        model,
        language: resolveLanguage(writerInput),
        reasoningEffort: shape.effortForCall(),
        // The room of the length, which its own model may not have.
        maxTokens: writerInput.maxTokens,
        modelMaxOutput: await mostOutputOf(model),
      });
      doc = proofread.doc;
      ledger.chargeChat(1, proofread.usage);
      ledger.event('llm', 'success', `Digest proofread by ${modelName(proofread.model)}`, {
        model: proofread.model,
        ...spentOf(proofread.usage),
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
  // Only the posts it cites have links, and reading all of them would hold the server.
  const sources = sourcesOf(selectionId, [...citedKeys(doc).keys]);

  const meta = {
    projectName: project.name,
    topicStatement: brief.topicStatement,
    windowFrom: formatUtc(windowFrom),
    windowTo: formatUtc(shape.windowEnd),
    channelsCount: stats.funnel.channelsFetched,
    postsConsidered: stats.funnel.postsFetched,
    postsInDigest: writerPosts.length + gists.length,
    models: {
      writer: written.model,
      filter: null,
      reader: valueOf(shape.snapshot.models.reader) ?? '',
      jev: shape.jevModel,
    },
    ...(stats.reading?.note ? { note: stats.reading.note } : {}),
    ...digestOriginRecord(selectionId, survivors, { read: read.map(postKey), full: writerPosts.map((p) => p.key), gists: gists.map((g) => g.key) }, doc),
    ...(shape.length !== DEFAULT_LENGTH ? { length: shape.length } : {}),
    costUsd: stats.cost.totalUsd,
    ...tokensOf(stats.cost),
    generatedAt: formatUtc(new Date()),
    depth: stats.depthReached,
    appVersion: appVersion(),
  };

  const html = renderDigestHtml({ doc, meta, sources, language: shape.language });
  await heldAtStop(); // storing the digest marks its analysis as finished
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

interface ReadSelection {
  runId: Id;
  shape: DigestShape;
  survivors: PostRecord[];
  ledger: RunLedger;
  cancelled?: () => boolean;
  known?: Map<number, LlmVerdict>;
}

/** A reader's model, and where another one is chosen. */
function whereChosen(model: string): string {
  const claude = onSubscription(model);
  return claude ? `${claude.name}, in Settings` : `${model}, llm.readerModel in config.yaml`;
}

/** Why posts weren't read by a reader: the parts that failed and the posts the answers left out. */
function whyUnread(parts: number, failures: string[], leftOut: number, gaveUp?: string): string {
  return [
    ...(failures.length ? [`${failures.length} of ${countWords(parts, 'part', 'parts')} failed (${(gaveUp ?? failures[0]!).replace(/\.$/, '')})`] : []),
    // A reason alone speaks of all the unread posts; after a failed part it counts its own.
    ...(leftOut > 0 ? [failures.length ? `the answers left out ${leftOut} more` : `the answers left ${leftOut === 1 ? 'it' : 'them'} out`] : []),
  ].join('; ');
}

function unreadNote(unread: number, why: string): string {
  return (
    `${countWords(unread, 'post was', 'posts were')} not read by a reader: ${why}. ` +
    `${unread === 1 ? 'It went on with its' : 'They went on with their'} first words as the gist and a middle importance.`
  );
}

/**
 * Every surviving post read by the readers, each with what they said of it. A post that they said
 * nothing of, or whose part failed, goes on with its first words. Null when cancelled. Throws when the
 * key or the credit is refused, and when no post was read though the writer can't get them all in full:
 * the readers were to say which ones it gets.
 */
async function readSelection({ runId, shape, survivors, ledger, cancelled, known }: ReadSelection): Promise<PostRecord[] | null> {
  const task = digestReaderTask(shape.snapshot);
  const byId = new Map(survivors.map((p) => [p.id!, p]));
  const verdicts = new Map<number, LlmVerdict>([...(known ?? [])].filter(([id]) => byId.has(id)));
  const parts = digestParts(shape.snapshot, readerPosts(survivors.filter((p) => !verdicts.has(p.id!))));
  const failures: string[] = [];
  let leftOut = 0;

  const analysisId = inTransaction(() => {
    const id = db.createRunAnalysis(runId, shape.snapshot);
    db.planParts(id, parts.map((p) => p.length));
    for (const [postId, verdict] of verdicts) db.setLlmVerdict(id, byId.get(postId)!.channelTgId, byId.get(postId)!.msgId, verdict);
    return id;
  });
  ledger.count((stats) => {
    stats.models.reader = task.model;
    stats.reading = { posts: survivors.length, postsRead: 0, parts: parts.length, partsFailed: 0, findings: 0 };
    stats.funnel.postsAfterLlm = survivors.length;
  });
  // A digest has no findings.
  const countPart = (posts: number, failed: number) =>
    ledger.count((stats) => {
      const reading = stats.reading!;
      reading.postsRead += posts;
      reading.partsFailed += failed;
    });
  if (verdicts.size > 0) countPart(verdicts.size, 0);
  ledger.phase('read');
  ledger.event('llm', 'info', `Reading ${countWords(survivors.length, 'post', 'posts')} in ${countWords(parts.length, 'part', 'parts')} with ${modelName(task.model)}`);
  ledger.checkpoint();

  const { stopped, gaveUp } = await readParts(parts, task, readersAtOnce(shape.cfg.llm.maxConcurrency), {
    waiting: () => ledger.event('llm', 'warn', TOO_MANY_REQUESTS),
    cancelled: () => cancelled?.() ?? false,
    charge: (usage) => ledger.chargeChat(1, usage),
    sentAgain: (number, why) => ledger.event('llm', 'warn', `Part ${number} of ${parts.length} is asked once more: ${why}`),
    cutOff(number, { from, to }, came, halved) {
      const whole = to - from === parts[number - 1]!.length;
      const what = `Part ${number} of ${parts.length}${whole ? '' : ` (${to - from === 1 ? `post ${to}` : `posts ${from + 1} to ${to}`} of it)`}`;
      const next = halved ? '; it is halved' : to - from === 1 ? '; it is asked once more with more room' : '';
      ledger.event(
        'llm',
        'warn',
        `${what} was cut off after ${came.chars.toLocaleString('en-US')} characters with ${countWords(came.begun, 'item', 'items')} begun${next}`,
      );
    },
    done(result, part) {
      const rows = new Map(result.rows.map((r) => [r.postId, r]));
      inTransaction(() => {
        db.savePartState(analysisId, result);
        for (const { postId } of part) {
          if (result.state === 'not_reached') continue;
          const post = byId.get(postId)!;
          const verdict = verdictOf(rows.get(postId), post.text);
          db.setLlmVerdict(analysisId, post.channelTgId, post.msgId, verdict);
          verdicts.set(postId, verdict);
        }
        countPart(rows.size, result.state === 'failed' ? 1 : 0);
        ledger.checkpoint();
      });
      if (result.state === 'read') {
        leftOut += part.length - rows.size;
        ledger.event('llm', 'info', `Part ${result.number} of ${parts.length}: ${countWords(rows.size, 'post', 'posts')} read`);
      } else if (result.state === 'failed') {
        failures.push(result.error!);
        ledger.event('llm', 'warn', `Part ${result.number} of ${parts.length} failed: ${result.error}`);
      }
    },
  });
  if (cancelled?.()) return null;
  // A refused key or no credit would fail the writer too: the job ends here, with that reason.
  if (stopped !== null) {
    ledger.count(markStopped);
    throw new Error(`Reading stopped: ${stopped}`);
  }
  if (gaveUp) ledger.event('llm', 'warn', gaveUp);

  const read = survivors.map((p) => ({ ...p, llm: verdicts.get(p.id!) ?? null }));
  const unread = survivors.length - ledger.stats.reading!.postsRead;
  if (unread > 0) {
    // Where the reading was given up, its reason says more than that of the first part that failed.
    const why = whyUnread(parts.length, failures, leftOut, gaveUp);
    const inFull = () => selectWriterPosts({ posts: read, channels: [], maxInputChars: shape.writerMaxInputChars }).full.length;
    if (unread === survivors.length && inFull() < survivors.length) {
      throw new Error(
        `No post was read by a reader: ${why}. No digest was written, but the posts and the selection are kept: ` +
          `check the readers’ model (${whereChosen(task.model)}), open the selection and choose “Write digest”; nothing is walked again.`,
      );
    }
    const note = unreadNote(unread, why);
    ledger.count((stats) => {
      stats.reading!.note = note;
    });
    ledger.event('llm', 'warn', note);
    ledger.checkpoint();
  }
  return read;
}
