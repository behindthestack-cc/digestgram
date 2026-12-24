// What asking a question will cost and how long it takes, from the requests that would be sent: the
// same parts (readers/split.ts), the same requests (readers/read.ts, reconciler/requests.ts) and the prices
// of the chosen models. What the readers will find isn't known before: made-up findings stand for it, and
// what the models write rests on the constants below.

import { getConfig } from '../config.js';
import { readerRequest } from '../readers/read.js';
import type { ReaderPost } from '../readers/split.js';
import { amongAsked } from './posts.js';
import type { Stage } from '../reconciler/prompt.js';
import { requestsAtMost, type Evidence, type Request } from '../reconciler/requests.js';
import { priceOf, tokensBy, type Price, type TokensPerLetter } from '../selections/estimate.js';
import { LANGUAGES } from '../../shared/languages.js';
import { UNCLEAR } from '../../shared/questions.js';
import type { QuestionSnapshot } from '../snapshot.js';
import { recorded } from '../snapshot.js';
import { valueOf } from '../../shared/snapshotValue.js';
import type { QuestionEstimate } from '../../shared/questionForm.js';
import type { Id } from '../../shared/types.js';
import { asking, must, questionParts, questionTask, reconcilerSettings } from './task.js';
import { defaultReader, defaultReconciler, POSTS_OWN } from './snapshotFor.js';
import { drawPosts } from './draw.js';
import { keptOf } from './estimateKept.js';

// The constants marked "measured" come from real readers (minimax-m3.1-flash, #104): one question to 1,015
// posts in Persian with effort medium, and another six times to 67 posts in Russian, with low and medium.

/** Tokens per letter of a chat model, measured: 41 requests of 2,900 to 21,600 tokens. Jev's differ (selections/estimate.ts). */
const CHAT_TOKENS: TokensPerLetter = { latin: 0.3, cyrillic: 0.37, arabic: 0.62, other: 0.7 };
export const chatTokens = (text: string): number => tokensBy(CHAT_TOKENS, text);

/** Findings for each post read. Measured: 0.7 for the 1,015 posts, 1.0 to 1.5 for the 67 with effort low. */
export const FINDINGS_PER_POST = 0.8;

/** The most letters of a quote; a shorter post is quoted whole. Measured: 112 to 171 on average. */
const QUOTE_CHARS = 150;
/** The letters of one value of a free column. Measured: 24 to 38 on average. */
const VALUE_CHARS = 30;

/**
 * What a reader writes for each post besides its findings: its thinking, and answers that were cut off
 * and asked for again. Measured with low: 168 for the dense 67 posts; with medium: 96 for the 1,015, 417
 * for the 67. So low is about 40 % of medium, and the larger selection weighs more. The others are not measured.
 */
export const thinkingPerPost = (effort: ReturnType<typeof questionTask>['reasoningEffort']): number =>
  effort === 'low' || effort === 'minimal' ? 60 : 90;

/**
 * What the reconciler writes, not measured with a model yet. For each request 700 tokens of thinking (assumed
 * by #106's review); for the answer 1,500, about 900 words, and the number of each finding. Where one
 * request does everything, a share of a group's sentence for each finding too. The requests that only
 * group count with their thinking alone: what they write makes the later ones shorter by about as much
 * (that review reckoned 0.12 to 0.14 USD for 635 findings, whether most or none can be grouped).
 */
const THINKING_PER_REQUEST = 700;
const ANSWER_TOKENS = 1500;
const ANSWER_TOKENS_PER_FINDING = 3;
const GROUPING_TOKENS_PER_FINDING = 10;

/** Seconds before a model starts to write, and its tokens a second. The reader's are measured, the reconciler's as #106's review assumed them. */
const READER = { wait: 1, speed: 290 };
const RECONCILER = { wait: 3, speed: 65 };

interface Sizes {
  inputTokens: number;
  outputTokens: number;
}

/** The readers' requests, and what they would write: their thinking and the assumed findings. */
function readerSizes(snapshot: QuestionSnapshot, parts: ReaderPost[][]): Sizes[] {
  const task = questionTask(snapshot);
  const { columns } = asking(snapshot);
  const assumed = assumedFinding(snapshot);
  const thinking = thinkingPerPost(task.reasoningEffort);
  return parts.map((part) => {
    const request = readerRequest(task, part);
    const findings = part.reduce((n, post, i) => {
      const { quote, translation, values } = assumed(post, i);
      const named = Object.fromEntries(columns.map((c, at) => [c.name, values[at]!.value]));
      return n + chatTokens(JSON.stringify({ post: i + 1, quote, translation, values: named }));
    }, 0);
    return {
      inputTokens: chatTokens(request.system ?? '') + chatTokens(request.user),
      outputTokens: Math.min(request.maxTokens ?? Infinity, part.length * thinking + FINDINGS_PER_POST * findings),
    };
  });
}

const costOf = (all: Sizes[], price: Price): number =>
  all.reduce((sum, s) => sum + s.inputTokens * price.prompt + s.outputTokens * price.completion, 0) / 1_000_000;

/** The letters repeated, for a text nobody has written yet: what it costs depends on its script. */
const filled = (letters: string, length: number): string => letters.repeat(Math.ceil(length / letters.length)).slice(0, length);

/**
 * A made-up finding of a post: its own words, and a translation and values in letters of the answer's
 * language. Two findings share a value: the 635 of the real question had 342 names.
 */
function assumedFinding(snapshot: QuestionSnapshot): (post: ReaderPost, place: number) => Omit<Evidence, 'number'> {
  const { columns, language, question } = asking(snapshot);
  const usual = Object.values(LANGUAGES).find((l) => l.label === language)?.endonym ?? (question.trim() || 'a');
  return (post, place) => {
    const letters = language.endsWith(POSTS_OWN) ? post.text.trim() || 'a' : usual;
    const quote = post.text.slice(0, QUOTE_CHARS);
    return {
      postId: post.postId,
      channelId: post.channelTgId,
      channel: post.channel,
      date: post.date,
      quote,
      translation: filled(letters, quote.length),
      values: columns.map((c) => ({ value: c.type === 'list' ? UNCLEAR : `${place >> 1} ${filled(letters, VALUE_CHARS)}` })),
      text: post.text,
      isForward: false,
    };
  };
}

const assumedCount = (posts: number): number => (posts === 0 ? 0 : Math.max(1, Math.round(posts * FINDINGS_PER_POST)));

/** The findings the answer would be written from, spread evenly over the posts. */
function assumedEvidence(snapshot: QuestionSnapshot, posts: ReaderPost[]): Evidence[] {
  const count = assumedCount(posts.length);
  const assumed = assumedFinding(snapshot);
  return Array.from({ length: count }, (_, i) => ({ number: i + 1, ...assumed(posts[Math.floor((i * posts.length) / count)]!, i) }));
}

/** The reconciler's requests for the assumed findings, if no two of them say the same. */
export function answerRequests(snapshot: QuestionSnapshot, posts: ReaderPost[]): Request[] {
  const findings = assumedEvidence(snapshot, posts);
  return findings.length === 0 ? [] : requestsAtMost({ asking: asking(snapshot), findings, read: posts.length, settings: reconcilerSettings(snapshot) });
}

function answerSize({ stage, system, user }: Request, findings: number, limit: number): Sizes {
  const written = {
    answer: ANSWER_TOKENS + (ANSWER_TOKENS_PER_FINDING + GROUPING_TOKENS_PER_FINDING) * findings,
    write: ANSWER_TOKENS + ANSWER_TOKENS_PER_FINDING * findings,
    group: 0,
    names: 0,
    merge: 0,
  };
  return { inputTokens: chatTokens(system) + chatTokens(user), outputTokens: Math.min(limit, THINKING_PER_REQUEST + written[stage]) };
}

/** What asking the reconciler about these findings costs; nothing without a finding, unknown without a price. */
export function answerCost(snapshot: QuestionSnapshot, findings: Evidence[], read: number, price: Price | null): number | null {
  if (findings.length === 0) return 0;
  if (!price) return null;
  const limit = must(valueOf(snapshot.reconciler.maxTokens));
  const requests = requestsAtMost({ asking: asking(snapshot), findings, read, settings: reconcilerSettings(snapshot) });
  return costOf(requests.map((r) => answerSize(r, findings.length, limit)), price);
}

export interface Prices {
  reader: Price | null;
  reconciler: Price | null;
}

export async function pricesOf(models: { reader?: string; reconciler?: string } | undefined): Promise<Prices> {
  const [reader, reconciler] = await Promise.all([
    priceOf(models?.reader ?? defaultReader(), 'chat'),
    priceOf(models?.reconciler ?? defaultReconciler(), 'chat'),
  ]);
  return { reader, reconciler };
}

/** How long these requests take, `atOnce` of them at a time. */
function secondsOf(all: Sizes[], { wait, speed }: typeof READER, atOnce: number): number {
  const each = all.reduce((n, s) => n + wait + s.outputTokens / speed, 0) / Math.max(1, all.length);
  return Math.ceil(all.length / atOnce) * each;
}

export interface Answered {
  stage: Stage;
  size: Sizes;
}

/** What the reconciler would get and write. */
function answerSizes(snapshot: QuestionSnapshot, posts: ReaderPost[]): Answered[] {
  const findings = assumedCount(posts.length);
  const limit = must(valueOf(snapshot.reconciler.maxTokens));
  return answerRequests(snapshot, posts).map((r) => ({ stage: r.stage, size: answerSize(r, findings, limit) }));
}

/**
 * The same, kept from one pause in typing to the next: made without the typed question and the
 * columns' descriptions, whose letters are added to each request after. A question in its own
 * language is filled in by its first letters, which stay while it is being written.
 */
export function keptAnswerSizes(selectionId: Id, snapshot: QuestionSnapshot): Answered[] {
  const { question, columns, language } = asking(snapshot);
  const endonym = Object.values(LANGUAGES).some((l) => l.label === language);
  const sample = endonym ? '' : question.trim().slice(0, 30);
  const blank: QuestionSnapshot = {
    ...snapshot,
    question: recorded(sample),
    columns: recorded(columns.map((c) => ({ ...c, description: '' }))),
  };
  const { posts, answers } = keptOf(selectionId);
  const made = answers.get(JSON.stringify(blank), () => answerSizes(blank, amongAsked(blank, posts)));
  const typed = chatTokens(question) - chatTokens(sample) + columns.reduce((n, c) => n + chatTokens(c.description), 0);
  return made.map(({ stage, size }) => ({ stage, size: { ...size, inputTokens: size.inputTokens + typed } }));
}

/**
 * The estimate for these posts, readers and answer together. `parts` are the readers' requests, which
 * are fewer where only missing parts are read (#109); the answer is always written from all posts.
 */
export function estimateOf(
  snapshot: QuestionSnapshot,
  posts: ReaderPost[],
  prices: Prices,
  { parts = questionParts(snapshot, posts), answer = answerSizes(snapshot, posts) }: { parts?: ReaderPost[][]; answer?: Answered[] } = {},
): QuestionEstimate {
  const readers = readerSizes(snapshot, parts);
  const findings = assumedCount(posts.length);
  const unpriced = [
    ...(prices.reader ? [] : [must(valueOf(snapshot.models.reader))]),
    ...(prices.reconciler ? [] : [must(valueOf(snapshot.models.reconciler))]),
  ];
  const cost =
    prices.reader && prices.reconciler ? costOf(readers, prices.reader) + costOf(answer.map((a) => a.size), prices.reconciler) : null;
  const atOnce = Math.max(1, getConfig().llm.maxConcurrency);
  // Each of these steps waits for the one before.
  const steps: Stage[][] = [['group', 'names'], ['merge'], ['answer', 'write']];
  const writing = steps.map((stages) => secondsOf(answer.filter((a) => stages.includes(a.stage)).map((a) => a.size), RECONCILER, atOnce));
  return {
    posts: posts.length,
    parts: parts.length,
    costUsd: parts.length === 0 ? 0 : cost,
    unpriced: parts.length === 0 ? [] : [...new Set(unpriced)],
    assumedFindings: findings,
    seconds: Math.ceil(secondsOf(readers, READER, atOnce) + writing.reduce((n, s) => n + s, 0)),
  };
}

/** What a trial of these drawn posts costs: its readers alone, with no written answer. */
export function trialEstimateOf(snapshot: QuestionSnapshot, drawn: ReaderPost[], price: Price | null): { posts: number; costUsd: number | null } {
  if (drawn.length === 0) return { posts: 0, costUsd: 0 };
  return { posts: drawn.length, costUsd: price ? costOf(readerSizes(snapshot, questionParts(snapshot, drawn)), price) : null };
}

export function estimateQuestion(selectionId: Id, snapshot: QuestionSnapshot, prices: Prices, draw: number): QuestionEstimate {
  const posts = amongAsked(snapshot, keptOf(selectionId).posts);
  return {
    ...estimateOf(snapshot, posts, prices, { answer: keptAnswerSizes(selectionId, snapshot) }),
    trial: trialEstimateOf(snapshot, drawPosts(posts, draw), prices.reader),
  };
}
