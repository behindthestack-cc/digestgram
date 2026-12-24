// What asking a question will cost and how long it takes, from the requests that would be sent: the
// same parts (readers/split.ts), the same requests (readers/read.ts) and the price of the chosen model.
// The written answer (#106) isn't in it yet.

import { getConfig } from '../config.js';
import { readerRequest } from '../readers/read.js';
import { readerPosts, type ReaderPost } from '../readers/split.js';
import { roughTokens, type Price } from '../selections/estimate.js';
import type { QuestionSnapshot } from '../snapshot.js';
import * as db from '../db.js';
import { valueOf } from '../../shared/snapshotValue.js';
import type { QuestionEstimate } from '../../shared/questionForm.js';
import type { Id } from '../../shared/types.js';
import { questionParts, questionTask } from './task.js';

/**
 * The tokens a reader writes for each post it reads, thinking included. The only measure so far is
 * one answer of the filter model, 2,500 tokens for 20 posts (#67): no reader of a question has been
 * measured with a real model. Put the measured number here when there is one.
 */
export const OUTPUT_TOKENS_PER_POST = 2500 / 20;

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

export const readersCost = (snapshot: QuestionSnapshot, parts: ReaderPost[][], price: Price): number =>
  costOf(sizes(snapshot, parts), price);

/** The estimate for every surviving post of a selection. */
export function estimateQuestion(selectionId: Id, snapshot: QuestionSnapshot, price: Price | null): QuestionEstimate {
  const posts = readerPosts(db.listPosts(selectionId, { stage: 'jev' }));
  const parts = questionParts(snapshot, posts);
  const all = sizes(snapshot, parts);
  const atOnce = Math.max(1, getConfig().llm.maxConcurrency);
  const output = all.reduce((n, s) => n + s.outputTokens, 0);
  const perPart = parts.length === 0 ? 0 : SECONDS_BEFORE_ANSWER + output / parts.length / OUTPUT_TOKENS_PER_SECOND;
  return {
    posts: posts.length,
    parts: parts.length,
    model: valueOf(snapshot.models.reader)!,
    costUsd: parts.length === 0 ? 0 : price && costOf(all, price),
    seconds: Math.ceil(Math.ceil(parts.length / atOnce) * perPart),
  };
}
