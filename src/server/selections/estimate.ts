// What asking Jev will cost and how long it takes, worked out from the requests that will be sent.

import { getConfig } from '../config.js';
import * as db from '../db.js';
import { createHash } from 'node:crypto';
import { Kept, textsOfCollection } from './kept.js';
import { listModels } from '../llm.js';
import { buildBatches, buildRequest, type JevInput, type JevSettings } from '../pipeline/jev.js';
import type { FilterBrief } from '../pipeline/brief.js';
import { openRouterKey } from '../secrets.js';
import type { AskEstimate } from '../../shared/newSelection.js';
import type { Id } from '../../shared/types.js';
import type { Plan } from './plan.js';
import { recordedContext } from './question.js';
import type { Source } from './source.js';

/** Dollars per million tokens. */
export interface Price {
  prompt: number;
  completion: number;
}

const PRICE_WAIT_MS = 5000;

/** The model's price in the endpoint's list; null when the list or the price isn't to be had. */
export async function jevPrice(model: string): Promise<Price | null> {
  let timer: NodeJS.Timeout | undefined;
  try {
    const wait = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('no list of models')), PRICE_WAIT_MS);
    });
    const { decisions } = await Promise.race([listModels(), wait]);
    const found = decisions.find((m) => m.id === model);
    // A price of 0 or less says nothing: some endpoints list that for prices that aren't fixed.
    if (!found?.promptPrice || found.promptPrice <= 0) return null;
    return { prompt: found.promptPrice, completion: Math.max(0, found.completionPrice ?? 0) };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Tokens per character by script, to weigh the text of a request before it is corrected by what this
 * app's requests actually cost. Cyrillic and Arabic scripts take more tokens than Latin.
 */
export function roughTokens(text: string): number {
  let latin = 0;
  let cyrillic = 0;
  let arabic = 0;
  let other = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x250) latin++;
    else if (c >= 0x400 && c < 0x530) cyrillic++;
    else if ((c >= 0x600 && c < 0x780) || (c >= 0xfb50 && c < 0xff00)) arabic++;
    else other++;
  }
  return latin * 0.27 + cyrillic * 0.45 + arabic * 0.6 + other * 0.7;
}

/** The text of the requests that would ask these posts, and their number. */
function requestsOf(posts: JevInput[], brief: FilterBrief, jev: JevSettings) {
  const batches = buildBatches(posts, jev);
  let tokens = 0;
  let questions = 0;
  for (const batch of batches) {
    const req = buildRequest(batch, brief, jev);
    tokens += roughTokens(JSON.stringify(req.state) + JSON.stringify(req.questions));
    questions += Object.keys(req.questions).length;
  }
  return { count: batches.length, tokens, questions };
}

const calibrations = new Map<Id, number>();
const requestSizes = new Kept<ReturnType<typeof requestsOf>>(12);

/** `requestsOf` for posts of a collection, worked out once: moving a threshold asks the same posts. */
function sizeOf(collectionId: Id, plan: Plan): ReturnType<typeof requestsOf> {
  const { relevanceThreshold, minSignal, ...jev } = plan.jev;
  const key = createHash('sha1')
    .update(JSON.stringify([collectionId, plan.brief, jev]))
    .update(plan.toAsk.map((p) => p.postId).join(','))
    .digest('hex');
  return requestSizes.get(key, () => requestsOf(plan.toAsk, plan.brief, plan.jev));
}

/**
 * How many tokens the walk of this collection was charged for each token that `roughTokens` counts
 * in its requests. 1 when the walk asked nothing that can be worked out again.
 */
export function calibration(collectionId: Id): number {
  const cached = calibrations.get(collectionId);
  if (cached !== undefined) return cached;
  let factor = 1;
  const walk = db.walkOfCollection(collectionId);
  const snapshot = walk && db.selectionSnapshot(walk.selectionId);
  const context = snapshot && recordedContext(snapshot);
  if (walk && context && walk.inputTokens > 0) {
    const config = getConfig().jev;
    const jev = snapshot.jev;
    const settings: JevSettings = {
      enabled: true,
      model: context.model,
      relevanceThreshold: 0,
      minSignal: 0,
      askKind: context.askKind,
      maxCharsPerPost: context.maxCharsPerPost,
      maxPostsPerRequest: jev.maxPostsPerRequest.origin === 'recorded' ? jev.maxPostsPerRequest.recorded : config.maxPostsPerRequest,
      maxCharsPerRequest: jev.maxCharsPerRequest.origin === 'recorded' ? jev.maxCharsPerRequest.recorded : config.maxCharsPerRequest,
    };
    const texts = textsOfCollection(collectionId);
    const asked = db
      .selectionPostRows(walk.selectionId)
      .filter((r) => r.prefilter === 'keep' && r.jev && r.jev.reason !== 'jev_error')
      .map((r) => ({ key: String(r.postId), ...texts.get(r.postId)! }));
    const rough = requestsOf(asked, context.brief, settings).tokens;
    if (rough > 0) factor = Math.min(3, Math.max(1 / 3, walk.inputTokens / rough));
    calibrations.set(collectionId, factor);
  }
  return factor;
}

const DEFAULT_SECONDS_PER_REQUEST = 3;

function secondsFor(requests: number): number {
  const concurrency = Math.max(1, getConfig().llm.maxConcurrency);
  const each = db.secondsPerJevRequest(concurrency) ?? DEFAULT_SECONDS_PER_REQUEST;
  return Math.ceil(Math.ceil(requests / concurrency) * each);
}

/** What stands in the way of asking; null when nothing does. */
export function blocker(plan: Plan): string | null {
  if (plan.toAsk.length === 0) return null;
  if (!plan.jev.enabled) return 'Jev is switched off in the config file, so no post can be asked.';
  if (!openRouterKey()) return 'No OpenRouter key is set, so Jev can’t be asked. Add one in Setup.';
  return null;
}

export function estimateAsk(source: Source, plan: Plan, price: Price | null): AskEstimate {
  const requests = sizeOf(source.collectionId, plan);
  const tokens = requests.tokens * calibration(source.collectionId);
  const cost = price ? (tokens * price.prompt + requests.questions * price.completion) / 1_000_000 : null;
  return {
    posts: plan.toAsk.length,
    requests: requests.count,
    reused: plan.reused,
    refusedBefore: plan.refusedBefore,
    costUsd: requests.count === 0 ? 0 : cost,
    seconds: secondsFor(requests.count),
    why: plan.why,
    blocked: blocker(plan),
  };
}
