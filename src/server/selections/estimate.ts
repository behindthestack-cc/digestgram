// What asking Jev will cost and how long it takes, worked out from the requests that will be sent.

import { getConfig } from '../config.js';
import * as db from '../db.js';
import { refreshOfCollection } from '../db/refreshLine.js';
import { createHash } from 'node:crypto';
import { Kept, textsOfCollection } from './kept.js';
import { listModels } from '../llm.js';
import { buildBatches, buildRequest, type JevInput, type JevSettings } from '../filter/jev.js';
import type { FilterBrief } from '../filter/brief.js';
import { openRouterKey } from '../secrets.js';
import type { AskEstimate } from '../../shared/newSelection.js';
import { valueOf } from '../../shared/snapshotValue.js';
import type { Id } from '../../shared/types.js';
import type { Plan } from './plan.js';
import { requestSettings } from './question.js';
import type { Source } from './source.js';
import { heldAtStop } from '../stop.js';
import { onSubscription } from '../../shared/subscription.js';
import type { CostRange } from '../../shared/questionForm.js';

/** Dollars per million tokens. */
export interface Price {
  prompt: number;
  completion: number;
  /** Dollars a request costs by itself; only a count of tokens has it. */
  perRequest?: number;
}

/** What Claude Code adds of its own to each request: 500 to 700 tokens as tried. */
const OWN_TOKENS = 600;

/**
 * A dollar a token for a model on the Claude subscription and nothing for any other: a function that
 * prices a piece of work, run with this, counts the tokens it takes on the subscription (#179).
 */
export function tokenPrice(model: string): Price {
  const here = onSubscription(model) ? 1 : 0;
  return { prompt: here * 1_000_000, completion: here * 1_000_000, perRequest: here * OWN_TOKENS };
}

/** A range of dollars with the tokens counted beside it; unchanged where nothing is asked on the subscription. */
export const withTokens = <T extends CostRange>(cost: T, { costUsd: low, costHighUsd: high }: CostRange): T =>
  high ? { ...cost, tokens: Math.round(low!), tokensHigh: Math.round(high) } : cost;

const PRICE_WAIT_MS = 5000;

/** The model's price in the endpoint's list; null when the list or the price isn't to be had. */
export const jevPrice = (model: string): Promise<Price | null> => priceOf(model, 'decisions');

/** The same for a model of either list: the decision models, or the chat models that read. */
export async function priceOf(model: string, kind: 'chat' | 'decisions'): Promise<Price | null> {
  // The plan pays for it: a price that is known to be nothing, not one that isn't known.
  if (onSubscription(model)) return { prompt: 0, completion: 0 };
  let timer: NodeJS.Timeout | undefined;
  try {
    const wait = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('no list of models')), PRICE_WAIT_MS);
    });
    const lists = await Promise.race([listModels(), wait]);
    const found = lists[kind].find((m) => m.id === model);
    // A price of 0 or less says nothing: some endpoints list that for prices that aren't fixed.
    if (!found?.promptPrice || found.promptPrice <= 0) return null;
    // Jev's answers cost next to nothing; most of what a chat model costs is its answer.
    if (kind === 'chat' && !((found.completionPrice ?? 0) > 0)) return null;
    return { prompt: found.promptPrice, completion: Math.max(0, found.completionPrice ?? 0) };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    await heldAtStop(); // the wait for the list has its own time limit
  }
}

/** Tokens per character, by script. */
export interface TokensPerLetter {
  latin: number;
  cyrillic: number;
  arabic: number;
  other: number;
}

/**
 * Tokens per character by script, to weigh the text of a request before it is corrected by what the
 * collection's walk was charged. Worked out from what `jev-1.14` charged for walks in Russian and in
 * Persian: a Cyrillic or Arabic letter takes about three times as many tokens as a Latin one.
 */
const JEV_TOKENS: TokensPerLetter = { latin: 0.275, cyrillic: 0.87, arabic: 0.84, other: 0.7 };

export const roughTokens = (text: string): number => tokensBy(JEV_TOKENS, text);

export function tokensBy(per: TokensPerLetter, text: string): number {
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
  return latin * per.latin + cyrillic * per.cyrillic + arabic * per.arabic + other * per.other;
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
db.whenCollectionGoes((id) => calibrations.delete(id));
const requestSizes = new Kept<ReturnType<typeof requestsOf>>(12);

/** `requestsOf` for posts of a collection, worked out once: moving a threshold asks the same posts. */
function sizeOf(collectionId: Id, plan: Pick<Plan, 'toAsk' | 'brief' | 'jev'>): ReturnType<typeof requestsOf> {
  const { relevanceThreshold, minSignal, ...jev } = plan.jev;
  const key = createHash('sha1')
    .update(JSON.stringify([collectionId, plan.brief, jev]))
    .update(plan.toAsk.map((p) => p.postId).join(','))
    .digest('hex');
  return requestSizes.get(key, () => requestsOf(plan.toAsk, plan.brief, plan.jev));
}

/**
 * How many tokens the walk of this collection was charged for each token that `roughTokens` counts
 * in its requests; 1 when it asked nothing. What nobody recorded of an old walk's requests is taken
 * from the config: that is good enough for an estimate, which decides nothing about an answer.
 */
export function calibration(collectionId: Id): number {
  const cached = calibrations.get(collectionId);
  if (cached !== undefined) return cached;
  // A refresh was charged only for what nobody had asked before, which says nothing about all its posts (#161).
  const refreshed = refreshOfCollection(collectionId);
  if (refreshed) return db.collectionStatus(refreshed.id) === null ? 1 : calibration(refreshed.id);
  const walk = db.walkOfCollection(collectionId);
  if (!walk || walk.inputTokens === 0) return 1;
  const snapshot = db.selectionSnapshot(walk.selectionId);
  const { topicStatement, coverage, filterRules } = snapshot?.criteria ?? {};
  const brief = { topicStatement: valueOf(topicStatement) ?? '', coverage: valueOf(coverage) ?? [], filterRules: valueOf(filterRules) ?? [] };
  const texts = textsOfCollection(collectionId);
  const asked = db
    .selectionPostRows(walk.selectionId)
    .filter((r) => r.prefilter === 'keep' && r.jev && r.jev.reason !== 'jev_error')
    .map((r) => ({ key: String(r.postId), ...texts.get(r.postId)! }));
  const rough = requestsOf(asked, brief, requestSettings(snapshot, { model: '', relevanceThreshold: 0, minSignal: 0 })).tokens;
  const factor = rough > 0 ? Math.min(3, Math.max(1 / 3, walk.inputTokens / rough)) : 1;
  // A walk that is still going is charged for more later.
  if (db.collectionStatus(collectionId) !== 'being_made') calibrations.set(collectionId, factor);
  return factor;
}

/** Dollars for requests that hold these tokens by `roughTokens` and these questions; null without a price. */
export function costOfRequests(collectionId: Id, roughly: number, questions: number, price: Price | null): number | null {
  return price ? (roughly * calibration(collectionId) * price.prompt + questions * price.completion) / 1_000_000 : null;
}

const DEFAULT_SECONDS_PER_REQUEST = 3;

function secondsFor(requests: number): number {
  const concurrency = Math.max(1, getConfig().llm.maxConcurrency);
  const each = db.secondsPerJevRequest(concurrency) ?? DEFAULT_SECONDS_PER_REQUEST;
  return Math.ceil(Math.ceil(requests / concurrency) * each);
}

/** What stands in the way of asking; null when nothing does. */
export function blocker(plan: Pick<Plan, 'toAsk' | 'jev'>): string | null {
  if (plan.toAsk.length === 0) return null;
  if (!plan.jev.enabled) return 'Jev is switched off in the config file, so no post can be asked.';
  if (!openRouterKey()) return 'No OpenRouter key is set, so Jev can’t be asked. Add one in Setup.';
  return null;
}

export function estimateAsk(
  source: Pick<Source, 'collectionId'>,
  plan: Pick<Plan, 'toAsk' | 'brief' | 'jev' | 'reused' | 'refusedBefore' | 'why'>,
  price: Price | null,
): AskEstimate {
  const requests = sizeOf(source.collectionId, plan);
  const cost = costOfRequests(source.collectionId, requests.tokens, requests.questions, price);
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
