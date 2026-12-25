// The estimate of a scope check (#145): how many posts that matter a group has, from a random sample of
// it, with a range that holds the truth at least 9 times in 10. Pure numbers: no database, no model.
//
// A group has N posts, n of its sample got an answer and x of those match. How many of the N match
// (M) is a whole number, so the range is every M under which neither "x or fewer" nor "x or more" has
// a probability of 5% or less (the hypergeometric distribution turned round). That is exact for tiny
// groups, knows that a group is finite and becomes a point when every post was answered.

import type { ScopeLimits, ScopeResult } from '../../shared/scopeCheck.js';

/** 5%, and a hair more: a tail of exactly 5% is out, also when rounding puts it just above. */
const TAIL = 0.05 * (1 + 1e-7);

export interface Range {
  low: number;
  high: number;
}

export interface GroupEstimate extends Range {
  /** N·x/n; null when nothing was answered. */
  point: number | null;
}

/** A group as a check saw it: its posts, the sample asked, the answers, the matching ones and those Jev refused. */
export interface GroupCounts {
  posts: number;
  asked: number;
  answered: number;
  matching: number;
  refused: number;
}

/**
 * The posts of a group that are known to match, the sample's and the search's together (#146), and
 * how the search splits the group: the posts it found and the rest. That split doesn't depend on the
 * draw, so the sample's posts in the rest are a random sample of the rest.
 */
export interface KnownPosts {
  matching: number;
  /** How many of them surely match, where the models that say so can be wrong (#147); all when it isn't given. */
  surely?: number;
  /** How many of them a person says matter (#167): no model's mistake is in these. Left out where there are none. */
  byHand?: number;
  /** The posts the search found, those of them that match and those without an answer. */
  found: number;
  foundMatching: number;
  foundOpen: number;
  /** The sample's posts that the search didn't find. */
  rest: Pick<GroupCounts, 'answered' | 'matching' | 'refused'>;
}

export interface CheckCounts {
  selected: GroupCounts;
  leftOut: GroupCounts & { known?: KnownPosts };
}

const logFactorials: number[] = [0];
function logFactorial(n: number): number {
  for (let i = logFactorials.length; i <= n; i++) logFactorials.push(logFactorials[i - 1]! + Math.log(i));
  return logFactorials[n]!;
}
const logChoose = (n: number, k: number): number => logFactorial(n) - logFactorial(k) - logFactorial(n - k);

/** The probability of exactly k matching among n drawn, of N posts of which M match. */
export function probabilityOf(N: number, M: number, n: number, k: number): number {
  if (k < 0 || k > M || k > n || n - k > N - M) return 0;
  return Math.exp(logChoose(M, k) + logChoose(N - M, n - k) - logChoose(N, n));
}

/**
 * The probability of x or fewer matching. Only compared with the tail: from the most likely count on
 * it is far above it, and 1 is returned. Below it the terms fall, so the sum goes downwards from x.
 */
function atMost(N: number, M: number, n: number, x: number): number {
  if (x >= Math.floor(((n + 1) * (M + 1)) / (N + 2))) return 1;
  const least = Math.max(0, n - (N - M));
  let term = probabilityOf(N, M, n, x);
  let sum = term;
  for (let k = x; k > least && term > sum * 1e-12; k--) {
    term *= (k * (N - M - n + k)) / ((M - k + 1) * (n - k + 1));
    sum += term;
  }
  return sum;
}
const atLeast = (N: number, M: number, n: number, x: number): number => atMost(N, N - M, n, n - x);

/** The smallest M from `from` to `to` for which `holds`, which holds from some M on. */
function first(from: number, to: number, holds: (M: number) => boolean): number {
  let low = from;
  let high = to;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (holds(mid)) high = mid;
    else low = mid + 1;
  }
  return low;
}

const lowest = (N: number, n: number, x: number): number => first(x, N - (n - x), (M) => atLeast(N, M, n, x) > TAIL);
const highest = (N: number, n: number, x: number): number => {
  const most = N - (n - x);
  return first(x, most + 1, (M) => M > most || atMost(N, M, n, x) <= TAIL) - 1;
};

/**
 * `n` is the number answered, never the number asked. A request that fails takes away a random part,
 * so its posts are left out. A refusal is about the post itself: the refused ones may all match or
 * none of them, and the range holds both.
 */
export function groupEstimate(N: number, n: number, x: number, refused = 0): GroupEstimate {
  const point = N === 0 ? 0 : n === 0 ? null : (N * x) / n;
  return { point, low: lowest(N, n + refused, x), high: highest(N, n + refused, x + refused) };
}

/**
 * The range of a group of `N` posts with what is known to match in it. It can't begin below what
 * surely matches. Where the sample's upper end holds what is known, the upper end stays. Where it
 * doesn't, it is worked out anew, from the posts the search didn't find and those it found and nobody
 * has an answer about; the sample was only wrong (`missed`) when more surely match than it allows for.
 */
export function withKnown(N: number, sample: Range, known: KnownPosts): Range & { missed: boolean } {
  const surely = known.surely ?? known.matching;
  if (known.matching <= sample.high) return { low: Math.max(sample.low, surely), high: sample.high, missed: false };
  const { answered, matching, refused } = known.rest;
  const rest = groupEstimate(N - known.found, answered, matching, refused).high;
  // What is known outside the search may be more than the sample gives the rest.
  const high = known.foundMatching + Math.max(rest, known.matching - known.foundMatching) + known.foundOpen;
  return { low: Math.max(sample.low, surely), high: Math.min(N, high), missed: surely > sample.high };
}

/** The share of the matching posts that the selection has, from the corners; null when nothing matches. */
export function shareRange(selected: Range, leftOut: Range): Range | null {
  if (selected.high + leftOut.high === 0) return null;
  const share = (a: number, b: number, otherwise: number) => (a + b === 0 ? otherwise : a / (a + b));
  return { low: share(selected.low, leftOut.high, 1), high: share(selected.high, leftOut.low, 0) };
}

const ORDER: ScopeResult[] = ['fits', 'may_miss', 'other', 'too_little'];

/** Every result that some pair of matching counts inside the two ranges gives. */
export function possibleResults(selected: Range, leftOut: Range, limits: ScopeLimits): ScopeResult[] {
  const found = new Set<ScopeResult>();
  for (let m1 = selected.low; m1 <= selected.high && found.size < ORDER.length; m1++) {
    if (m1 + leftOut.low < limits.tooLittle || m1 + leftOut.low === 0) found.add('too_little');
    // The smallest and largest left-out count that make enough together.
    const least = Math.max(leftOut.low, limits.tooLittle - m1, m1 === 0 ? 1 : 0);
    if (least > leftOut.high) continue;
    const share = (m2: number) => m1 / (m1 + m2);
    if (share(least) >= limits.fitsShare) found.add('fits');
    if (share(leftOut.high) < limits.mayMissShare) found.add('other');
    // The first count under the upper border: it is between the two borders if any count is.
    const under = first(least, leftOut.high + 1, (m2) => m2 > leftOut.high || share(m2) < limits.fitsShare);
    if (under <= leftOut.high && share(under) >= limits.mayMissShare) found.add('may_miss');
  }
  return ORDER.filter((r) => found.has(r));
}

export interface Measurement {
  /** Not measured: fewer than half of a group's sample got an answer. */
  state: 'measured' | 'not_measured';
  selected: GroupEstimate;
  /** `missed`: more posts are known to match than the sample allowed for. */
  leftOut: GroupEstimate & { missed?: boolean };
  share: Range | null;
  /** One result is said; more mean that the check doesn't know. Empty when not measured. */
  results: ScopeResult[];
}

export function measure({ selected, leftOut }: CheckCounts, limits: ScopeLimits): Measurement {
  const of = (g: GroupCounts) => groupEstimate(g.posts, g.answered, g.matching, g.refused);
  const a = of(selected);
  const sampled = of(leftOut);
  const b = leftOut.known ? { ...sampled, ...withKnown(leftOut.posts, sampled, leftOut.known) } : sampled;
  const measured = [selected, leftOut].every((g) => g.posts === 0 || g.answered * 2 >= g.asked);
  return {
    state: measured ? 'measured' : 'not_measured',
    selected: a,
    leftOut: b,
    share: measured ? shareRange(a, b) : null,
    results: measured ? possibleResults(a, b, limits) : [],
  };
}

export interface SampleSizes {
  selected: number;
  leftOut: number;
}

/** How far the further answers may lie from what the first ones suggest, in standard deviations: five cases that are as likely as each other. */
const CASES = [-1.28, -0.52, 0, 0.52, 1.28];
/** In so many of the cases a sample has to decide before it is offered as one that probably does. */
const PROBABLY = 2 / 3;
/** From this part of the left-out posts on all of them are offered: the few more cost little, and then the numbers are exact. */
const NEARLY_ALL = 0.8;

/** The ranges a group may have once `size` of its posts are asked. */
function foreseen(g: GroupCounts, size: number): Range[] {
  const more = size - g.answered;
  if (more <= 0 || g.answered === 0) return [groupEstimate(g.posts, g.answered, g.matching, g.refused)];
  // Half a post more on each side, so that “none” and “all” so far don't count as certain.
  const share = (g.matching + 0.5) / (g.answered + 1);
  const deviation = Math.sqrt((more * share * (1 - share) * size) / g.answered);
  const counts = CASES.map((c) => Math.round((more * g.matching) / g.answered + c * deviation)).map((x) => g.matching + Math.min(more, Math.max(0, x)));
  return counts.map((x) => groupEstimate(g.posts, size, x));
}

/** A larger sample that would probably decide an undecided check; `all` when only asking every left-out post would. */
export function largerSample(counts: CheckCounts, limits: ScopeLimits): (SampleSizes & { all: boolean }) | null {
  const now = measure(counts, limits);
  if (now.state === 'not_measured' || now.results.length === 1) return null;
  const { selected, leftOut } = counts;
  const raised = (r: Range): Range => (leftOut.known ? withKnown(leftOut.posts, r, leftOut.known) : r);
  let size = Math.max(leftOut.asked, 1);
  for (;;) {
    size = Math.ceil(size * 1.3);
    // With every left-out post asked, the selection is asked whole as well.
    if (size >= NEARLY_ALL * leftOut.posts) return { selected: selected.posts, leftOut: leftOut.posts, all: true };
    const own = Math.min(selected.posts, Math.max(selected.asked, Math.ceil(size / 3)));
    const others = foreseen(leftOut, size).map(raised);
    const results = foreseen(selected, own).flatMap((a) => others.map((b) => possibleResults(a, b, limits)));
    if (results.filter((r) => r.length === 1).length >= PROBABLY * results.length) return { selected: own, leftOut: size, all: false };
  }
}
