// What asking a question will cost and how long it takes, from the requests that would be sent: the
// same parts (readers/split.ts), the same requests (readers/read.ts and the reconciler's first one) and
// the prices of the chosen models. What the readers will find isn't known before: the answer's share
// rests on assumptions, named below.

import { getConfig } from '../config.js';
import { readerRequest } from '../readers/read.js';
import { readerPosts, type ReaderPost } from '../readers/split.js';
import { groupUser, systemPrompt as reconcilerPrompt, writeUser } from '../reconciler/prompt.js';
import { firstRequest, type Evidence } from '../reconciler/reconcile.js';
import { priceOf, tokensBy, type Price, type TokensPerLetter } from '../selections/estimate.js';
import { countFindings } from '../../shared/findingCounts.js';
import { LANGUAGES } from '../../shared/languages.js';
import { UNCLEAR } from '../../shared/questions.js';
import type { QuestionSnapshot } from '../snapshot.js';
import * as db from '../db.js';
import { valueOf } from '../../shared/snapshotValue.js';
import type { QuestionEstimate } from '../../shared/questionForm.js';
import type { Id } from '../../shared/types.js';
import { asking, must, questionParts, questionTask, reconcilerSettings } from './task.js';
import { defaultReader, defaultReconciler } from './snapshotFor.js';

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
const thinkingPerPost = (effort: ReturnType<typeof questionTask>['reasoningEffort']): number =>
  effort === 'low' || effort === 'minimal' ? 60 : 90;

/**
 * The reconciler's answer, thinking included: the sections and the thinking, and for each finding
 * its number in a group and a share of the group's sentence. A digest, which is longer than an
 * answer, took 12,704 tokens with little thinking (#67).
 */
export const ANSWER_TOKENS = 4000;
export const ANSWER_TOKENS_PER_FINDING = 30;

/** Tokens a second. The reader's is measured; the writer took about four minutes for 16,000 (outputLimit.ts). */
const READER_SPEED = 290;
const WRITER_SPEED = 16_000 / 240;
/** What a request takes before the answer starts. */
const SECONDS_BEFORE_ANSWER = 1;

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
      const { quote, translation, values } = assumed(post);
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

/** A made-up finding of a post: its own words, and a translation and values in letters of the answer's language. */
function assumedFinding(snapshot: QuestionSnapshot): (post: ReaderPost) => Omit<Evidence, 'number'> {
  const { columns, language, question } = asking(snapshot);
  const letters = Object.values(LANGUAGES).find((l) => l.label === language)?.endonym ?? (question.trim() || 'a');
  const values = columns.map((c) => ({ value: c.type === 'list' ? UNCLEAR : filled(letters, VALUE_CHARS) }));
  return (post) => {
    const quote = post.text.slice(0, QUOTE_CHARS);
    return {
      postId: post.postId,
      channelId: post.channelTgId,
      channel: post.channel,
      date: post.date,
      quote,
      translation: filled(letters, quote.length),
      values,
      text: post.text,
      isForward: false,
    };
  };
}

/** The findings the answer would be written from, spread evenly over the posts. */
function assumedEvidence(snapshot: QuestionSnapshot, posts: ReaderPost[]): Evidence[] {
  const count = posts.length === 0 ? 0 : Math.max(1, Math.round(posts.length * FINDINGS_PER_POST));
  const assumed = assumedFinding(snapshot);
  return Array.from({ length: count }, (_, i) => ({ number: i + 1, ...assumed(posts[Math.floor((i * posts.length) / count)]!) }));
}

/**
 * The reconciler's requests for so many findings: its first one as it would be made, and where the
 * findings don't fit into one, the grouping of each run of them and the writing from the groups.
 * Rounds that put groups together aren't counted.
 */
function answerSizes(snapshot: QuestionSnapshot, findings: Evidence[], read: number): Sizes[] {
  if (findings.length === 0) return [];
  const asked = asking(snapshot);
  const settings = reconcilerSettings(snapshot);
  const limit = must(valueOf(snapshot.reconciler.maxTokens));
  const size = (system: string, user: string, output: number): Sizes => ({
    inputTokens: chatTokens(system) + chatTokens(user),
    outputTokens: Math.min(limit, output),
  });
  const first = firstRequest(asked, findings, { read }, settings);
  if (first.stage === 'answer') return [size(first.system, first.user, ANSWER_TOKENS + ANSWER_TOKENS_PER_FINDING * findings.length)];
  const groups = first.chunks.map((chunk) => size(first.system, groupUser(asked, chunk), ANSWER_TOKENS_PER_FINDING * chunk.length));
  const posts = { read, withFindings: new Set(findings.map((f) => f.postId)).size };
  const last = writeUser(asked, posts, countFindings(findings, asked.columns), [], []);
  // The groups' sentences and numbers, which only the answers to the requests before tell.
  const written = size(reconcilerPrompt('write', settings.instructions), last, ANSWER_TOKENS);
  written.inputTokens += ANSWER_TOKENS_PER_FINDING * findings.length;
  return [...groups, written];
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

const secondsOf = (s: Sizes, speed: number): number => SECONDS_BEFORE_ANSWER + s.outputTokens / speed;

/** The estimate for these posts, readers and answer together. */
export function estimateOf(snapshot: QuestionSnapshot, posts: ReaderPost[], prices: Prices): QuestionEstimate {
  const parts = questionParts(snapshot, posts);
  const readers = readerSizes(snapshot, parts);
  const findings = assumedEvidence(snapshot, posts);
  const answer = answerSizes(snapshot, findings, posts.length);
  const atOnce = Math.max(1, getConfig().llm.maxConcurrency);
  const perPart = parts.length === 0 ? 0 : readers.reduce((n, s) => n + secondsOf(s, READER_SPEED), 0) / parts.length;
  const unpriced = [
    ...(prices.reader ? [] : [must(valueOf(snapshot.models.reader))]),
    ...(prices.reconciler ? [] : [must(valueOf(snapshot.models.reconciler))]),
  ];
  const cost = prices.reader && prices.reconciler ? costOf(readers, prices.reader) + costOf(answer, prices.reconciler) : null;
  // Only the writing of the answer has to wait for the groups.
  const writing = answer.at(-1);
  const grouping = answer.slice(0, -1).reduce((n, s) => n + secondsOf(s, WRITER_SPEED), 0) / atOnce;
  return {
    posts: posts.length,
    parts: parts.length,
    costUsd: parts.length === 0 ? 0 : cost,
    unpriced: parts.length === 0 ? [] : [...new Set(unpriced)],
    assumedFindings: findings.length,
    seconds: Math.ceil(Math.ceil(parts.length / atOnce) * perPart + grouping + (writing ? secondsOf(writing, WRITER_SPEED) : 0)),
  };
}

export const estimateQuestion = (selectionId: Id, snapshot: QuestionSnapshot, prices: Prices): QuestionEstimate =>
  estimateOf(snapshot, readerPosts(db.listPosts(selectionId, { stage: 'jev' })), prices);
