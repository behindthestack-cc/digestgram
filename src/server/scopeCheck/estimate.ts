// The estimate of a scope check (#145): how many posts that matter a group has, from a random sample of
// it, with a range that holds the truth at least 9 times in 10. Pure numbers: no database, no model.
//
// A group has N posts, n of its sample got an answer and x of those match. How many of the N match
// (M) is a whole number, so the range is every M under which neither "x or fewer" nor "x or more" has
// a probability of 5% or less (the hypergeometric distribution turned round). That is exact for tiny
// groups, knows that a group is finite and becomes a point when every post was answered.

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
