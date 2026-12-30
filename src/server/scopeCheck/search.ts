// The search of a scope check (#146): which words, what they find, and which of the left-out matches
// Jev is asked about. The matches are counted apart from the random sample and never enter the
// estimate; they only raise the lower end of what was left out.

import { askedPosts, REFUSED, saveSearch, type CheckRecord, type GroupablePost, type PostRow } from '../db/scopeChecks.js';
import { foundByEach, foundByEachInTurns } from '../db/postSearch.js';
import type { RunLedger } from '../runs.js';
import type { Price } from '../selections/estimate.js';
import { isMatch, MATCHES_FROM } from '../../shared/scopeCheck.js';
import { MAX_EXAMPLES, MAX_MATCHES, MAX_OWN_WORDS, TOO_COMMON_SHARE, type ScopeExample, type SearchView, type SearchWordView } from '../../shared/scopeSearch.js';
import type { Id } from '../../shared/types.js';
import { drawKey } from './draw.js';
import type { KnownPosts } from './estimate.js';
import { examplesOf } from './examples.js';
import type { Groups } from './groups.js';
import type { CheckRequest } from './request.js';
import { BANDS, bandOf, surelyMatching, type SaidBand } from './secondStage.js';
import { askForWords, suggestionUsd, suggestRequest } from './suggest.js';
import { searchTerm, uniqueWords } from './words.js';

/** What a check stores of its search. */
export interface StoredSearch {
  words: string[];
  /** What the model suggested, whether or not it is still among the words. */
  suggestions: string[];
  commonToo: string[];
  /** The model was paid for words or the user wrote some: the model isn't asked for this pair again. */
  answered: boolean;
  note: string | null;
  /** Null until the collection was searched. */
  counts: SearchWordView[] | null;
  /** The left-out posts that hold a word that is asked about. */
  found: number[];
}

export const storedSearch = (check: Pick<CheckRecord, 'search'>): StoredSearch | null => (check.search ? (JSON.parse(check.search) as StoredSearch) : null);

const terms = (words: string[]): string => JSON.stringify(uniqueWords(words, MAX_OWN_WORDS).map(searchTerm).sort());

/** Whether a request asks for no other words than a check has; one without words always does. */
export function sameWords(check: Pick<CheckRecord, 'search'>, request: Pick<CheckRequest, 'words' | 'commonToo'>): boolean {
  if (request.words === undefined && request.commonToo === undefined) return true;
  const has = storedSearch(check);
  if (!has) return false;
  return terms(request.words ?? has.words) === terms(has.words) && terms(request.commonToo ?? has.commonToo) === terms(has.commonToo);
}

export interface SearchPlan {
  /** Null: the model is asked, or nobody is when it is too dear. */
  words: string[] | null;
  /** The project's words, added to what the model suggests. */
  always: string[];
  suggestions: string[];
  commonToo: string[];
  ask: { system: string; user: string } | null;
  suggestionUsd: number;
  /** How many left-out matches may be asked. */
  places: number;
}

const all = new WeakMap<Groups, GroupablePost[]>();
/** One list for each groups, so that its draws are kept with it. */
export const allPosts = (groups: Groups): GroupablePost[] => {
  let posts = all.get(groups);
  if (!posts) all.set(groups, (posts = [...groups.selected, ...groups.leftOut, ...groups.dropped]));
  return posts;
};

/** `jevUsd`: what Jev and the words may cost. `always`: the project's own words, which count beside whatever else the check searches. */
export function planSearch(earlier: CheckRecord[], request: CheckRequest, postQuestion: string, groups: Groups, seed: number, chatPrice: Price | null, jevUsd: number, always: string[] = []): SearchPlan {
  // Those of a finished check before those of one that was cancelled or failed.
  const searches = [...earlier.filter((c) => c.status === 'done'), ...earlier].map(storedSearch);
  const had = searches.find((s) => s?.answered) ?? null;
  const given = request.words ?? had?.words;
  const words = given ? uniqueWords([...always, ...given], MAX_OWN_WORDS) : null;
  const suggest = words === null ? suggestRequest(postQuestion, allPosts(groups), seed) : null;
  const usd = suggest ? suggestionUsd(suggest, chatPrice) : 0;
  // A suggestion that would take most of the limit would leave no sample to speak of.
  const tooDear = usd > jevUsd / 2;
  return {
    always,
    words,
    suggestions: had?.suggestions ?? [],
    commonToo: request.commonToo ?? had?.commonToo ?? [],
    ask: tooDear ? null : suggest,
    suggestionUsd: tooDear ? 0 : usd,
    places: MAX_MATCHES,
  };
}

/** How often each word is found in each group, and the left-out posts of those that are asked about. */
export function searched(collectionId: Id, groups: Groups, words: string[], suggestions: string[], commonToo: string[], found = foundByEach(collectionId, words.map(searchTerm))) {
  const inGroup = (posts: GroupablePost[]) => new Set(posts.map((p) => p.postId));
  const [selected, leftOut, dropped] = [inGroup(groups.selected), inGroup(groups.leftOut), inGroup(groups.dropped)];
  const all = selected.size + leftOut.size + dropped.size;
  const suggested = new Set(suggestions.map(searchTerm));
  const back = new Set(commonToo.map(searchTerm));
  const lists: number[][] = [];
  const counts = words.map((word, i): SearchWordView => {
    const count = (group: Set<number>) => found[i]!.filter((id) => group.has(id)).length;
    const view = { word, suggested: suggested.has(searchTerm(word)), selected: count(selected), leftOut: count(leftOut), dropped: count(dropped) };
    const tooCommon = view.selected + view.leftOut + view.dropped > TOO_COMMON_SHARE * all && !back.has(searchTerm(word));
    if (!tooCommon) lists.push(found[i]!.filter((id) => leftOut.has(id)));
    return { ...view, tooCommon };
  });
  return { counts, lists };
}

/**
 * The matches to ask about: none of `taken`, at most `places`. The words take turns, the rarest
 * first, each in a random order of the seed, so that one frequent word doesn't take all places.
 */
export function newMatches(lists: number[][], seed: number, groups: Groups, taken: Set<number>, places: number): number[] {
  const byId = new Map(groups.leftOut.map((p) => [p.postId, p]));
  const open = lists
    .map((ids) =>
      ids
        .filter((id) => !taken.has(id))
        .map((id) => ({ id, key: drawKey(seed, 'search', byId.get(id)!) }))
        .sort((a, b) => (a.key < b.key ? -1 : 1)),
    )
    .sort((a, b) => a.length - b.length);
  const out = new Set<number>();
  const at = open.map(() => 0);
  let more = true;
  while (more && out.size < places) {
    more = false;
    open.forEach((list, i) => {
      while (at[i]! < list.length && out.has(list[at[i]!]!.id)) at[i]!++;
      const next = list[at[i]!];
      if (!next || out.size >= places) return;
      out.add(next.id);
      more = true;
    });
  }
  return [...out];
}

/**
 * How many matches fit beside the sample into Jev's part of the limit, and what the suggestion and
 * the matches will cost at most. The matches give way first: the sample is sized without them.
 * `atMost`: how many matches the search can add to a sample, whichever posts are drawn for it.
 */
export function searchCosts(plan: {
  collectionId: Id;
  groups: Groups;
  search: SearchPlan;
  seed: number;
  /** The posts that are asked about already, and those of the sample. */
  settled: Set<number>;
  sampled: Set<number>;
  /** The left-out posts the sample doesn't take. */
  unsampled: number;
  perPost: (posts: number) => number | null;
  sampleUsd: number | null;
  jevUsd: number;
  limited: boolean;
}): { places: number; atMost: number; usd: number | null } {
  const { groups, search, settled, unsampled, sampleUsd } = plan;
  const some = Math.min(MAX_MATCHES, groups.leftOut.length);
  const cost = some === 0 ? 0 : plan.perPost(some);
  const lists = search.words && searched(plan.collectionId, groups, search.words, search.suggestions, search.commonToo).lists;
  const open = lists ? new Set(lists.flat().filter((id) => !settled.has(id))).size : search.ask ? unsampled : 0;
  const atMost = Math.min(MAX_MATCHES, open);
  if (cost === null || sampleUsd === null) return { places: MAX_MATCHES, atMost, usd: null };
  const each = some === 0 ? 0 : cost / some;
  const left = plan.jevUsd - search.suggestionUsd - sampleUsd;
  const places = !plan.limited || each === 0 ? MAX_MATCHES : Math.max(0, Math.min(MAX_MATCHES, Math.floor(left / each)));
  const expected = lists ? newMatches(lists, plan.seed, groups, new Set([...plan.sampled, ...settled]), places).length : Math.min(places, open);
  return { places, atMost, usd: search.suggestionUsd + expected * each };
}

const GOES_WITHOUT = 'so the check went without the search';

/** Asks for words where there are none, searches the collection and stores both with the check. */
export async function runSearch(ledger: RunLedger, checkId: Id, collectionId: Id, plan: SearchPlan, groups: Groups): Promise<{ found: number[][]; costUsd: number }> {
  const stored: StoredSearch = {
    words: plan.words ?? [],
    suggestions: plan.suggestions,
    commonToo: plan.commonToo,
    answered: plan.words !== null,
    note: null,
    counts: null,
    found: [],
  };
  let costUsd = 0;
  const goesOn = plan.always.length > 0 ? 'so only the project’s own words were searched' : GOES_WITHOUT;
  if (plan.words === null && plan.ask) {
    ledger.event('log', 'info', 'Asking for search words.');
    const answer = await askForWords(plan.ask);
    costUsd = answer.usage.costUsd;
    ledger.chargeChat(1, answer.usage);
    stored.words = stored.suggestions = answer.words ?? [];
    stored.answered = answer.paid;
    if (answer.words === null) stored.note = `The model gave no search words (${answer.why}), ${goesOn}. You can write your own.`;
    else if (answer.words.length === 0) stored.note = `The model suggested no usable search words, ${goesOn}.`;
    // Kept at once: a cancelled check doesn't pay for them a second time.
    saveSearch(checkId, stored);
    ledger.checkpoint();
  } else if (plan.words === null) {
    stored.note = `The model that suggests search words is too dear to do it within the limit of a check, ${goesOn}. You can write your own.`;
  } else if (plan.words.length === 0) {
    stored.note = `There are no search words, ${GOES_WITHOUT}.`;
  }
  stored.words = uniqueWords([...plan.always, ...stored.words], MAX_OWN_WORDS);
  const found = await foundByEachInTurns(collectionId, stored.words.map(searchTerm));
  const { counts, lists } = searched(collectionId, groups, stored.words, stored.suggestions, stored.commonToo, found);
  stored.counts = counts;
  stored.found = [...new Set(lists.flat())];
  if (stored.note === null && counts.every((c) => c.selected + c.leftOut + c.dropped === 0)) {
    stored.note = `None of the search words is in a post of this collection, ${GOES_WITHOUT}.`;
  } else if (stored.note === null && counts.every((c) => c.tooCommon)) {
    stored.note = `Every search word is in too many posts to help, ${GOES_WITHOUT}.`;
  }
  saveSearch(checkId, stored);
  ledger.event('log', 'info', stored.note ?? `${stored.found.length} left-out posts hold a search word.`);
  return { found: lists, costUsd };
}

/** Whether a post is known to match: the reader says so, or Jev does and nobody read it (#147). */
export const matching = (r: Pick<PostRow, 'probability' | 'reader' | 'judged'>): boolean => r.judged ?? r.reader ?? (r.probability !== null && isMatch(r.probability));

/** What the range of the left-out posts takes from the posts that are known to match. */
export function knownPosts(rows: PostRow[], found: number[]): KnownPosts {
  const inSearch = new Set(found);
  const leftOut = rows.filter((r) => r.stratum === 'left_out');
  const known = leftOut.filter(matching);
  const rest = leftOut.filter((r) => r.place !== null && !inSearch.has(r.postId));
  const answered = rest.filter((r) => r.probability !== null);
  const said = BANDS.map((): SaidBand => ({ read: 0, confirmed: 0, jevYes: 0 }));
  // What a person says of a post stands for itself, and the rates of a model are for the other posts.
  let matters = 0;
  for (const r of leftOut) {
    matters += Number(r.judged === true);
    if (r.probability === null) continue;
    const band = said[bandOf(r.probability)]!;
    if (r.reader === null) band.jevYes += Number(r.judged == null && matching(r));
    else {
      band.read++;
      band.confirmed += Number(r.reader);
      if (r.reader && r.judged != null) band.judged = (band.judged ?? 0) + 1;
    }
  }
  return {
    matching: known.length,
    surely: surelyMatching(said, matters),
    ...(matters > 0 ? { byHand: matters } : {}),
    found: inSearch.size,
    foundMatching: known.filter((r) => inSearch.has(r.postId)).length,
    foundOpen: inSearch.size - leftOut.filter((r) => inSearch.has(r.postId) && r.probability !== null).length,
    rest: {
      answered: answered.length,
      matching: answered.filter(matching).length,
      refused: rest.filter((r) => r.failure === REFUSED).length,
    },
  };
}

export function searchView(check: CheckRecord, rows: PostRow[]): SearchView | null {
  const stored = storedSearch(check);
  if (!stored?.counts) return null;
  const known = knownPosts(rows, stored.found);
  return { words: stored.counts, commonToo: stored.commonToo, note: stored.note, found: known.found, answered: known.found - known.foundOpen };
}

/** The best left-out posts that match, of the sample and of the search. */
export function examplesFor(check: CheckRecord): ScopeExample[] {
  const { posts } = askedPosts(check.id, { group: 'left_out', match: 'yes', confirmedFirst: true }, MATCHES_FROM, 200, 0);
  const words = storedSearch(check)?.counts?.filter((c) => !c.tooCommon).map((c) => c.word) ?? [];
  return examplesOf(
    posts.map((p) => ({ postId: p.postId, channel: p.channel, date: p.date, url: p.url, probability: p.probability!, text: p.text, confirmed: p.reader === true })),
    words,
    MAX_EXAMPLES,
  );
}
