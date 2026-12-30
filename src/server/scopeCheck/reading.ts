// The second stage of a scope check (#147): the second model reads a random draw of each band of
// Jev's probability, within what is left of the check's limit. What it says is stored beside Jev's
// answer on the post. Without it the check ends with what Jev said.

import { hash } from 'node:crypto';
import { getConfig } from '../config.js';
import { modelOf, onClaude } from '../models/roles.js';
import { checkPosts, checkRecord, saveReader, saveReading, type CheckRecord, type GroupablePost, type PostRow } from '../db/scopeChecks.js';
import { readerPrompt, readPosts, type ReaderOutcome, type ReaderPost, type ReaderQuestion, type ReaderRequest, type ReaderSettings } from '../filter/secondReader.js';
import type { RunLedger } from '../runs.js';
import { roughTokens, type Price } from '../selections/estimate.js';
import { chunk, mapPool } from '../util.js';
import { countWords } from '../../shared/words.js';
import { CHECK_LIMIT_USD, madeAgain } from '../../shared/scopeCheck.js';
import { onSubscription } from '../../shared/subscription.js';
import { readerQuestion } from './question.js';
import { BANDS, bandOf, isUnclear, planReading, type StageGroup } from './secondStage.js';

/**
 * What a request's answer and its thinking take for each post. At effort low as measured: 16,392
 * output tokens for 110 posts in 11 requests (the real try of #147, deepseek-v4.1-flash-1214), about
 * 150 a post. No other effort was measured, so each counts as four times as dear.
 */
const OUTPUT_TOKENS_PER_POST = 150;
const UNMEASURED_OUTPUT_TOKENS = 600;
/**
 * What such a request is billed over what the model's listed price says: the list names the cheapest
 * provider, and most requests go to dearer ones. The same try was billed 0.0084 USD where the listed
 * price of 0.02 and 0.10 USD per million tokens gives 0.0025.
 */
const BILLED_OVER_LISTED = 3.4;
/** The estimate of a price is kept this far under what is left. */
const SAFETY = 0.9;
/** How many posts are read when the price of the model isn't known. */
export const UNPRICED_POSTS = 30;
/** How many posts a model on the Claude subscription reads in a check that started by itself or by the digest's button, */
const SUBSCRIPTION_POSTS = 60;
/** and where the user started a larger sample. It costs no dollar, so posts are what is limited. */
const LARGER_SUBSCRIPTION_POSTS = 300;

/** The most posts a check reads where its limit is one of posts; undefined where it is one of dollars. */
export function mostPosts(model: string, limited: boolean, leftPosts?: number): number | undefined {
  if (!onSubscription(model)) return undefined;
  return leftPosts ?? (limited ? SUBSCRIPTION_POSTS : LARGER_SUBSCRIPTION_POSTS);
}

export interface StoredReading {
  /** The posts the check was to have read, those read by earlier checks of the pair included. */
  planned: number;
  limited: boolean;
  costKnown: boolean;
  note: 'off' | 'failed' | 'stopped' | null;
  /** What is left of the limit for another attempt; also kept by an attempt that goes on from one. */
  leftUsd?: number;
  /** The same in posts, where the second model is on the Claude subscription. */
  leftPosts?: number;
  /** Why a request of it failed; the last one's words. */
  why?: string;
}

/** What earlier attempts at a check left of its limit; undefined where it didn't stop. */
export const leftOf = (check: Pick<CheckRecord, 'reading'>): number | undefined => (check.reading ? (JSON.parse(check.reading) as StoredReading).leftUsd : undefined);
/** And of its posts, where it has a limit in posts. */
export const leftPostsOf = (check: Pick<CheckRecord, 'reading'>): number | undefined => (check.reading ? (JSON.parse(check.reading) as StoredReading).leftPosts : undefined);

/** Whether a check is one that the same start makes again. */
export const unread = (check: Pick<CheckRecord, 'reading'>): boolean => !!check.reading && madeAgain(JSON.parse(check.reading) as StoredReading);

/** Kept while Jev is asked, so that an attempt that is cut short before the reading has spent its part too. */
export const keepLeft = (checkId: string, leftUsd: number, leftPosts?: number): void =>
  saveReading(checkId, { planned: 0, limited: false, costKnown: true, note: 'stopped', leftUsd: Math.max(0, leftUsd), ...(leftPosts === undefined ? {} : { leftPosts }) } satisfies StoredReading);

/** Whether a failed request means that the next ones fail too, so that the rest can be read once its cause is gone. */
const stoppedReading = (request: ReaderRequest | undefined): boolean => !!request?.error && (request.stopsAll || request.status === 429 || request.noAnswer === 'not_connected');

/** The model that reads and how, `own` being a project's model; null when none does. */
export function readerSettings(own?: string): ReaderSettings | null {
  const cfg = getConfig().scopeCheck;
  const named = (own || cfg.readerModel).trim();
  if (!cfg.secondReader || named === '') return null;
  // The subscription's own second model stands for a project's.
  const model = onClaude() ? modelOf('second') : named;
  return { model, effort: cfg.readerEffort, postsPerRequest: cfg.postsPerRequest, concurrency: Math.max(1, getConfig().llm.maxConcurrency) };
}

const usdOf = (inputTokens: number, posts: number, price: Price, effort: ReaderSettings['effort']): number => {
  const output = effort === 'low' || effort === 'minimal' || effort === 'none' ? OUTPUT_TOKENS_PER_POST : UNMEASURED_OUTPUT_TOKENS;
  // A count of tokens isn't billed, so nothing is charged over it.
  const billed = price.perRequest === undefined ? BILLED_OVER_LISTED : 1;
  return (billed * (inputTokens * price.prompt + posts * output * price.completion)) / 1_000_000;
};

/** A post in a request, which holds no words of the question. Kept, for the form asks at each pause (#148). */
const counted = new WeakMap<object, number>();
export function postTokens(post: Pick<GroupablePost, 'channel' | 'text'>): number {
  let n = counted.get(post);
  if (n === undefined) {
    n = roughTokens(readerPrompt([{ key: '', channel: post.channel, text: post.text }], readerQuestion('')).user);
    counted.set(post, n);
  }
  return n;
}

/** What reading these posts is expected to cost. */
export function readingUsd(posts: Pick<GroupablePost, 'channel' | 'text'>[], postQuestion: string, price: Price, postsPerRequest: number, effort: ReaderSettings['effort']): number {
  const overhead = roughTokens(readerPrompt([], readerQuestion(postQuestion)).system);
  const tokens = posts.reduce((n, p) => n + postTokens(p), 0);
  const requests = Math.ceil(posts.length / postsPerRequest);
  return usdOf(tokens + overhead * requests, posts.length, price, effort) + requests * (price.perRequest ?? 0);
}

/** What is left of a check's limit for the reading; a sample the user asked for still keeps the third. */
export const readingBudget = (spentUsd: number, limited: boolean, limitUsd: number = CHECK_LIMIT_USD): number =>
  Math.max(0, limitUsd - spentUsd, limited ? 0 : limitUsd / 3);

/** A group as the estimate sees it: the sample's answers by band of Jev's probability, and the reader's. */
export function stageGroup(rows: PostRow[], group: 'selected' | 'left_out', posts: number, asked: number): StageGroup {
  const sample = rows.filter((r) => r.stratum === group && r.place !== null);
  const bands: StageGroup['bands'] = BANDS.map(() => ({ answered: 0, read: 0, confirmed: 0 }));
  for (const row of sample) {
    if (row.probability === null) continue;
    const band = bands[bandOf(row.probability)]!;
    band.answered++;
    if (row.reader !== null) band.read++;
    if (row.reader === true) band.confirmed++;
    // A post a person judged that nobody read is in no band: it isn't drawn at random (#167).
    if (row.reader !== null && row.judged != null) {
      const judged = (band.judged ??= { of: 0, change: 0 });
      judged.of += Number(row.reader);
      judged.change += Number(row.judged) - Number(row.reader);
    }
  }
  return { posts, asked, refused: sample.filter((r) => r.failure === 'jev_refusal').length, bands };
}

/** A random order that the seed gives again. */
const readingKey = (seed: number, postId: number) => hash('sha256', `${seed}:read:${postId}`);

/** A check as far as the choice of what to read depends on it. */
export interface Readable {
  seed: number;
  postQuestion: string;
  groups: { selected: number; leftOut: number };
  selectedSize: number;
  leftOutSize: number;
}

export interface Choice {
  /**
   * The chosen posts in the order they are read in: from every group and band in turn, so that a
   * reading that stops at the limit has read them evenly and each request is mixed.
   */
  rows: PostRow[];
  limited: boolean;
}

/** The posts to read, fixed before the first request. `rows` hold the sample in the order of the draw. */
export function choosePosts(
  check: Readable,
  rows: PostRow[],
  byId: Map<number, Pick<GroupablePost, 'channel' | 'text'>>,
  { budgetUsd, price, perRequest, effort, most = Infinity }: { budgetUsd: number; price: Price | null; perRequest: number; effort: ReaderSettings['effort']; most?: number },
): Choice {
  const groups = [
    stageGroup(rows, 'selected', check.groups.selected, check.selectedSize),
    stageGroup(rows, 'left_out', check.groups.leftOut, check.leftOutSize),
  ] as const;
  const known = groups.map((g) => g.bands.map((b) => b.read));
  // The first of a band in the order of the draw are a random draw of it.
  const open = (['selected', 'left_out'] as const).map((group) =>
    BANDS.map((_, h) => rows.filter((r) => r.stratum === group && r.place !== null && r.probability !== null && r.reader === null && bandOf(r.probability) === h)),
  );
  const cost = (list: PostRow[]) => readingUsd(list.map((r) => byId.get(r.postId)!), check.postQuestion, price!, perRequest, effort);
  const draw = (posts: number) => {
    const plan = planReading(groups[0], groups[1], posts, known);
    return open.flatMap((bands, g) => bands.flatMap((list, h) => list.slice(0, plan[g]![h]! - known[g]![h]!)));
  };
  const full = draw(Number.MAX_SAFE_INTEGER);
  let count = Math.min(full.length, most);
  if (!price) count = Math.min(count, UNPRICED_POSTS);
  else if (count > 0 && cost(full) > budgetUsd * SAFETY) {
    count = Math.floor((count * budgetUsd * SAFETY) / cost(full));
    while (count > 0 && cost(draw(count)) > budgetUsd * SAFETY) count = Math.floor(count * 0.9);
  }
  const chosen = count === full.length ? full : draw(count);
  // The left-out matches of the search that are unclear, when there is room after the samples.
  const order = (a: PostRow, b: PostRow) => (readingKey(check.seed, a.postId) < readingKey(check.seed, b.postId) ? -1 : 1);
  const searched = rows.filter((r) => r.place === null && r.reader === null && r.probability !== null && isUnclear(bandOf(r.probability))).sort(order);
  let extra = price ? searched.length : Math.max(0, Math.min(searched.length, UNPRICED_POSTS - chosen.length));
  while (price && extra > 0 && cost([...chosen, ...searched.slice(0, extra)]) > budgetUsd * SAFETY) extra = Math.floor(extra * 0.8);
  extra = Math.min(extra, most - chosen.length);
  return { rows: [...inTurns(chosen, order), ...searched.slice(0, extra)], limited: chosen.length < full.length };
}

/** One of each group and band, then the next of each, and so on. */
function inTurns(rows: PostRow[], order: (a: PostRow, b: PostRow) => number): PostRow[] {
  const taken = new Map<string, number>();
  const turn = new Map(
    rows.map((r) => {
      const cell = `${r.stratum} ${bandOf(r.probability!)}`;
      const n = taken.get(cell) ?? 0;
      taken.set(cell, n + 1);
      return [r.postId, n];
    }),
  );
  return [...rows].sort((a, b) => turn.get(a.postId)! - turn.get(b.postId)! || order(a, b));
}

/** How a reading went: what it cost, whether it stopped at its budget, and whether a cause for more failures ended it. */
interface Asked {
  answered: number;
  spentUsd: number;
  stopped: boolean;
  halted: boolean;
  why?: string;
}

export interface Asking {
  question: ReaderQuestion;
  settings: ReaderSettings;
  /** No request starts when it could take what these requests cost over this. */
  budgetUsd: number;
  cancelled: () => boolean;
  onRequest: (outcome: ReaderOutcome, request: number, of: number, spentUsd: number) => void;
}

/**
 * Asks about the posts, and after each request compares what was really charged with what is left.
 * The first request goes alone: nothing is charged before it, so nothing says what one costs.
 */
export async function askReader(posts: ReaderPost[], { question, settings, budgetUsd, cancelled, onRequest }: Asking): Promise<Asked> {
  const batches = chunk(posts, settings.postsPerRequest);
  let spent = 0;
  let underWay = 0;
  let dearest = 0;
  let answered = 0;
  let stopped = false;
  let refused = false;
  let halted = false;
  let why: string | undefined;
  const ask = async (batch: ReaderPost[], i: number) => {
    if (cancelled() || refused) return;
    stopped ||= budgetUsd <= 0 || spent + (underWay + 1) * dearest > budgetUsd;
    if (stopped) return;
    underWay++;
    const outcome = await readPosts(batch, question, { ...settings, concurrency: 1 });
    underWay--;
    const request = outcome.requests[0];
    // A request without an answer may have been paid all the same: it counts as the dearest one, unless it was refused.
    spent += outcome.usage.costUsd || (request?.error && !request.unpaid ? dearest : 0);
    dearest = Math.max(dearest, outcome.usage.costUsd);
    answered += outcome.verdicts.size;
    why = request?.why ?? why;
    refused ||= request?.stopsAll === true;
    halted ||= stoppedReading(request);
    onRequest(outcome, i + 1, batches.length, spent);
  };
  if (batches.length > 0) await ask(batches[0]!, 0);
  await mapPool(batches.slice(1), settings.concurrency, (batch, i) => ask(batch, i + 1));
  return { answered, spentUsd: spent, stopped, halted, why };
}

/** About how many posts the reading of a check may hold, at the price of an average post of it. */
export function readingPosts(check: CheckRecord, price: Price | null, settings: ReaderSettings | null, limitUsd: number): number {
  if (!settings) return 0;
  const posts = mostPosts(settings.model, false);
  if (posts !== undefined) return posts;
  const reading = check.reading ? (JSON.parse(check.reading) as StoredReading) : null;
  if (!price) return UNPRICED_POSTS;
  // A third of the limit is what a larger sample has at the least; an average post of 600 characters.
  const perPost = usdOf(300, 1, price, settings.effort);
  return Math.max(reading?.planned ?? 0, Math.floor((readingBudget(0, false, limitUsd) * SAFETY) / perPost));
}

export interface ReadingJob {
  checkId: string;
  posts: GroupablePost[];
  price: Price | null;
  /** What the check cost so far, and whether the app chose its sizes. */
  spentUsd: number;
  limited: boolean;
  /** The most it may cost, and the second model; null when none reads. */
  limitUsd: number;
  settings: ReaderSettings | null;
  /** What it is asked about each post; that of the check's question where not said. */
  question?: ReaderQuestion;
  /**
   * What the reader said of posts an earlier check read because the search found them. They match more
   * often than others, so in a sample they only count when the draw chooses them; then they are free.
   */
  searched: Map<number, boolean>;
  /** What earlier attempts left of the limit, where this one goes on from one that stopped. */
  leftUsd?: number;
  leftPosts?: number;
}

/** What is left of the limit: of its dollars, and of its posts where it has a limit in posts. */
const remaining = (budgetUsd: number, spentUsd: number, most: number | undefined, posts: number): Pick<StoredReading, 'leftUsd' | 'leftPosts'> => ({
  leftUsd: Math.max(0, budgetUsd - spentUsd),
  ...(most === undefined ? {} : { leftPosts: Math.max(0, most - posts) }),
});

function endedReading(stored: StoredReading, asked: Asked, goesOn: boolean, left: (spentUsd: number) => Partial<StoredReading>): StoredReading {
  const { spentUsd, stopped, why } = asked;
  const note = noteOf(asked, goesOn);
  const kept = note === 'stopped' || goesOn ? left(spentUsd) : {};
  return { ...stored, limited: stored.limited || stopped, note, ...kept, ...(why ? { why } : {}) };
}

/** What is noted of a reading that ended. At its own limit nothing is: each start would spend another. */
function noteOf({ answered, stopped, halted, why }: Asked, goesOn: boolean): StoredReading['note'] {
  if (stopped) return null;
  // Not one answer: its requests were nearly always unpaid, so it starts again with the whole limit.
  if (answered === 0 && !goesOn) return why ? 'failed' : null;
  return halted || (answered === 0 && why) ? 'stopped' : null;
}

/** What this reading may cost: of an attempt that goes on, only what the earlier ones left. */
export const budgetOf = ({ spentUsd, limited, limitUsd, leftUsd }: Pick<ReadingJob, 'spentUsd' | 'limited' | 'limitUsd' | 'leftUsd'>): number =>
  leftUsd === undefined ? readingBudget(spentUsd, limited, limitUsd) : Math.max(0, leftUsd - spentUsd);

/** Stores and charges what one request of the second model brought. */
const keptRequest =
  (ledger: RunLedger, checkId: string, keep: (spentUsd: number, request: ReaderRequest) => void): Asking['onRequest'] =>
  (outcome, i, of, spentUsd) => {
    ledger.chargeChat(1, outcome.usage);
    saveReader(checkId, new Map([...outcome.verdicts].map(([key, verdict]) => [Number(key), verdict])));
    const failed = outcome.requests[0]?.error;
    if (failed) ledger.event('jev', 'warn', `Request ${i}/${of} of the second model failed: ${failed}.`);
    keep(spentUsd, outcome.requests[0]!);
    ledger.checkpoint();
  };

export async function readUnclear(ledger: RunLedger, job: ReadingJob): Promise<void> {
  const { checkId, price, settings, limitUsd } = job;
  const check = checkRecord(checkId);
  if (!check) return;
  if (!settings) return saveReading(checkId, { planned: 0, limited: false, costKnown: true, note: 'off' } satisfies StoredReading);
  const byId = new Map(job.posts.map((p) => [p.postId, p]));
  const goesOn = job.leftUsd !== undefined;
  const budgetUsd = budgetOf(job);
  const rows = checkPosts(checkId);
  const before = rows.filter((r) => r.reader !== null).length;
  const most = mostPosts(settings.model, job.limited, job.leftPosts);
  const choice = choosePosts(check, rows, byId, { budgetUsd, price, perRequest: settings.postsPerRequest, effort: settings.effort, most });
  /** The posts whose requests reached the model. */
  let sent = 0;
  const left = (spentUsd: number) => remaining(budgetUsd, spentUsd, most, sent);
  const stored: StoredReading = { planned: before + choice.rows.length, limited: choice.limited, costKnown: price !== null, note: null, ...(goesOn ? left(0) : {}) };
  saveReading(checkId, stored);
  saveReader(checkId, new Map(choice.rows.flatMap((r) => (job.searched.has(r.postId) ? [[r.postId, job.searched.get(r.postId)!]] : []))));
  const open = choice.rows.filter((r) => !job.searched.has(r.postId));
  if (open.length === 0) return;
  // Kept after each request: an attempt that is cancelled or cut short has spent its part too.
  const keep = (spentUsd: number) => goesOn && saveReading(checkId, { ...stored, note: 'stopped', ...left(spentUsd) } satisfies StoredReading);
  keep(0);
  const posts: ReaderPost[] = open.map((r) => ({ key: String(r.postId), channel: byId.get(r.postId)!.channel, text: byId.get(r.postId)!.text }));
  ledger.event('log', 'info', `A second model reads ${countWords(posts.length, 'post')}.`);
  const asked = await askReader(posts, {
    question: job.question ?? readerQuestion(check.postQuestion),
    settings,
    // Where posts are limited they are chosen, and no request costs a dollar.
    budgetUsd: most === undefined ? budgetUsd : Infinity,
    cancelled: ledger.cancelRequested,
    onRequest: keptRequest(ledger, checkId, (spentUsd, request) => {
      if (!request.unpaid) sent += request.posts;
      keep(spentUsd);
    }),
  });
  if (asked.stopped) ledger.event('jev', 'warn', `The second model stopped reading before the check cost more than ${limitUsd} USD.`);
  saveReading(checkId, endedReading(stored, asked, goesOn, left));
}
