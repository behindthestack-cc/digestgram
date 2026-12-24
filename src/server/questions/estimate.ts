// What asking a question will cost and how long it takes, from the requests that would be sent: the
// same parts (readers/split.ts), the same requests (readers/read.ts and the reconciler's first one) and
// the prices of the chosen models. What the readers will find isn't known before: the answer's share
// rests on assumptions, named below.

import { getConfig } from '../config.js';
import { readerRequest } from '../readers/read.js';
import { readerPosts, type ReaderPost } from '../readers/split.js';
import { groupUser, systemPrompt as reconcilerPrompt, writeUser } from '../reconciler/prompt.js';
import { firstRequest, type Evidence } from '../reconciler/reconcile.js';
import { priceOf, roughTokens, type Price } from '../selections/estimate.js';
import { countFindings } from '../../shared/findingCounts.js';
import { UNCLEAR } from '../../shared/questions.js';
import type { QuestionSnapshot } from '../snapshot.js';
import * as db from '../db.js';
import { valueOf } from '../../shared/snapshotValue.js';
import type { QuestionEstimate } from '../../shared/questionForm.js';
import type { Id } from '../../shared/types.js';
import { asking, must, questionParts, questionTask, reconcilerSettings } from './task.js';
import { defaultReader, defaultReconciler } from './snapshotFor.js';

/**
 * The tokens a reader writes for each post it reads, thinking included. The only measure so far is
 * one answer of the filter model, 2,500 tokens for 20 posts (#67): no reader of a question has been
 * measured with a real model. Put the measured number here when there is one.
 */
export const OUTPUT_TOKENS_PER_POST = 2500 / 20;

/**
 * How many findings the answer has to read for each post of the selection. A selection kept its
 * posts for being on the project's topic, and a question is narrower than that topic, so fewer than
 * one; nobody has measured it with real models yet. Put the measured number here when there is one.
 */
export const FINDINGS_PER_POST = 0.5;

/** The most letters of a quote assumed for a finding; a shorter post is quoted whole. */
const QUOTE_CHARS = 200;

/**
 * The reconciler's answer, thinking included: the sections and the thinking, and for each finding
 * its number in a group and a share of the group's sentence. A digest, which is longer than an
 * answer, took 12,704 tokens with little thinking (#67).
 */
export const ANSWER_TOKENS = 4000;
export const ANSWER_TOKENS_PER_FINDING = 30;

/** The speed of a model writing: 16,000 tokens took a writer about four minutes (outputLimit.ts). */
const OUTPUT_TOKENS_PER_SECOND = 16_000 / 240;
/** What a request takes before the answer starts. */
const SECONDS_BEFORE_ANSWER = 3;

interface Sizes {
  inputTokens: number;
  outputTokens: number;
}

/**
 * The input of each request by the tokens of its letters. `roughTokens` counts them as Jev charged
 * them (selections/estimate.ts); a chat model splits words its own way, so for one this is rough.
 */
function sizes(snapshot: QuestionSnapshot, parts: ReaderPost[][]): Sizes[] {
  const task = questionTask(snapshot);
  return parts.map((part) => {
    const request = readerRequest(task, part);
    return {
      inputTokens: roughTokens(request.system ?? '') + roughTokens(request.user),
      outputTokens: Math.min(request.maxTokens ?? Infinity, part.length * OUTPUT_TOKENS_PER_POST),
    };
  });
}

const costOf = (all: Sizes[], price: Price): number =>
  all.reduce((sum, s) => sum + s.inputTokens * price.prompt + s.outputTokens * price.completion, 0) / 1_000_000;

/** Made-up findings, spread evenly over the posts and taken from their words. */
function assumedEvidence(snapshot: QuestionSnapshot, posts: ReaderPost[]): Evidence[] {
  const columns = must(valueOf(snapshot.columns));
  const count = posts.length === 0 ? 0 : Math.max(1, Math.round(posts.length * FINDINGS_PER_POST));
  return Array.from({ length: count }, (_, i) => {
    const post = posts[Math.floor((i * posts.length) / count)]!;
    const quote = post.text.slice(0, QUOTE_CHARS);
    return {
      number: i + 1,
      postId: post.postId,
      channelId: post.channelTgId,
      channel: post.channel,
      date: post.date,
      quote,
      translation: quote,
      values: columns.map(() => ({ value: UNCLEAR })),
      text: post.text,
      isForward: false,
    };
  });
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
    inputTokens: roughTokens(system) + roughTokens(user),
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

const secondsOf = (s: Sizes): number => SECONDS_BEFORE_ANSWER + s.outputTokens / OUTPUT_TOKENS_PER_SECOND;

/** The estimate for these posts, readers and answer together. */
export function estimateOf(snapshot: QuestionSnapshot, posts: ReaderPost[], prices: Prices): QuestionEstimate {
  const parts = questionParts(snapshot, posts);
  const readers = sizes(snapshot, parts);
  const findings = assumedEvidence(snapshot, posts);
  const answer = answerSizes(snapshot, findings, posts.length);
  const atOnce = Math.max(1, getConfig().llm.maxConcurrency);
  const perPart = parts.length === 0 ? 0 : readers.reduce((n, s) => n + secondsOf(s), 0) / parts.length;
  const unpriced = [
    ...(prices.reader ? [] : [must(valueOf(snapshot.models.reader))]),
    ...(prices.reconciler ? [] : [must(valueOf(snapshot.models.reconciler))]),
  ];
  const cost = prices.reader && prices.reconciler ? costOf(readers, prices.reader) + costOf(answer, prices.reconciler) : null;
  // Only the writing of the answer has to wait for the groups.
  const writing = answer.at(-1);
  const grouping = answer.slice(0, -1).reduce((n, s) => n + secondsOf(s), 0) / atOnce;
  return {
    posts: posts.length,
    parts: parts.length,
    costUsd: parts.length === 0 ? 0 : cost,
    unpriced: parts.length === 0 ? [] : [...new Set(unpriced)],
    assumedFindings: findings.length,
    seconds: Math.ceil(Math.ceil(parts.length / atOnce) * perPart + grouping + (writing ? secondsOf(writing) : 0)),
  };
}

export const estimateQuestion = (selectionId: Id, snapshot: QuestionSnapshot, prices: Prices): QuestionEstimate =>
  estimateOf(snapshot, readerPosts(db.listPosts(selectionId, { stage: 'jev' })), prices);
