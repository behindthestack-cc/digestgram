/**
 * The app's scope check, run from stored answers instead of a gateway: its draw, its sizes, its
 * search, its order of reading, its estimate and its offer of a larger sample. Nothing is a copy of
 * them; only the order of the calls is that of `scopeCheck/job.ts`, and a test holds it to that.
 * The database is only read.
 */
import { getConfig } from '../../src/server/config.js';
import type { GroupablePost, PostRow } from '../../src/server/db/scopeChecks.js';
import { REFUSED } from '../../src/server/db/scopeChecks.js';
import { jevSettings } from '../../src/server/pipeline/jev.js';
import { drawOrder } from '../../src/server/scopeCheck/draw.js';
import { groupsOf } from '../../src/server/scopeCheck/groups.js';
import { costFunction } from '../../src/server/scopeCheck/job.js';
import { largerSample } from '../../src/server/scopeCheck/larger.js';
import { makePostQuestion } from '../../src/server/scopeCheck/question.js';
import { choosePosts, readerSettings, readingBudget, readingPosts, stageGroup } from '../../src/server/scopeCheck/reading.js';
import { knownPosts, newMatches, planSearch, searchCosts, searched } from '../../src/server/scopeCheck/search.js';
import { DRAWS, estimateStages, type StageEstimate } from '../../src/server/scopeCheck/secondStage.js';
import { JEV_LIMIT_USD, sampleSizes } from '../../src/server/scopeCheck/sizes.js';
import type { Price } from '../../src/server/selections/estimate.js';
import type { ScopeLimits, ScopeResult } from '../../src/shared/scopeCheck.js';
import { MAX_MATCHES } from '../../src/shared/scopeSearch.js';
import type { Column } from '../../src/shared/questions.js';
import type { Id } from '../../src/shared/types.js';

export interface ReplayInput {
  /** All posts of the collection, each with whether this selection keeps it. */
  posts: GroupablePost[];
  collectionId: Id;
  question: string;
  columns: Column[];
  limits: ScopeLimits;
  /** The search words a check of this question was given. */
  words: string[];
  prices: { jev: Price; chat: Price; reader: Price };
  /** What the gateway charges, which the budget of the reading goes by: for the words and for asking Jev. */
  charged: { words: number; jev: (posts: number, requests: number) => number };
  /** Jev's stored answer; null where it refused. */
  probability: (postId: number) => number | null;
  /** What the second model says of a post. */
  verdict: (postId: number) => boolean;
}

export interface Step {
  rows: PostRow[];
  selectedSize: number;
  leftOutSize: number;
  measurement: {
    state: StageEstimate['state'];
    selected: { posts: number; asked: number; answered: number; matching: number; refused: number; point: number | null; low: number; high: number };
    leftOut: { posts: number; asked: number; answered: number; matching: number; refused: number; point: number | null; low: number; high: number; missed?: boolean; known: number };
    share: { low: number; high: number; point: number | null } | null;
    results: ScopeResult[];
  };
  /** The left-out posts the search found, and whether this was another look: what the estimate takes besides the rows. */
  found: number[];
  again: boolean;
  /** The larger sample the app offers for this one; null when it offers none. */
  larger: { selected: number; leftOut: number; all: boolean } | null;
}

const matching = (r: PostRow): boolean => r.reader ?? (r.probability !== null && r.probability >= 0.5);

/** One check of a selection. `before`: the check this one follows, when the user takes the larger sample. */
export function replayCheck(input: ReplayInput, seed: number, size?: { selected: number; leftOut: number }, before?: Step, options: { draws?: number; offer?: boolean } = {}): Step {
  const cfg = jevSettings(getConfig());
  const postQuestion = makePostQuestion(input.question, input.columns);
  const groups = groupsOf(input.posts);
  const byId = new Map([...groups.selected, ...groups.leftOut].map((p) => [p.postId, p]));
  const limited = size === undefined;
  const ordered = { selected: drawOrder(groups.selected, seed, 'selected'), left_out: drawOrder(groups.leftOut, seed, 'left_out') };
  const known = new Map((before?.rows ?? []).filter((r) => r.probability !== null).map((r) => [r.postId, r.probability!]));
  const lost = new Map((before?.rows ?? []).filter((r) => r.failure !== null && r.place !== null).map((r) => [r.postId, r.failure!]));
  const drawnRead = new Map((before?.rows ?? []).filter((r) => r.reader !== null && r.place !== null).map((r) => [r.postId, r.reader!]));
  const searchedRead = new Map((before?.rows ?? []).filter((r) => r.reader !== null && r.place === null && !drawnRead.has(r.postId)).map((r) => [r.postId, r.reader!]));

  const settled = new Set([...known.keys(), ...lost.keys()]);
  const requests = costFunction(input.collectionId, ordered, postQuestion, cfg, input.prices.jev, settled);
  // The first check of a question asks a model for words; a later one has them.
  const planned = planSearch([], before ? { question: input.question, columns: input.columns, words: input.words } : { question: input.question, columns: input.columns }, postQuestion, groups, seed, input.prices.chat);
  const auto = sampleSizes(groups.selected.length, groups.leftOut.length, requests.cost, JEV_LIMIT_USD - planned.suggestionUsd);
  const selectedSize = Math.min(groups.selected.length, size?.selected ?? auto.selected);
  const leftOutSize = Math.min(groups.leftOut.length, size?.leftOut ?? auto.leftOut);
  const search = { ...planned, words: input.words, suggestions: input.words };

  const sampled = new Set(ordered.left_out.slice(0, leftOutSize).map((p) => p.postId));
  const alike = costFunction(input.collectionId, { selected: [], left_out: ordered.left_out.slice(0, MAX_MATCHES) }, postQuestion, cfg, input.prices.jev, new Set());
  const { places } = searchCosts({
    collectionId: input.collectionId,
    groups,
    search: { ...search, words: before ? input.words : null, ask: planned.ask },
    seed,
    taken: new Set([...sampled, ...settled]),
    unsampled: groups.leftOut.length - leftOutSize,
    perPost: (n) => alike.cost(0, n),
    sampleUsd: requests.cost(selectedSize, leftOutSize),
    limited,
  });

  const answer = (postId: number): Pick<PostRow, 'probability' | 'failure'> => {
    if (known.has(postId)) return { probability: known.get(postId)!, failure: null };
    if (lost.has(postId)) return { probability: null, failure: lost.get(postId)! };
    const probability = input.probability(postId);
    return { probability, failure: probability === null ? REFUSED : null };
  };
  const rows: PostRow[] = (['selected', 'left_out'] as const).flatMap((group) =>
    ordered[group].slice(0, group === 'selected' ? selectedSize : leftOutSize).map(({ postId }, place) => ({ postId, stratum: group, place, ...answer(postId), reader: drawnRead.get(postId) ?? null })),
  );

  const found = searched(input.collectionId, groups, search.words, search.suggestions, search.commonToo).lists;
  const inSample = new Set(rows.map((r) => r.postId));
  const matches = newMatches(found, seed, groups, new Set([...inSample, ...settled]), places);
  const earlier = groups.leftOut.filter(({ postId }) => !inSample.has(postId) && settled.has(postId));
  for (const { postId } of earlier) rows.push({ postId, stratum: 'left_out', place: null, ...answer(postId), reader: drawnRead.get(postId) ?? searchedRead.get(postId) ?? null });
  for (const postId of matches) rows.push({ postId, stratum: 'left_out', place: null, ...answer(postId), reader: null });
  // The order the app reads its stored posts in.
  rows.sort((a, b) => (a.stratum < b.stratum ? -1 : a.stratum > b.stratum ? 1 : (a.place ?? -1) - (b.place ?? -1) || a.postId - b.postId));

  const settings = readerSettings();
  const check = { seed, postQuestion, groups: { selected: groups.selected.length, leftOut: groups.leftOut.length }, selectedSize, leftOutSize };
  // The matches go in requests of their own, after the sample.
  const sample = requests.requests(selectedSize, leftOutSize);
  const asked = matches.filter((id) => !settled.has(id)).length;
  const spentUsd = (before ? 0 : input.charged.words) + input.charged.jev(sample.posts + asked, sample.count + Math.ceil(asked / cfg.maxPostsPerRequest));
  if (settings) {
    const choice = choosePosts(check, rows, byId, { budgetUsd: readingBudget(spentUsd, limited), price: input.prices.reader, perRequest: settings.postsPerRequest, effort: settings.effort });
    const chosen = new Set(choice.rows.map((r) => r.postId));
    for (const row of rows) if (chosen.has(row.postId)) row.reader = searchedRead.get(row.postId) ?? input.verdict(row.postId);
  }

  // Another look after a smaller one.
  const again = before !== undefined && before.measurement.state === 'measured' && (before.selectedSize < selectedSize || before.leftOutSize < leftOutSize);
  const foundIds = [...new Set(found.flat())];
  const { counts, measurement } = measured(input.limits, check.groups, { selectedSize, leftOutSize }, rows, foundIds, again, options.draws);

  let larger: Step['larger'] = null;
  if (options.offer && measurement.results.length > 1) {
    const read = rows.filter((r) => r.reader !== null).length;
    const budget = readingPosts({ reading: JSON.stringify({ planned: read }) } as never, input.prices.reader);
    const offer = largerSample(counts, input.limits, budget);
    if (offer && (offer.selected > selectedSize || offer.leftOut > leftOutSize)) larger = offer;
  }
  return { rows, selectedSize, leftOutSize, found: foundIds, again, measurement, larger };
}

/** What the app shows of these answers: `scopeCheck/view.ts` without the database. */
export function measured(
  limits: ScopeLimits,
  groups: { selected: number; leftOut: number },
  size: { selectedSize: number; leftOutSize: number },
  rows: PostRow[],
  found: number[],
  again: boolean,
  draws = DRAWS,
) {
  const counts = {
    selected: stageGroup(rows, 'selected', groups.selected, size.selectedSize),
    leftOut: stageGroup(rows, 'left_out', groups.leftOut, size.leftOutSize),
    known: knownPosts(rows, found),
    again,
  };
  const m = estimateStages(counts.selected, counts.leftOut, limits, draws, counts.known, again);
  const sampleOf = (group: 'selected' | 'left_out') => {
    const list = rows.filter((r) => r.stratum === group && r.place !== null);
    const answered = list.filter((r) => r.probability !== null);
    return { answered: answered.length, matching: answered.filter(matching).length, refused: list.filter((r) => r.failure === REFUSED).length };
  };
  const [a, b] = [m.selected.point, m.leftOut.point];
  const measurement: Step['measurement'] = {
    state: m.state,
    selected: { posts: counts.selected.posts, asked: counts.selected.asked, ...sampleOf('selected'), ...m.selected },
    leftOut: { posts: counts.leftOut.posts, asked: counts.leftOut.asked, ...sampleOf('left_out'), ...m.leftOut, known: counts.known.matching },
    share: m.share && { ...m.share, point: a !== null && b !== null && a + b > 0 ? a / (a + b) : null },
    results: m.results,
  };

  return { counts, measurement };
}
