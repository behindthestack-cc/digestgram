/**
 * The old digest and the new one from the same posts (#105): the old way is release 0.5.0's filter
 * model and writer, kept in old050/, the new way is the app's readers and writer. Nothing is stored.
 * Instead of old digests written now, the newest stored one of the selection can stand beside the new.
 */

import { DEFAULT_LENGTH } from '../../src/shared/digestLength.js';
import { shapeOfSelection } from '../../src/server/analyses/job.js';
import { effectiveEffort } from '../../src/server/appSettings.js';
import { getConfig } from '../../src/server/config.js';
import * as db from '../../src/server/db.js';
import { selectWriterPosts } from '../../src/server/pipeline/digestCorpus.js';
import { digestParts, digestReaderTask, verdictOf } from '../../src/server/pipeline/digestTask.js';
import { corpusSettings, FILTER_INPUT_CAP, postKey, selectDigestCorpus, type CorpusSettings } from '../../src/server/pipeline/oldSelection.js';
import { LINK, proofreadDigest } from '../../src/server/pipeline/proofread.js';
import { buildWriterInput, resolveLanguage, writeDigest, type WriterInput } from '../../src/server/pipeline/writer.js';
import { chatTokens, thinkingPerPost } from '../../src/server/questions/estimate.js';
import { readersAtOnce } from '../../src/server/readers/limits.js';
import { readerRequest, readParts, TOO_MANY_REQUESTS } from '../../src/server/readers/read.js';
import { readerPosts } from '../../src/server/readers/split.js';
import { planSelection } from '../../src/server/selections/plan.js';
import { readSource } from '../../src/server/selections/source.js';
import { parseAnalysisSnapshot } from '../../src/server/snapshot.js';
import { addUsage, paidUsage, zeroUsage, type Usage } from '../../src/server/usage.js';
import { errorMessage, formatUtc } from '../../src/server/util.js';
import { detectLanguage } from '../../src/shared/languages.js';
import { valueOf } from '../../src/shared/snapshotValue.js';
import type { Digest, DigestDoc, Id, LlmVerdict, PostRecord, RunSummary } from '../../src/shared/types.js';
import { digestText } from './ab.js';
import { digestProse, spellingErrors } from './metrics.js';
import { filterWithLlm } from './old050/llmFilter.js';
import { OLD_SETTINGS } from './old050/settings.js';
import { systemPrompt as oldSystemPrompt, userPrompt as oldUserPrompt } from './old050/writer.js';
import { loadSpellChecker } from './spell.js';

/** The writer's answer and the proofreader's are taken as this long in an estimate. */
const ANSWER_TOKENS = 6000;
/**
 * What the filter model or a reader answers about one post, besides its thinking: a gist of 170 letters,
 * as real Russian ones had, in the tokens that a real model was charged for them, a topic and the frame.
 */
const ITEM_TOKENS = 100;
/** What stands around the texts: with each post, in each request of the filter model, and in the writer's. */
const POST_FRAME_TOKENS = 35;
const FILTER_PROMPT_TOKENS = 700;
const WRITER_PROMPT_TOKENS = 2000;

export type Way = 'old' | 'new';

/** Who a request is paid for. `readers` is the filter model in an old digest. */
const STAGES = ['readers', 'writer', 'proofreader'] as const;
type Stage = (typeof STAGES)[number];
type Spent = Record<Stage, Usage>;

/** What is told while a digest is written: what was paid, and what went wrong without ending it. */
interface Hooks {
  charge(stage: Stage, usage: Usage): void;
  trouble(what: string): void;
}
const UNHEARD: Hooks = { charge() {}, trouble() {} };

const nothingSpent = (): Spent => ({ readers: zeroUsage, writer: zeroUsage, proofreader: zeroUsage });
const together = (spent: Spent): Usage => STAGES.map((s) => spent[s]).reduce(addUsage);

/** One digest with its measures. What is null for a stored digest isn't stored. */
export interface DigestRunResult {
  way: Way | 'stored';
  round: number;
  error: string | null;
  doc: DigestDoc | null;
  language: string | null;
  /** null where no dictionary covers the language, or no digest was written. */
  spellingErrors: number | null;
  deadLinks: number;
  /** The keys of the posts the digest quotes, names as notable or links. */
  cited: string[];
  words: number;
  /** Posts a model read before the writer: the filter model's, or the readers'. */
  postsRead: number | null;
  postsGiven: number | null;
  givenInFull: number | null;
  spent: Spent | null;
  /** What went wrong without ending it. */
  troubles: string[];
  seconds: number | null;
}

export interface Thresholds {
  relevanceThreshold: number;
  minSignal: number;
}

/** The posts that a new selection with these thresholds would keep, by the stored answers alone. */
function keptByStricter(selectionId: Id, posts: PostRecord[], thresholds: Thresholds): PostRecord[] {
  const source = readSource(selectionId)!;
  const { posts: judged, toAsk } = planSelection(source, { ...source.start.settings, ...thresholds });
  const kept = new Set(judged.filter((p) => p.kept).map((p) => p.postId));
  const left = posts.filter((p) => kept.has(p.id!));
  if (toAsk.length > 0 || left.length < kept.size) {
    throw new Error(`These thresholds aren't stricter than those of selection ${selectionId}: they would let in posts that it dropped.`);
  }
  return left;
}

/** `thresholds` makes it the selection that the app would make from this one with them. */
export function selectionContext(selectionId: Id, thresholds?: Thresholds) {
  const selection = db.selectionRecord(selectionId);
  if (!selection) throw new Error(`Selection ${selectionId} not found.`);
  const project = db.getProject(selection.projectId);
  if (!project) throw new Error(`The project of selection ${selectionId} no longer exists.`);
  const all = db.listPosts(selectionId, { stage: 'jev' });
  const posts = thresholds ? keptByStricter(selectionId, all, thresholds) : all;
  if (posts.length === 0) throw new Error(`Selection ${selectionId} ${thresholds ? 'keeps no post with these thresholds' : 'kept no post'}.`);
  return {
    selectionId,
    thresholds,
    project,
    posts,
    channels: db.listChannels(selection.collectionId),
    shape: shapeOfSelection(selectionId, selection, project, DEFAULT_LENGTH),
  };
}
export type SelectionContext = ReturnType<typeof selectionContext>;

const writerCommon = (ctx: SelectionContext) => ({
  project: ctx.project,
  fields: ctx.shape.brief,
  reasoningEffort: ctx.shape.effortForCall(),
  language: ctx.shape.language,
  windowFrom: formatUtc(new Date(ctx.shape.sinceUnix * 1000)),
  windowTo: formatUtc(ctx.shape.windowEnd),
});

interface Written {
  doc: DigestDoc;
  /** As it was resolved for the writer, from the posts it got where the project leaves it open. */
  language: string;
  unknownIds: number;
  postsRead: number;
  postsGiven: number;
  givenInFull: number;
}

async function proofread(doc: DigestDoc, input: WriterInput, ctx: SelectionContext, { charge, trouble }: Hooks): Promise<DigestDoc> {
  if (!getConfig().llm.proofread) return doc;
  try {
    const out = await proofreadDigest(doc, { language: resolveLanguage(input), reasoningEffort: ctx.shape.effortForCall() });
    charge('proofreader', out.usage);
    return out.doc;
  } catch (err) {
    const paid = paidUsage(err);
    if (paid) charge('proofreader', paid);
    trouble(`it wasn’t proofread: ${errorMessage(err)}`);
    return doc;
  }
}

/** The digest as release 0.5.0 wrote it. */
export async function oldDigest(ctx: SelectionContext, old: Omit<CorpusSettings, 'writerMaxInputChars'> = OLD_SETTINGS, hooks: Hooks = UNHEARD) {
  const { charge, trouble } = hooks;
  let read = 0;
  const cfg = getConfig();
  const selected = await selectDigestCorpus(
    { posts: ctx.posts, channels: ctx.channels, settings: { ...corpusSettings(cfg), ...old, writerMaxInputChars: cfg.llm.writerMaxInputChars } },
    {
      filter: async (inputs, callbacks) => {
        read = inputs.length;
        const out = await filterWithLlm(inputs, ctx.shape.brief, {
          reasoningEffort: ctx.shape.effortForCall(),
          ...callbacks,
          onBatchError({ batch, total, error }) {
            // 0.5.0 went on with the first words of these posts.
            read -= Math.min(OLD_SETTINGS.filterBatchPosts, inputs.length - (batch - 1) * OLD_SETTINGS.filterBatchPosts);
            trouble(`batch ${batch} of ${total} of the filter model failed: ${error}`);
          },
        });
        charge('readers', out.usage);
        return out;
      },
      reporter: { filterStarted() {}, event() {}, onBatch() {}, onBatchError() {} },
    },
  );
  const input = buildWriterInput({ ...writerCommon(ctx), channels: selected.channels, posts: selected.selection });
  const ids = new Map(input.posts.map((p, i) => [p.key, `q${i}`]));
  const prompts = { system: oldSystemPrompt(resolveLanguage(input)), user: oldUserPrompt(input, ids) };
  const written = await writeDigest(input, { prompts }).catch((err: unknown) => {
    const paid = paidUsage(err);
    if (paid) charge('writer', paid);
    throw err;
  });
  charge('writer', written.usage);
  const doc = await proofread(written.doc, input, ctx, hooks);
  return {
    doc,
    language: resolveLanguage(input),
    unknownIds: written.unknownIds ?? 0,
    postsRead: read,
    postsGiven: selected.selection.length,
    givenInFull: selected.selection.filter((p) => p.text === ctx.posts.find((q) => postKey(q) === p.key)?.text).length,
  } satisfies Written;
}

/** The digest as the app writes it today. */
export async function newDigest(ctx: SelectionContext, hooks: Hooks = UNHEARD): Promise<Written> {
  const { charge, trouble } = hooks;
  const cfg = getConfig();
  const task = digestReaderTask(ctx.shape.snapshot);
  const parts = digestParts(ctx.shape.snapshot, readerPosts(ctx.posts));
  const verdicts = new Map<number, LlmVerdict>();
  let postsRead = 0;
  const byId = new Map(ctx.posts.map((p) => [p.id!, p]));
  const { stopped } = await readParts(parts, task, readersAtOnce(cfg.llm.maxConcurrency), {
    waiting: () => trouble(TOO_MANY_REQUESTS),
    cancelled: () => false,
    charge: (usage) => charge('readers', usage),
    sentAgain: (number, why) => trouble(`part ${number} of ${parts.length} was asked once more: ${why}`),
    cutOff: (number, _span, _came, halved) =>
      trouble(`part ${number} of ${parts.length} was cut off and ${halved ? 'halved' : 'asked once more with more room, or given up'}`),
    done(result, part) {
      if (result.error) trouble(`part ${result.number} of ${parts.length} failed: ${result.error}`);
      const rows = new Map(result.rows.map((r) => [r.postId, r]));
      postsRead += rows.size;
      for (const { postId } of part) verdicts.set(postId, verdictOf(rows.get(postId), byId.get(postId)!.text));
    },
  });
  if (stopped !== null) throw new Error(`Reading stopped: ${stopped}`);
  const posts: PostRecord[] = ctx.posts.map((p) => ({ ...p, llm: verdicts.get(p.id!) ?? null }));
  const selected = selectWriterPosts({ posts, channels: ctx.channels, maxInputChars: cfg.llm.writerMaxInputChars });
  const input = buildWriterInput({ ...writerCommon(ctx), channels: selected.channels, posts: selected.full, gists: selected.gists });
  const written = await writeDigest(input).catch((err: unknown) => {
    const paid = paidUsage(err);
    if (paid) charge('writer', paid);
    throw err;
  });
  charge('writer', written.usage);
  const doc = await proofread(written.doc, input, ctx, hooks);
  return {
    doc,
    language: resolveLanguage(input),
    unknownIds: written.unknownIds ?? 0,
    postsRead,
    postsGiven: selected.full.length + selected.gists.length,
    givenInFull: selected.full.length,
  };
}

/** What a digest cites: the posts of its quotes and notable list, and those its text links. */
function citationsOf(doc: DigestDoc, posts: PostRecord[]) {
  const byUrl = new Map(posts.map((p) => [p.url.replace(/^https?:\/\//, ''), postKey(p)]));
  const known = new Set(posts.map(postKey));
  const cited = new Set<string>();
  let dead = 0;
  const ids = [...doc.sections.flatMap((s) => s.blocks).flatMap((b) => (b.type === 'quote' && b.postId ? [b.postId] : [])), ...doc.notable.map((n) => n.postId)];
  for (const id of ids) {
    if (known.has(id)) cited.add(id);
    else dead++;
  }
  for (const text of digestProse(doc).strings) {
    for (const link of text.match(LINK) ?? []) {
      const key = byUrl.get(link.replace(/^https?:\/\//, '').replace(/[.,;:]+$/, ''));
      if (key) cited.add(key);
      else dead++;
    }
  }
  return { cited: [...cited], dead };
}

/** What can be measured in a finished digest, whoever wrote it and when. */
async function measuresOf(doc: DigestDoc, language: string, posts: PostRecord[]) {
  const checker = await loadSpellChecker(language);
  const prose = digestProse(doc);
  const { cited, dead } = citationsOf(doc, posts);
  return {
    doc,
    language,
    spellingErrors: checker ? spellingErrors(prose.strings, checker) : null,
    deadLinks: dead,
    cited,
    words: prose.strings.join(' ').split(/\s+/).filter(Boolean).length,
  };
}

export interface StoredDigest {
  digest: Digest;
  /** The run that wrote it; null when it was deleted. */
  run: RunSummary | null;
  /** The language it was asked for, or that of its own text where nobody recorded one. */
  language: string;
  /** Posts with an answer of the filter model or a reader, not a stand-in, which has no topic; null when a model read them and no answer is stored. */
  postsRead: number | null;
}

/** The newest stored digest of the selection. */
export function storedDigest({ selectionId, thresholds }: SelectionContext): StoredDigest {
  if (thresholds) throw new Error('A selection with other thresholds has no stored digest.');
  const row = db
    .getDb()
    .prepare(
      `SELECT d.id, a.id AS analysis_id, a.snapshot FROM digests d JOIN analyses a ON a.id = d.analysis_id
       WHERE a.selection_id = ? ORDER BY d.created_at DESC, d.rowid DESC LIMIT 1`,
    )
    .get(selectionId) as { id: string; analysis_id: string; snapshot: string | null } | undefined;
  const digest = row && db.getDigest(row.id);
  if (!digest) throw new Error(`Selection ${selectionId} has no stored digest to put the new ones beside.`);
  const asked = row.snapshot ? valueOf(parseAnalysisSnapshot(row.snapshot).language) : undefined;
  const run = digest.runId ? db.getRun(digest.runId) : null;
  const answers = db.getDb().prepare("SELECT COUNT(*) AS n FROM filter_verdicts WHERE analysis_id = ? AND json_extract(llm_json, '$.topic') <> ''").get(row.analysis_id) as { n: number };
  return {
    digest,
    run,
    language: asked && asked !== 'auto' ? asked : detectLanguage(digestProse(digest.doc).strings.join(' ')),
    postsRead: run?.stats.reading?.postsRead ?? (answers.n > 0 || run?.stats.llmFilterUsed === false ? answers.n : null),
  };
}

/** A run that only wrote the digest took as long as the digest; the others walked too. */
const ownSeconds = (run: RunSummary | null): number | null =>
  run?.kind === 'digest' && run.stats.durationMs !== null ? run.stats.durationMs / 1000 : null;

export interface DigestAbResult {
  selectionId: Id;
  thresholds?: Thresholds;
  posts: PostRecord[];
  /** The stored digest comes first, when there is one. */
  digests: DigestRunResult[];
  /** Set when only new digests were asked for. */
  stored: StoredDigest | null;
  /** What the digests that were written now cost. */
  total: Usage;
  /** Why not every digest was written. */
  stopped: string | null;
}

/** With `newOnly`, no old digest is written: the new ones stand beside the newest stored one. */
export async function compareDigests(
  ctx: SelectionContext,
  options: { times: number; limitUsd: number; newOnly?: boolean; estimate?: { old: number; new: number }; progress?: (text: string) => void },
): Promise<DigestAbResult> {
  const digests: DigestRunResult[] = [];
  const stored = options.newOnly ? storedDigest(ctx) : null;
  if (stored) {
    digests.push({
      way: 'stored',
      round: 0,
      error: null,
      ...(await measuresOf(stored.digest.doc, stored.language, ctx.posts)),
      postsRead: stored.postsRead,
      postsGiven: stored.digest.meta.postsInDigest ?? null,
      givenInFull: null,
      spent: null,
      troubles: [],
      seconds: ownSeconds(stored.run),
    });
  }
  const dearest = { old: 0, new: 0 };
  let total = zeroUsage;
  let stopped: string | null = null;
  for (let round = 1; round <= options.times && !stopped; round++) {
    for (const way of options.newOnly ? (['new'] as const) : (['old', 'new'] as const)) {
      const next = Math.max(options.estimate?.[way] ?? 0, dearest[way]);
      if (total.costUsd >= options.limitUsd || total.costUsd + next > options.limitUsd) {
        stopped = `Stopped before ${way} ${round}: ${total.costUsd.toFixed(4)} USD are spent and the limit is ${options.limitUsd} USD.`;
        break;
      }
      options.progress?.(`${way} ${round} of ${options.times} (spent ${total.costUsd.toFixed(4)} USD)`);
      const started = Date.now();
      const spent = nothingSpent();
      const troubles: string[] = [];
      const hooks: Hooks = {
        charge(stage, usage) {
          spent[stage] = addUsage(spent[stage], usage);
        },
        trouble: (what) => troubles.push(what),
      };
      const base = { way, round, spent, troubles };
      try {
        const out = way === 'old' ? await oldDigest(ctx, OLD_SETTINGS, hooks) : await newDigest(ctx, hooks);
        const measures = await measuresOf(out.doc, out.language, ctx.posts);
        digests.push({
          ...base,
          error: null,
          ...measures,
          deadLinks: measures.deadLinks + out.unknownIds,
          postsRead: out.postsRead,
          postsGiven: out.postsGiven,
          givenInFull: out.givenInFull,
          seconds: (Date.now() - started) / 1000,
        });
      } catch (err) {
        digests.push({
          ...base, error: errorMessage(err), doc: null, language: null, spellingErrors: null, deadLinks: 0, cited: [], words: 0,
          postsRead: 0, postsGiven: 0, givenInFull: 0, seconds: (Date.now() - started) / 1000,
        });
      }
      const usage = together(spent);
      total = addUsage(total, usage);
      dearest[way] = Math.max(dearest[way], usage.costUsd);
    }
  }
  return { selectionId: ctx.selectionId, thresholds: ctx.thresholds, posts: ctx.posts, digests, stored, total, stopped };
}

export interface Price {
  /** USD per million tokens. */
  promptPrice: number | null;
  completionPrice: number | null;
}

/** What one old and one new digest of this selection are likely to cost; models without a price count nothing. */
export function estimateUsd(ctx: SelectionContext, priceOf: (model: string) => Price | null) {
  const { llm } = getConfig();
  const unpriced = new Set<string>();
  const usd = (model: string, inputTokens: number, outputTokens: number) => {
    const price = priceOf(model);
    if (price?.promptPrice == null || price.completionPrice == null) {
      unpriced.add(model);
      return 0;
    }
    return (inputTokens * price.promptPrice + outputTokens * price.completionPrice) / 1_000_000;
  };
  const tokensOf = (posts: PostRecord[], cut?: number) =>
    posts.reduce((sum, p) => sum + chatTokens(p.text.slice(0, cut)) + POST_FRAME_TOKENS, 0);
  const lettersOf = (posts: PostRecord[], cut = Infinity) => posts.reduce((sum, p) => sum + Math.min(p.text.length, cut) + 100, 0);
  /** The writer gets these posts, or as much of them as its budget holds. */
  const writer = (posts: PostRecord[], cut?: number) =>
    usd(llm.writerModel, tokensOf(posts, cut) * Math.min(1, llm.writerMaxInputChars / lettersOf(posts, cut)) + WRITER_PROMPT_TOKENS, ANSWER_TOKENS);
  const proofreading = llm.proofread ? usd(llm.proofreadModel || llm.filterModel, ANSWER_TOKENS, ANSWER_TOKENS) : 0;

  const filtered = ctx.posts.slice(0, FILTER_INPUT_CAP);
  const thinking = thinkingPerPost(effectiveEffort(ctx.shape.effortForCall()));
  const old: Record<Stage, number> = {
    readers: usd(
      llm.filterModel,
      tokensOf(filtered, 1200) + Math.ceil(filtered.length / OLD_SETTINGS.filterBatchPosts) * FILTER_PROMPT_TOKENS,
      filtered.length * (ITEM_TOKENS + thinking),
    ),
    writer: writer(ctx.posts.slice(0, OLD_SETTINGS.maxItemsForWriter), OLD_SETTINGS.writerPostChars),
    proofreader: proofreading,
  };

  // The readers' requests as they will be sent, with the effort that the readers have.
  const task = digestReaderTask(ctx.shape.snapshot);
  const requests = digestParts(ctx.shape.snapshot, readerPosts(ctx.posts)).map((part) => readerRequest(task, part));
  const today: Record<Stage, number> = {
    readers: usd(
      task.model,
      requests.reduce((sum, r) => sum + chatTokens(r.system ?? '') + chatTokens(r.user), 0),
      ctx.posts.length * (ITEM_TOKENS + thinkingPerPost(task.reasoningEffort)),
    ),
    writer: writer(ctx.posts),
    proofreader: proofreading,
  };
  const sum = (by: Record<Stage, number>) => STAGES.reduce((total, stage) => total + by[stage], 0);
  return { old: sum(old), new: sum(today), byStage: { old, new: today }, unpriced: [...unpriced] };
}

const cell = (text: string) => text.replace(/\s+/g, ' ').replace(/\|/g, '\\|');

const NOT_STORED = 'not stored';
const count = (n: number) => n.toLocaleString('en-US');

const tokens = ({ inputTokens, outputTokens, thinkingTokens }: Usage) =>
  `${count(inputTokens)} in, ${count(outputTokens)} out, ${thinkingTokens === undefined ? 'thinking not reported' : `${count(thinkingTokens)} of them thinking`}`;
/** An amount and the tokens it was paid for, so that it can be reckoned at another price. */
export const amount = (usage: Usage) => `${usage.costUsd.toFixed(4)} USD (${tokens(usage)})`;

/** What the reader of the report must know of the stored digest, and what nobody can. */
function aboutStored({ digest, run }: StoredDigest): string[] {
  const { models, appVersion } = digest.meta;
  const before = models.reader ? `the reader model ${models.reader}` : models.filter ? `the filter model ${models.filter}` : 'no model that read the posts before the writer';
  const cost = run?.stats.cost;
  return [
    `“stored” is the newest stored digest of this selection and was not written now: made on ${formatUtc(new Date(digest.createdAt))} by ` +
      `${appVersion ? `version ${appVersion} of the app` : 'a version of the app that recorded no number'}, with the writer ${models.writer} and ${before}.` +
      (models.reader ? ' It was made with readers, so it is no old digest.' : ''),
    '',
    `What isn't stored of it: what its readers, its writer and its proofreader cost apart, which posts the writer got in full, and links that the app took out before it stored the digest.` +
      (cost
        ? ` All chat models of its run${run.kind === 'digest' ? '' : ', which walked the channels too,'} together: ${amount({ inputTokens: cost.chatInputTokens, outputTokens: cost.chatOutputTokens, costUsd: cost.chatCostUsd })}.`
        : ' Its run is deleted, so its cost isn\'t known either.'),
  ];
}

export function renderDigestAb(result: DigestAbResult): string {
  const { digests, stored, thresholds } = result;
  const nameOf = (d: DigestRunResult) => (d.way === 'stored' ? 'stored' : `${d.way} ${d.round}`);
  const names = digests.map(nameOf);
  const seconds = (d: DigestRunResult) => d.seconds?.toFixed(0) ?? NOT_STORED;
  const cost = (d: DigestRunResult) => (d.spent ? amount(together(d.spent)) : NOT_STORED);
  const troubled = digests.filter((d) => d.troubles.length > 0);
  const spentOn = (stage: Stage) => digests.flatMap((d) => (d.spent ? [d.spent[stage]] : [])).reduce(addUsage, zeroUsage);
  const out = [
    '# Digest A/B report',
    '',
    `Selection ${result.selectionId}${thresholds ? ` with the stricter thresholds relevance ${thresholds.relevanceThreshold} and signal ${thresholds.minSignal}` : ''}: ${result.posts.length} posts. ` +
      (stored ? '“new” is the readers and the writer of today.' : '“old” is the filter model and writer of release 0.5.0, “new” the readers and the writer of today.'),
    ...(stored ? ['', ...aboutStored(stored)] : []),
    ...(result.stopped ? ['', `**${result.stopped}**`] : []),
    '',
    '| Digest | Spelling errors | Links that lead nowhere | Words | Posts read | Posts given (in full) | Cost | Seconds |',
    '|---|---|---|---|---|---|---|---|',
    ...digests.map((d) =>
      d.error
        ? `| ${nameOf(d)} | failed: ${cell(d.error)} | | | | | ${cost(d)} | ${seconds(d)} |`
        : `| ${nameOf(d)} | ${d.spellingErrors ?? 'n/a'} | ${d.deadLinks} | ${d.words} | ${d.postsRead ?? NOT_STORED} | ${d.postsGiven ?? NOT_STORED} (${d.givenInFull ?? NOT_STORED}) | ${cost(d)} | ${seconds(d)} |`,
    ),
    '',
    `Total cost of what was written now: ${amount(result.total)}.`,
    '',
    ...(troubled.length
      ? [
          '## What went wrong on the way',
          '',
          'These digests were written all the same, from fewer posts that a model had read or with a request paid twice. Compare them with care.',
          '',
          ...troubled.flatMap((d) => d.troubles.map((t) => `- ${nameOf(d)}: ${cell(t)}`)),
          '',
        ]
      : []),
    '## What each part cost',
    '',
    'The amounts are what the gateway reported. The tokens are there to reckon them at another price. In an old digest, the filter model stands under “Readers”.',
    '',
    '| Digest | Readers | Writer | Proofreader |',
    '|---|---|---|---|',
    ...digests.map((d) => `| ${nameOf(d)} | ${STAGES.map((s) => (d.spent ? amount(d.spent[s]) : NOT_STORED)).join(' | ')} |`),
    `| together | ${STAGES.map((s) => amount(spentOn(s))).join(' | ')} |`,
    '',
    '## Posts cited',
    '',
    `A topic that ${stored ? 'the stored' : 'an old'} digest covers should show under a new one too.`,
    '',
    `| Post | ${names.join(' | ')} |`,
    `|---|${names.map(() => '---|').join('')}`,
    ...result.posts
      .filter((p) => digests.some((d) => d.cited.includes(postKey(p))))
      .map((p) => `| ${cell(p.text.slice(0, 100))} | ${digests.map((d) => (d.cited.includes(postKey(p)) ? 'x' : '')).join(' | ')} |`),
    '',
    '## Topics',
    '',
  ];
  for (const d of digests) {
    if (!d.doc) continue;
    out.push(`### ${nameOf(d)}`, '', `Themes: ${d.doc.themes.join('; ')}`, `Sections: ${d.doc.sections.map((s) => s.heading).join('; ')}`, '');
  }
  out.push('## The digests', '');
  for (const d of digests) {
    if (d.doc) out.push(`### ${nameOf(d)}`, '', digestText(d.doc), '');
  }
  return out.join('\n');
}
