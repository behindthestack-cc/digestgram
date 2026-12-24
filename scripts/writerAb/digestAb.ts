/**
 * The old digest and the new one from the same posts (#105): the old way is release 0.5.0's filter
 * model and writer, kept in old050/, the new way is the app's readers and writer. Nothing is stored.
 */

import { shapeOfSelection } from '../../src/server/analyses/job.js';
import { getConfig } from '../../src/server/config.js';
import * as db from '../../src/server/db.js';
import { selectWriterPosts } from '../../src/server/pipeline/digestCorpus.js';
import { digestParts, digestReaderTask, verdictOf } from '../../src/server/pipeline/digestTask.js';
import { corpusSettings, postKey, selectDigestCorpus, type CorpusSettings } from '../../src/server/pipeline/oldSelection.js';
import { LINK, proofreadDigest } from '../../src/server/pipeline/proofread.js';
import { buildWriterInput, resolveLanguage, writeDigest, type WriterInput } from '../../src/server/pipeline/writer.js';
import { readParts } from '../../src/server/readers/read.js';
import { readerPosts } from '../../src/server/readers/split.js';
import { addUsage, paidUsage, zeroUsage, type Usage } from '../../src/server/usage.js';
import { errorMessage, formatUtc } from '../../src/server/util.js';
import type { DigestDoc, Id, LlmVerdict, PostRecord } from '../../src/shared/types.js';
import { digestText } from './ab.js';
import { digestProse, spellingErrors } from './metrics.js';
import { filterWithLlm } from './old050/llmFilter.js';
import { OLD_SETTINGS } from './old050/settings.js';
import { systemPrompt as oldSystemPrompt, userPrompt as oldUserPrompt } from './old050/writer.js';
import { loadSpellChecker } from './spell.js';

/** The writer's answer and the proofreader's are taken as this long in an estimate. */
const ANSWER_TOKENS = 6000;
/** What the filter model or a reader answers about one post, as real Russian answers were. */
const ITEM_TOKENS = 180;
/** Persian, Arabic and Cyrillic text takes more tokens than English; an estimate is better too high. */
const CHARS_PER_TOKEN = 3;

export type Way = 'old' | 'new';

export interface DigestRunResult {
  way: Way;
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
  postsRead: number;
  postsGiven: number;
  givenInFull: number;
  costUsd: number;
  seconds: number;
}

export function selectionContext(selectionId: Id) {
  const selection = db.selectionRecord(selectionId);
  if (!selection) throw new Error(`Selection ${selectionId} not found.`);
  const project = db.getProject(selection.projectId);
  if (!project) throw new Error(`The project of selection ${selectionId} no longer exists.`);
  const posts = db.listPosts(selectionId, { stage: 'jev' });
  if (posts.length === 0) throw new Error(`Selection ${selectionId} kept no post.`);
  return {
    selectionId,
    project,
    posts,
    channels: db.listChannels(selection.collectionId),
    shape: shapeOfSelection(selectionId, selection, project),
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

async function proofread(doc: DigestDoc, input: WriterInput, ctx: SelectionContext, charge: (u: Usage) => void): Promise<DigestDoc> {
  if (!getConfig().llm.proofread) return doc;
  try {
    const out = await proofreadDigest(doc, { language: resolveLanguage(input), reasoningEffort: ctx.shape.effortForCall() });
    charge(out.usage);
    return out.doc;
  } catch (err) {
    const paid = paidUsage(err);
    if (paid) charge(paid);
    return doc;
  }
}

/** The digest as release 0.5.0 wrote it. */
export async function oldDigest(ctx: SelectionContext, old: Omit<CorpusSettings, 'writerMaxInputChars'> = OLD_SETTINGS, charge: (u: Usage) => void = () => {}) {
  let sentToFilter = 0;
  const cfg = getConfig();
  const selected = await selectDigestCorpus(
    { posts: ctx.posts, channels: ctx.channels, settings: { ...corpusSettings(cfg), ...old, writerMaxInputChars: cfg.llm.writerMaxInputChars } },
    {
      filter: async (inputs, callbacks) => {
        sentToFilter = inputs.length;
        const out = await filterWithLlm(inputs, ctx.shape.brief, { reasoningEffort: ctx.shape.effortForCall(), ...callbacks });
        charge(out.usage);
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
    if (paid) charge(paid);
    throw err;
  });
  charge(written.usage);
  const doc = await proofread(written.doc, input, ctx, charge);
  return {
    doc,
    language: resolveLanguage(input),
    unknownIds: written.unknownIds ?? 0,
    postsRead: sentToFilter,
    postsGiven: selected.selection.length,
    givenInFull: selected.selection.filter((p) => p.text === ctx.posts.find((q) => postKey(q) === p.key)?.text).length,
  } satisfies Written;
}

/** The digest as the app writes it today. */
export async function newDigest(ctx: SelectionContext, charge: (u: Usage) => void = () => {}): Promise<Written> {
  const cfg = getConfig();
  const task = digestReaderTask(ctx.shape.snapshot);
  const parts = digestParts(ctx.shape.snapshot, readerPosts(ctx.posts));
  const verdicts = new Map<number, LlmVerdict>();
  let postsRead = 0;
  const byId = new Map(ctx.posts.map((p) => [p.id!, p]));
  const { stopped } = await readParts(parts, task, Math.max(1, cfg.llm.maxConcurrency), {
    cancelled: () => false,
    charge,
    sentAgain: () => {},
    done(result, part) {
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
    if (paid) charge(paid);
    throw err;
  });
  charge(written.usage);
  const doc = await proofread(written.doc, input, ctx, charge);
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

export interface DigestAbResult {
  selectionId: Id;
  posts: PostRecord[];
  digests: DigestRunResult[];
  totalUsd: number;
  /** Why not every digest was written. */
  stopped: string | null;
}

export async function compareDigests(
  selectionId: Id,
  options: { times: number; limitUsd: number; estimate?: { old: number; new: number }; progress?: (text: string) => void },
): Promise<DigestAbResult> {
  const ctx = selectionContext(selectionId);
  const digests: DigestRunResult[] = [];
  const dearest = { old: 0, new: 0 };
  let total = 0;
  let stopped: string | null = null;
  for (let round = 1; round <= options.times && !stopped; round++) {
    for (const way of ['old', 'new'] as const) {
      const next = Math.max(options.estimate?.[way] ?? 0, dearest[way]);
      if (total >= options.limitUsd || total + next > options.limitUsd) {
        stopped = `Stopped before ${way} ${round}: ${total.toFixed(4)} USD are spent and the limit is ${options.limitUsd} USD.`;
        break;
      }
      options.progress?.(`${way} ${round} of ${options.times} (spent ${total.toFixed(4)} USD)`);
      const started = Date.now();
      let usage = zeroUsage;
      const charge = (u: Usage) => {
        usage = addUsage(usage, u);
      };
      const base = { way, round };
      try {
        const out = way === 'old' ? await oldDigest(ctx, OLD_SETTINGS, charge) : await newDigest(ctx, charge);
        const checker = await loadSpellChecker(out.language);
        const prose = digestProse(out.doc);
        const { cited, dead } = citationsOf(out.doc, ctx.posts);
        digests.push({
          ...base,
          error: null,
          doc: out.doc,
          language: out.language,
          spellingErrors: checker ? spellingErrors(prose.strings, checker) : null,
          deadLinks: dead + out.unknownIds,
          cited,
          words: prose.strings.join(' ').split(/\s+/).filter(Boolean).length,
          postsRead: out.postsRead,
          postsGiven: out.postsGiven,
          givenInFull: out.givenInFull,
          costUsd: usage.costUsd,
          seconds: (Date.now() - started) / 1000,
        });
      } catch (err) {
        digests.push({
          ...base, error: errorMessage(err), doc: null, language: null, spellingErrors: null, deadLinks: 0, cited: [], words: 0,
          postsRead: 0, postsGiven: 0, givenInFull: 0, costUsd: usage.costUsd, seconds: (Date.now() - started) / 1000,
        });
      }
      total += usage.costUsd;
      dearest[way] = Math.max(dearest[way], usage.costUsd);
    }
  }
  return { selectionId, posts: ctx.posts, digests, totalUsd: total, stopped };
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
  const usd = (model: string, inputChars: number, outputTokens: number) => {
    const price = priceOf(model);
    if (price?.promptPrice == null || price.completionPrice == null) {
      unpriced.add(model);
      return 0;
    }
    return ((inputChars / CHARS_PER_TOKEN) * price.promptPrice + outputTokens * price.completionPrice) / 1_000_000;
  };
  const chars = (posts: PostRecord[], cut = Infinity) => posts.reduce((sum, p) => sum + Math.min(p.text.length, cut) + 100, 0);
  const n = ctx.posts.length;
  const filtered = Math.min(n, 400);
  const proofreading = llm.proofread ? usd(llm.proofreadModel || llm.filterModel, ANSWER_TOKENS * CHARS_PER_TOKEN, ANSWER_TOKENS) : 0;
  const writer = (inputChars: number) => usd(llm.writerModel, inputChars + 4000, ANSWER_TOKENS);
  const parts = digestParts(ctx.shape.snapshot, readerPosts(ctx.posts)).length;
  const reader = digestReaderTask(ctx.shape.snapshot).model;
  return {
    old:
      usd(llm.filterModel, chars(ctx.posts.slice(0, filtered), 1200) + Math.ceil(filtered / 20) * 2000, filtered * ITEM_TOKENS + Math.ceil(filtered / 20) * 1000) +
      writer(Math.min(llm.writerMaxInputChars, chars(ctx.posts.slice(0, 60), OLD_SETTINGS.writerPostChars))) +
      proofreading,
    new: usd(reader, chars(ctx.posts) + parts * 2000, n * ITEM_TOKENS + parts * 1000) + writer(Math.min(llm.writerMaxInputChars, chars(ctx.posts))) + proofreading,
    unpriced: [...unpriced],
  };
}

const cell = (text: string) => text.replace(/\s+/g, ' ').replace(/\|/g, '\\|');

export function renderDigestAb(result: DigestAbResult): string {
  const { digests } = result;
  const names = digests.map((d) => `${d.way} ${d.round}`);
  const out = [
    '# Digest A/B report',
    '',
    `Selection ${result.selectionId}: ${result.posts.length} posts. “old” is the filter model and writer of release 0.5.0, “new” the readers and the writer of today.`,
    ...(result.stopped ? ['', `**${result.stopped}**`] : []),
    '',
    '| Digest | Spelling errors | Links that lead nowhere | Words | Posts read | Posts given (in full) | Cost, USD | Seconds |',
    '|---|---|---|---|---|---|---|---|',
    ...digests.map((d) =>
      d.error
        ? `| ${d.way} ${d.round} | failed: ${cell(d.error)} | | | | | ${d.costUsd.toFixed(4)} | ${d.seconds.toFixed(0)} |`
        : `| ${d.way} ${d.round} | ${d.spellingErrors ?? 'n/a'} | ${d.deadLinks} | ${d.words} | ${d.postsRead} | ${d.postsGiven} (${d.givenInFull}) | ${d.costUsd.toFixed(4)} | ${d.seconds.toFixed(0)} |`,
    ),
    '',
    `Total cost: ${result.totalUsd.toFixed(4)} USD.`,
    '',
    '## Posts cited',
    '',
    'A topic that an old digest covers should show under a new one too.',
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
    out.push(`### ${d.way} ${d.round}`, '', `Themes: ${d.doc.themes.join('; ')}`, `Sections: ${d.doc.sections.map((s) => s.heading).join('; ')}`, '');
  }
  out.push('## The digests', '');
  for (const d of digests) {
    if (d.doc) out.push(`### ${d.way} ${d.round}`, '', digestText(d.doc), '');
  }
  return out.join('\n');
}
