// A scope check (#145): a job, and so a run. It draws a sample of the selected and of the left-out
// posts, asks Jev the question for the posts about each, and works out the result by code. It is no
// analysis, changes nothing and holds nothing up.

import { createHash, randomInt } from 'node:crypto';
import { setImmediate as turn } from 'node:timers/promises';
import { getConfig } from '../config.js';
import * as db from '../db.js';
import { addMatchPosts, answersOfPair, checkPosts, checkRecord, checksOf, createCheckRun, readerAnswersOfPair, REFUSED, saveAnswers, saveResult, stands, type CheckRecord, type GroupablePost } from '../db/scopeChecks.js';
import { stopsAll } from '../failureWords.js';
import { decide } from '../llm.js';
import { buildBatches, failureWords, jevSettings, type JevInput, type JevSettings } from '../filter/jev.js';
import { runCheckJob } from './runCheck.js';
import type { RunLedger } from '../runs.js';
import { openRouterKey } from '../secrets.js';
import { costOfRequests, roughTokens, tokenPrice, type Price } from '../selections/estimate.js';
import { appVersion } from '../version.js';
import { mapPool } from '../util.js';
import { changesOf, fromFindingsOf } from '../../shared/madeFrom.js';
import { type ScopeEstimate, type ScopeGroup, type ScopeLimits } from '../../shared/scopeCheck.js';
import { MAX_MATCHES } from '../../shared/scopeSearch.js';
import { MAX_DRAW } from '../../shared/trials.js';
import { countWords } from '../../shared/words.js';
import type { Id } from '../../shared/types.js';
import { suggestionUsd } from './suggest.js';
import { defaultReader } from '../questions/snapshotFor.js';
import { drawOrder, drawKey, type SampledGroup } from './draw.js';
import { mixByOrigin } from '../questions/mix.js';
import { newMatches, planSearch, runSearch, sameWords, searchCosts, storedSearch, type SearchPlan } from './search.js';
import { type Groups } from './groups.js';
import { factsOf } from './facts.js';
import { postCost } from './postCost.js';
import { buildCheckRequest, makePostQuestion, parseCheckAnswers, SCOPE_WORDING } from './question.js';
import type { CheckRequest } from './request.js';
import { jevLimit, sampleSizes } from './sizes.js';
import { isMeasured, unjudgedMeasurement } from './view.js';
import { budgetOf, keepLeft, leftOf, leftPostsOf, mostPosts, readingUsd, readUnclear, UNPRICED_POSTS, unread } from './reading.js';
import type { ReaderSettings } from '../filter/secondReader.js';
import { scopeValues } from './values.js';

const NO_KEY = 'No OpenRouter key is set, so Jev can’t be asked. Add one in Setup.';
const BY_HAND = 'This selection was chosen from findings, so it left nothing out by Jev that a check could ask about. Make a check of the selection the findings came from.';
const JEV_OFF = 'Jev is switched off in the config file, so no post can be asked.';

const pairKey = (postQuestion: string, model: string): string => createHash('sha256').update(JSON.stringify([postQuestion, model, SCOPE_WORDING])).digest('hex');

export type Refusal = { ok: false; error: string; status: number };
const refuse = (error: string, status = 400): Refusal => ({ ok: false, error, status });

/** What of a selection a check can't be made of; null when it can. */
export function unfit(selectionId: Id): Refusal | null {
  const selection = db.selectionRecord(selectionId);
  if (!selection) return refuse('Selection not found.', 404);
  if (selection.status === 'being_made') return refuse('This selection is still being made. Try again when it is done.');
  const snapshot = db.selectionSnapshot(selectionId);
  if (fromFindingsOf(snapshot)) return refuse(BY_HAND);
  if (changesOf(snapshot)) return refuse('The check isn’t possible for a group of a comparison: it has no criteria of its own to check.');
  return null;
}

const blocker = (cfg: JevSettings): string | null => (!cfg.enabled ? JEV_OFF : !openRouterKey() ? NO_KEY : null);

const input = (p: GroupablePost): JevInput => ({ key: String(p.postId), channel: p.channel, text: p.text });

/** What the requests for a sample will cost, from the tokens of its real texts. */
export function costFunction(collectionId: Id, ordered: Record<SampledGroup, GroupablePost[]>, postQuestion: string, cfg: JevSettings, price: Price | null, settled: Pick<Set<number>, 'has'>) {
  const probe = buildCheckRequest([], postQuestion, cfg);
  const overhead = roughTokens(JSON.stringify(probe.state));
  /** Running sums of the tokens, the characters and the posts to ask, for the first n posts of a group. */
  const sums = (posts: GroupablePost[]) => {
    const tokens = [0];
    const chars = [0];
    const asked = [0];
    for (const p of posts) {
      const ask = !settled.has(p.postId);
      const one = ask ? postCost(p, cfg) : null;
      tokens.push(tokens.at(-1)! + (one?.tokens ?? 0));
      chars.push(chars.at(-1)! + (one?.chars ?? 0));
      asked.push(asked.at(-1)! + (ask ? 1 : 0));
    }
    return { tokens, chars, asked };
  };
  let cache: Record<SampledGroup, ReturnType<typeof sums>> | null = null;
  const requests = (a: number, b: number) => {
    cache ??= { selected: sums(ordered.selected), left_out: sums(ordered.left_out) };
    const posts = cache.selected.asked[a]! + cache.left_out.asked[b]!;
    const chars = cache.selected.chars[a]! + cache.left_out.chars[b]!;
    const count = posts === 0 ? 0 : Math.max(Math.ceil(posts / cfg.maxPostsPerRequest), Math.ceil(chars / cfg.maxCharsPerRequest));
    return { posts, count, tokens: cache.selected.tokens[a]! + cache.left_out.tokens[b]! + overhead * count };
  };
  return {
    requests,
    cost: (a: number, b: number): number | null => {
      if (!price) return null;
      const r = requests(a, b);
      return costOfRequests(collectionId, r.tokens, r.posts, price);
    },
  };
}

interface Planned {
  /** The borders between the results, the most it may cost and the second model: the project's or the app's. */
  limits: ScopeLimits;
  limitUsd: number;
  reader: ReaderSettings | null;
  collectionId: Id;
  projectId: Id;
  columns: CheckRequest['columns'];
  madeQuestion: string;
  postQuestion: string;
  key: string;
  cfg: JevSettings;
  groups: Groups;
  seed: number;
  ordered: Record<SampledGroup, GroupablePost[]>;
  sizes: { selected: number; leftOut: number; smaller: boolean };
  /** What earlier attempts left of the limit, where this one goes on from a check whose second model stopped. */
  leftUsd?: number;
  leftPosts?: number;
  /** The app chose the sizes, so the check may not cost more than its limit; false when the user asked for a size. */
  limited: boolean;
  known: Map<number, number>;
  requests: ReturnType<typeof costFunction>;
  search: SearchPlan;
  /** The posts that a change of the words doesn't ask again although they have no answer, with why they have none. */
  lost: Map<number, string>;
  /** What the suggestion and the matches will cost at most; null without Jev's price. */
  searchUsd: number | null;
  /** How many matches the search can add to a sample at most, whichever posts are drawn for it. */
  matches: number;
  /** What the second model said of posts of this pair before (#147). */
  read: ReturnType<typeof readerAnswersOfPair>;
  readerModel: string;
  readerPrice: Price | null;
}

/** Of a sample whose check stopped at the limit before it asked them. */
const NOT_ASKED = 'not_asked';

/** The check whose sample stays: other words for a measured check, so that only new matches are asked. */
function baseOf(earlier: CheckRecord[], request: CheckRequest, limited: boolean): CheckRecord | undefined {
  const otherWords = limited && (request.words !== undefined || request.commonToo !== undefined);
  return earlier.find((c) => otherWords && c.status === 'done' && isMeasured(c) && (request.seed ?? c.seed) === c.seed);
}

/** The posts of the sample that stays which have no answer, with why: a change of the words doesn't ask them again. */
function lostOf(base: CheckRecord | undefined, known: Map<number, number>): Map<number, string> {
  return new Map(
    (base ? checkPosts(base.id) : [])
      .filter((r) => !known.has(r.postId) && (r.place !== null || r.failure === REFUSED))
      .map((r) => [r.postId, r.failure ?? NOT_ASKED]),
  );
}

/** Whether a check answers the request: the same words and seed, and no sample smaller than asked for. */
const covers = (c: CheckRecord, request: CheckRequest): boolean =>
  sameWords(c, request) &&
  (request.seed === undefined || request.seed === c.seed) &&
  (request.selected === undefined || Math.min(request.selected, c.groups.selected) <= c.selectedSize) &&
  (request.leftOut === undefined || Math.min(request.leftOut, c.groups.leftOut) <= c.leftOutSize);

/**
 * The attempt that the next one goes on from: with its sample, and with no more than it left. Without
 * this a sample could be drawn larger, because the posts answered before cost nothing.
 */
const stoppedOf = (earlier: CheckRecord[], request: CheckRequest): CheckRecord | undefined => earlier.find((c) => leftOf(c) !== undefined && covers(c, request));

/** What an attempt that goes on keeps to: what was left, also where the user chose the sizes of the first. */
const goingOn = (stopped: CheckRecord | undefined, limited: boolean): Pick<Planned, 'limited' | 'leftUsd' | 'leftPosts'> =>
  stopped ? { limited: true, leftUsd: leftOf(stopped), leftPosts: leftPostsOf(stopped) } : { limited };

function sizesOf(groups: Groups, request: CheckRequest, base: CheckRecord | undefined, limited: boolean, auto: Planned['sizes']): Planned['sizes'] {
  return {
    selected: Math.min(groups.selected.length, request.selected ?? base?.selectedSize ?? auto.selected),
    leftOut: Math.min(groups.leftOut.length, request.leftOut ?? base?.leftOutSize ?? auto.leftOut),
    smaller: limited && (base?.smaller ?? auto.smaller),
  };
}

/** Everything a start and an estimate share. `seed` is that of the request or of the last check of the pair. */
function plan(selectionId: Id, request: CheckRequest, price: Price | null, chatPrice: Price | null, readerPrice: Price | null, estimate = false): Planned {
  const selection = db.selectionRecord(selectionId)!;
  const cfg = jevSettings(getConfig());
  const madeQuestion = makePostQuestion(request.question, request.columns);
  const postQuestion = request.postQuestion ?? madeQuestion;
  const key = pairKey(postQuestion, cfg.model);
  const facts = factsOf(selectionId);
  const { groups } = facts;
  const { own, limits, limitUsd, reader } = scopeValues(selection.projectId);
  const earlier = checksOf(selectionId, key);
  const limited = request.selected === undefined && request.leftOut === undefined;
  const stopped = stoppedOf(earlier, request);
  const base = stopped ?? baseOf(earlier, request, limited);
  const seed = request.seed ?? (base ?? earlier[0])?.seed ?? (estimate ? facts.seed : randomInt(1, MAX_DRAW));
  const mixedDraw = (posts: GroupablePost[], group: SampledGroup) => mixByOrigin(drawOrder(posts, seed, group), (p) => p.origins);
  const ordered = { selected: mixedDraw(groups.selected, 'selected'), left_out: mixedDraw(groups.leftOut, 'left_out') };
  const known = answersOfPair(selectionId, key);
  const lost = lostOf(base, known);
  const settled = new Set([...known.keys(), ...lost.keys()]);
  const requests = costFunction(selection.collectionId, ordered, postQuestion, cfg, price, settled);
  const spending = goingOn(stopped, limited);
  const jevUsd = jevLimit(spending.leftUsd ?? limitUsd);
  const search = planSearch(earlier, request, postQuestion, groups, seed, chatPrice, jevUsd, own.words);
  const auto = sampleSizes(groups.selected.length, groups.leftOut.length, requests.cost, jevUsd - search.suggestionUsd, own);
  const sizes = sizesOf(groups, request, base, limited, auto);
  const sampled = new Set(ordered.left_out.slice(0, sizes.leftOut).map((p) => p.postId));
  // The matches aren't known yet: as many posts of the draw stand for them.
  const alike = costFunction(selection.collectionId, { selected: [], left_out: ordered.left_out.slice(0, MAX_MATCHES) }, postQuestion, cfg, price, new Set());
  const costs = searchCosts({
    collectionId: selection.collectionId,
    groups,
    search,
    seed,
    settled,
    sampled,
    unsampled: groups.leftOut.length - sizes.leftOut,
    perPost: (n) => alike.cost(0, n),
    sampleUsd: requests.cost(sizes.selected, sizes.leftOut),
    jevUsd,
    limited: spending.limited,
  });
  return {
    limits,
    limitUsd,
    reader,
    collectionId: selection.collectionId, projectId: selection.projectId, columns: request.columns, madeQuestion, postQuestion, key, cfg, groups, seed, ordered, sizes, ...spending, known, requests,
    search: { ...search, places: costs.places },
    lost,
    searchUsd: costs.usd,
    matches: costs.atMost,
    readerModel: reader?.model ?? '',
    read: readerAnswersOfPair(selectionId, key, reader?.model ?? ''),
    readerPrice,
  };
}

/** A check that is there and answers the request: a running one, or a finished one that is large enough. */
function there(selectionId: Id, key: string, request: CheckRequest): CheckRecord | null {
  const checks = checksOf(selectionId, key).filter(stands);
  const reader = () => scopeValues(db.selectionRecord(selectionId)!.projectId).reader;
  const running = checks.find((c) => c.status === 'running');
  if (running) return running;
  return (
    checks.find(
      (c) =>
        covers(c, request) &&
        // Jev's answers are there already, so only what the second model has left is asked.
        !(unread(c) && reader()) &&
        c.status === 'done' &&
        isMeasured(c),
    ) ?? null
  );
}

export type StartResult = { ok: true; runId: Id; checkId: Id; existing: boolean } | Refusal;

export function startScopeCheck(selectionId: Id, request: CheckRequest, price: Price | null, chatPrice: Price | null, readerPrice: Price | null = null, auto = false): StartResult {
  const bad = unfit(selectionId);
  if (bad) return bad;
  const cfg = jevSettings(getConfig());
  const postQuestion = request.postQuestion ?? makePostQuestion(request.question, request.columns);
  const found = there(selectionId, pairKey(postQuestion, cfg.model), request);
  // A running one holds the pair until it is done: other words can't be searched beside it.
  if (found?.status === 'running' && !sameWords(found, request)) return refuse('This question is being checked. Search other words when it is done.', 409);
  if (found) return { ok: true, runId: found.runId, checkId: found.id, existing: true };
  const blocked = blocker(cfg);
  if (blocked) return refuse(blocked);

  const p = plan(selectionId, request, price, chatPrice, readerPrice);
  const posts = (['selected', 'left_out'] as const).flatMap((group) =>
    p.ordered[group].slice(0, group === 'selected' ? p.sizes.selected : p.sizes.leftOut).map((post, place) => ({
      postId: post.postId,
      stratum: group as ScopeGroup,
      place,
      probability: p.known.get(post.postId) ?? null,
      failure: p.lost.get(post.postId) ?? null,
      reader: p.read.drawn.get(post.postId) ?? null,
    })),
  );
  const asked = p.requests.requests(p.sizes.selected, p.sizes.leftOut);
  const stats = db.emptyStats();
  stats.appVersion = appVersion();
  stats.models = { planner: '', filter: '', writer: '', jev: cfg.model, ...(p.readerModel ? { reader: p.readerModel } : {}) };
  stats.funnel.postsFetched = p.groups.selected.length + p.groups.leftOut.length + p.groups.notSampled.total;
  const sampleUsd = p.requests.cost(p.sizes.selected, p.sizes.leftOut);
  stats.estimate = { posts: asked.posts, requests: asked.count, reused: posts.length - asked.posts, costUsd: sampleUsd === null ? null : sampleUsd + (p.searchUsd ?? 0) };
  const { runId, checkId } = createCheckRun({
    projectId: p.projectId,
    collectionId: p.collectionId,
    selectionId,
    stats,
    check: {
      question: request.question,
      columns: request.columns,
      madeQuestion: p.madeQuestion,
      postQuestion: p.postQuestion,
      pairKey: p.key,
      seed: p.seed,
      selectedSize: p.sizes.selected,
      leftOutSize: p.sizes.leftOut,
      smaller: p.sizes.smaller,
      model: cfg.model,
      wording: SCOPE_WORDING,
      readerModel: p.readerModel,
      limits: p.limits,
      groups: { selected: p.groups.selected.length, leftOut: p.groups.leftOut.length, notSampled: p.groups.notSampled },
      auto,
    },
    posts,
  });
  runCheckJob(runId, (ledger) => ask(ledger, checkId, p, auto));
  return { ok: true, runId, checkId, existing: false };
}

/**
 * How many posts the second model reads at most and what that costs: it is known which only once
 * Jev has answered, so as many as fit into what is left, and no more than the samples hold. Where the
 * limit is one of posts, the left-out posts beside the sample that it can read count too.
 */
function readingAtMost(p: Planned, spentUsd: number): { posts: number; usd: number | null; tokens: number } {
  const settings = p.reader;
  // Neither what it read before nor what Jev refused is read.
  const open = ({ postId }: GroupablePost) => !p.read.drawn.has(postId) && !p.read.searched.has(postId) && !p.lost.has(postId);
  const sampleOf = ({ selected, leftOut }: { selected: number; leftOut: number }) => [...p.ordered.selected.slice(0, selected), ...p.ordered.left_out.slice(0, leftOut)].filter(open);
  const sampled = sampleOf(p.sizes);
  const most = settings ? mostPosts(settings.model, p.limited, p.leftPosts) : undefined;
  if (settings && most !== undefined) {
    // How far the cost cuts a sample hangs on the posts it draws, and the check draws others: any post can be in one.
    const drawn = p.sizes.smaller && p.known.size === 0 ? sampleOf({ selected: Infinity, leftOut: Infinity }) : sampled;
    const beside = p.ordered.left_out.slice(p.sizes.leftOut).filter(open);
    const answered = beside.filter(({ postId }) => p.known.has(postId));
    // The matches aren't known yet: as many posts of the draw stand for them.
    const matches = beside.filter(({ postId }) => !p.known.has(postId)).slice(0, p.matches);
    const posts = [...new Set([...drawn, ...answered, ...matches])].slice(0, most);
    return { posts: posts.length, usd: 0, tokens: readingUsd(posts, p.postQuestion, tokenPrice(settings.model), settings.postsPerRequest, settings.effort) };
  }
  if (!settings || sampled.length === 0) return { posts: 0, usd: 0, tokens: 0 };
  if (!p.readerPrice) return { posts: Math.min(sampled.length, UNPRICED_POSTS), usd: null, tokens: 0 };
  const all = readingUsd(sampled, p.postQuestion, p.readerPrice, settings.postsPerRequest, settings.effort);
  const usd = Math.min(all, budgetOf({ ...p, spentUsd }));
  return { posts: Math.floor((sampled.length * usd) / all), usd, tokens: 0 };
}

/** Jev's sample for `sampleUsd`, the search and the reading together. On the subscription, the suggestion of search words and the reading take tokens. */
function pricedAll(p: Planned, sampleUsd: number | null): { costUsd: number | null; reading: ReturnType<typeof readingAtMost>; tokens: { tokens?: number } } {
  const jevUsd = sampleUsd === null ? null : sampleUsd + (p.searchUsd ?? 0);
  const reading = readingAtMost(p, jevUsd ?? 0);
  const words = p.search.ask ? suggestionUsd(p.search.ask, tokenPrice(defaultReader())) : 0;
  const tokens = Math.round(words + reading.tokens);
  return { costUsd: jevUsd === null || reading.usd === null ? null : jevUsd + reading.usd, reading, tokens: tokens > 0 ? { tokens } : {} };
}

export function estimateScopeCheck(selectionId: Id, request: CheckRequest, price: Price | null, chatPrice: Price | null, readerPrice: Price | null = null): { ok: true; estimate: ScopeEstimate } | Refusal {
  const bad = unfit(selectionId);
  if (bad) return bad;
  const p = plan(selectionId, request, price, chatPrice, readerPrice, true);
  const asked = p.requests.requests(p.sizes.selected, p.sizes.leftOut);
  const sampleUsd = asked.count === 0 ? 0 : p.requests.cost(p.sizes.selected, p.sizes.leftOut);
  const { costUsd, reading, tokens } = pricedAll(p, sampleUsd);
  return {
    ok: true,
    estimate: {
      postQuestion: p.madeQuestion,
      selected: p.sizes.selected,
      leftOut: p.sizes.leftOut,
      posts: p.sizes.selected + p.sizes.leftOut,
      reused: p.sizes.selected + p.sizes.leftOut - asked.posts,
      requests: asked.count,
      costUsd,
      readsUpTo: reading.posts,
      ...tokens,
      smaller: p.sizes.smaller,
      blocked: blocker(p.cfg),
    },
  };
}

/** What the posts of a larger sample that aren't answered yet would cost, with the check's own words. */
export function costOfLarger(check: CheckRecord, size: { selected: number; leftOut: number }, price: Price | null, chatPrice: Price | null, readerPrice: Price | null = null): { costUsd: number | null; tokens?: number; readsUpTo?: number } {
  const { words = [], commonToo } = storedSearch(check) ?? {};
  const own = words.length > 0 ? { words, commonToo } : {};
  const p = plan(check.selectionId, { question: check.question, columns: check.columns, postQuestion: check.postQuestion, seed: check.seed, ...size, ...own }, price, chatPrice, readerPrice);
  const { costUsd, reading, tokens } = pricedAll(p, p.requests.cost(p.sizes.selected, p.sizes.leftOut));
  return { costUsd, ...tokens, ...(reading.tokens > 0 ? { readsUpTo: reading.posts } : {}) };
}

/** The check to show of these, the newest first: the running one, else the newest with a result, else the newest. */
const toShow = (checks: CheckRecord[]): CheckRecord | null =>
  checks.find((c) => c.status === 'running') ?? checks.find((c) => c.status === 'done' && isMeasured(c)) ?? checks[0] ?? null;

// A check of the selection's criteria is of a digest, never of a question however close.
const ofQuestions = (selectionId: Id): CheckRecord[] => checksOf(selectionId).filter((c) => c.about === 'question' && stands(c));

/** The check of a selection that asked this question, also with a sentence the user wrote for it. */
export function checkFor(selectionId: Id, request: CheckRequest): CheckRecord | null {
  const made = makePostQuestion(request.question, request.columns);
  return toShow(ofQuestions(selectionId).filter((c) => (request.postQuestion ? c.postQuestion === request.postQuestion : c.postQuestion === made || c.madeQuestion === made)));
}

/** The check of a selection to show beside a question: one that asked this, or one of an earlier question. */
export function findCheck(selectionId: Id, request: CheckRequest): { ok: true; check: CheckRecord | null; matches: boolean } | Refusal {
  if (!db.selectionRecord(selectionId)) return refuse('Selection not found.', 404);
  const own = checkFor(selectionId, request);
  return { ok: true, check: own ?? toShow(ofQuestions(selectionId)), matches: own !== null };
}

async function ask(ledger: RunLedger, checkId: Id, p: Planned, auto: boolean): Promise<void> {
  ledger.phase('jev');
  // The words first: what they cost counts towards the limit, and their matches are asked with the sample.
  const search = await runSearch(ledger, checkId, p.collectionId, p.search, p.groups);
  await turn();
  if (ledger.cancelRequested()) return ledger.cancelled();
  const sampled = new Set(checkPosts(checkId).map((r) => r.postId));
  const matches = newMatches(search.found, p.seed, p.groups, new Set([...sampled, ...p.known.keys(), ...p.lost.keys()]), p.search.places);
  // Every answer the pair has about a left-out post goes with the check: what is known to match stays known.
  const earlier = p.groups.leftOut.filter(({ postId }) => !sampled.has(postId) && (p.known.has(postId) || p.lost.has(postId)));
  addMatchPosts(checkId, [
    ...earlier.map(({ postId }) => ({ postId, probability: p.known.get(postId) ?? null, failure: p.lost.get(postId) ?? null, reader: p.read.drawn.get(postId) ?? p.read.searched.get(postId) ?? null })),
    ...matches.map((postId) => ({ postId, probability: null, failure: null, reader: null })),
  ]);
  await turn();
  const byPost = new Map([...p.groups.selected, ...p.groups.leftOut].map((post) => [post.postId, post]));
  await turn();
  // In the order of the draw, so that a request that fails takes away a random part.
  const open = checkPosts(checkId)
    .filter((row) => row.probability === null && row.failure === null)
    .map((row) => ({ post: byPost.get(row.postId)!, match: row.place === null, key: drawKey(p.seed, row.stratum as SampledGroup, byPost.get(row.postId)!) }))
    .sort((a, b) => (a.key < b.key ? -1 : 1));
  // The matches in requests of their own, after the sample: at the limit they give way first.
  const batches = [false, true].flatMap((match) => buildBatches(open.filter((o) => o.match === match).map((o) => input(o.post)), p.cfg));
  await turn();
  ledger.event('log', 'info', `Asking Jev about ${countWords(open.length, 'post')} in ${countWords(batches.length, 'request')}.`);
  let calls = 0;
  let failures = 0;
  let why = '';
  let underWay = 0;
  let spentUsd = search.costUsd;
  const keep = () => p.leftUsd !== undefined && keepLeft(checkId, p.leftUsd - spentUsd, p.leftPosts);
  keep();
  let dearestUsd = 0;
  let limitReached = false;
  let refused = false;
  const askBatch = async (batch: JevInput[], i: number) => {
    if (ledger.cancelRequested() || refused) return;
    // The sizes keep to the limit by the listed price; what is charged may be more.
    limitReached ||= p.limited && spentUsd + (underWay + 1) * dearestUsd > (p.leftUsd ?? p.limitUsd);
    if (limitReached) return;
    const req = buildCheckRequest(batch, p.postQuestion, p.cfg);
    let res: Awaited<ReturnType<typeof decide>>;
    underWay++;
    try {
      res = await decide({ model: p.cfg.model, state: req.state, questions: req.questions });
    } catch (err) {
      failures++;
      why = failureWords(err);
      refused ||= stopsAll(err);
      saveAnswers(checkId, batch.map((b) => ({ postId: Number(b.key), probability: null, failure: 'jev_error' })));
      ledger.event('jev', 'warn', `Jev batch ${i + 1}/${batches.length} failed: ${why}.`);
      ledger.checkpoint();
      return;
    } finally {
      underWay--;
    }
    calls++;
    spentUsd += res.usage.costUsd;
    dearestUsd = Math.max(dearestUsd, res.usage.costUsd);
    ledger.chargeJev(1, res.usage);
    saveAnswers(
      checkId,
      [...parseCheckAnswers(res.answers, req.keys)].map(([key, probability]) => ({
        postId: Number(key),
        probability,
        failure: probability === null ? REFUSED : null,
      })),
    );
    keep();
    ledger.event('jev', 'info', `Jev batch ${i + 1}/${batches.length}: ${batch.length} posts answered`);
    ledger.checkpoint();
  };
  // A check that started by itself sends one request first: the others go only when it is still
  // wanted once that one is back. Where words were asked for, that was the first request.
  const alone = auto && !p.search.ask ? Math.min(1, batches.length) : 0;
  for (let i = 0; i < alone; i++) await askBatch(batches[i]!, i);
  // One nobody asked for takes half of the app's requests at once, so that readers aren't slowed by it.
  const atOnce = Math.max(1, Math.floor(getConfig().llm.maxConcurrency / (auto ? 2 : 1)));
  await mapPool(batches.slice(alone), atOnce, (batch, i) => askBatch(batch, i + alone));
  if (ledger.cancelRequested()) return ledger.cancelled();
  if (limitReached) {
    ledger.event('jev', 'warn', `The check stopped asking before it cost more than ${p.limitUsd} USD. The other posts are without an answer.`);
  }
  if (calls === 0 && failures > 0) {
    return ledger.fail(`Jev couldn’t be asked: every request failed, because ${why}. Check the key and the credit in Setup.`);
  }
  // As Jev's requests: one nobody asked for takes half of them.
  const reader = p.reader && { ...p.reader, concurrency: Math.max(1, Math.floor(p.reader.concurrency / (auto ? 2 : 1))) };
  await readUnclear(ledger, { checkId, posts: [...byPost.values()], price: p.readerPrice, spentUsd, limited: p.limited, limitUsd: p.limitUsd, leftUsd: p.leftUsd, leftPosts: p.leftPosts, settings: reader, searched: p.read.searched });
  if (ledger.cancelRequested()) return ledger.cancelled();
  const check = checkRecord(checkId);
  if (!check) return ledger.fail('The selection was deleted while it was checked.');
  await turn();
  saveResult(checkId, unjudgedMeasurement(check));
  await turn();
  ledger.done('The scope check is done');
}
