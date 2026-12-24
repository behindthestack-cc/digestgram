import { applyThresholds, DROPPED_KINDS } from '../../src/server/pipeline/jev.js';
import type { JevVerdict } from '../../src/shared/types.js';
import { BINS, scoreBin } from './sample.js';

/** The numbers of the Jev language measurement: weighted shares, their 90% ranges and the threshold rule. */

export type Scores = Pick<JevVerdict, 'relevance' | 'signal' | 'kind'>;
export type Limits = { relevanceThreshold: number; minSignal: number };

/** One judged post. `arms` holds Jev's scores for each way it was asked. */
export interface Judged {
  /** The relevance score of the stored run: the bin the post was drawn from. */
  stored: number;
  weight: number;
  /** The strong model's verdict. */
  relevant: boolean;
  arms: Record<string, Scores>;
}

/** One number over weighted posts; NaN when nothing is there to measure. */
export type Metric = (items: Judged[]) => number;

/** Each post stands for as many stored posts of its score bin as were not judged beside it. */
export function weigh<T extends Judged>(items: T[], population: number[]): T[] {
  const tally = (scores: number[]) => scores.reduce((n, s) => (n[scoreBin(s)]!++, n), Array<number>(BINS).fill(0));
  const stored = tally(population);
  const judged = tally(items.map((i) => i.stored));
  return items.map((i) => ({ ...i, weight: stored[scoreBin(i.stored)]! / judged[scoreBin(i.stored)]! }));
}

const total = (items: Judged[], which: (i: Judged) => boolean): number => items.reduce((sum, i) => (which(i) ? sum + i.weight : sum), 0);
const share = (items: Judged[], which: (i: Judged) => boolean, among: (i: Judged) => boolean): number =>
  total(items, (i) => among(i) && which(i)) / total(items, among);

const outcome = (arm: string, limits: Limits) => (i: Judged) => applyThresholds(i.arms[arm]!, { ...limits, dropKinds: DROPPED_KINDS });
export const keeps = (arm: string, limits: Limits) => (i: Judged) => outcome(arm, limits)(i).keep;

/** The share of the relevant posts that Jev drops. */
export const missed = (arm: string, limits: Limits): Metric => (items) => share(items, (i) => !keeps(arm, limits)(i), (i) => i.relevant);
/** The share of all posts on which Jev and the strong model agree. */
export const agreement = (arm: string, limits: Limits): Metric => (items) => share(items, (i) => keeps(arm, limits)(i) === i.relevant, () => true);
/** How many irrelevant posts Jev keeps, and their share of all it keeps. */
export const irrelevantKept = (arm: string, limits: Limits): Metric => (items) => total(items, (i) => !i.relevant && keeps(arm, limits)(i));
export const irrelevantShare = (arm: string, limits: Limits): Metric => (items) => share(items, (i) => !i.relevant, keeps(arm, limits));
export const keptTotal = (arm: string, limits: Limits): Metric => (items) => total(items, keeps(arm, limits));
export const relevantShare: Metric = (items) => share(items, (i) => i.relevant, () => true);

/** The chance that a relevant post scores higher than an irrelevant one: 1 is perfect, 0.5 is a coin. */
export const ranking = (arm: string): Metric => (items) => {
  const score = (i: Judged) => i.arms[arm]!.relevance;
  const sorted = [...items].sort((a, b) => score(a) - score(b));
  let below = 0;
  let won = 0;
  for (let at = 0; at < sorted.length; ) {
    let end = at;
    let yes = 0;
    let no = 0;
    for (; end < sorted.length && score(sorted[end]!) === score(sorted[at]!); end++) {
      if (sorted[end]!.relevant) yes += sorted[end]!.weight;
      else no += sorted[end]!.weight;
    }
    won += yes * (below + no / 2);
    below += no;
    at = end;
  }
  return won / (total(items, (i) => i.relevant) * below);
};

/** The share of the relevant posts lost to each test, counted at the first one a post fails. */
export function lossReasons(arm: string, limits: Limits, items: Judged[]): { relevance: number; signal: number; kind: number } {
  const lostTo = (test: (reason: string | null) => boolean) => share(items, (i) => test(outcome(arm, limits)(i).reason), (i) => i.relevant);
  return {
    relevance: lostTo((r) => r === 'jev_off_topic'),
    signal: lostTo((r) => r === 'jev_low_signal'),
    kind: lostTo((r) => r !== null && r !== 'jev_off_topic' && r !== 'jev_low_signal'),
  };
}

export interface Estimate {
  value: number;
  low: number;
  high: number;
}

/** A small seeded generator (mulberry32), so that a report can be made again with the same ranges. */
function generator(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Measures metrics on these posts: the weighted value and a 90% range. The range is a Bayesian bootstrap inside each score bin: every
 * post gets a random weight, and each bin gets half a relevant and half an irrelevant post on top
 * (Jeffreys' prior), scored like a random post of that bin. Without the halves, a bin of a thousand
 * posts in which none of 30 judged ones was relevant would count as certain.
 */
export function estimator(items: Judged[], { draws = 2000, seed = 1 } = {}): (metric: Metric) => Estimate {
  const random = generator(seed);
  const exponential = () => -Math.log(1 - random());
  const half = () => (Math.sqrt(2 * exponential()) * Math.cos(2 * Math.PI * random())) ** 2 / 2;
  const bins = Array.from({ length: BINS }, (_, b) => items.filter((i) => scoreBin(i.stored) === b)).filter((bin) => bin.length > 0);
  // Drawn once and shared by all metrics: a report asks for a hundred of them.
  const samples = Array.from({ length: draws }, () =>
    bins.flatMap((bin) => {
      const some = () => bin[Math.floor(random() * bin.length)]!;
      const weighted = bin.map((i) => ({ ...i, weight: exponential() }));
      weighted.push({ ...some(), relevant: true, weight: half() }, { ...some(), relevant: false, weight: half() });
      const factor = total(bin, () => true) / total(weighted, () => true);
      for (const i of weighted) i.weight *= factor;
      return weighted;
    }),
  );
  return (metric) => {
    const values = samples.map(metric).filter((v) => !Number.isNaN(v)).sort((a, b) => a - b);
    const at = (q: number) => values[Math.min(values.length - 1, Math.floor(q * values.length))] ?? NaN;
    return { value: metric(items), low: at(0.05), high: at(0.95) };
  };
}

export interface Recommendation {
  /** 'unknown': no relevant post was judged, so there is no missed share. */
  verdict: 'keep' | 'lower' | 'lower both' | 'warn' | 'unknown';
  limits: Limits | null;
}

/**
 * Spec #66: more than a third missed at the default lowers the relevance threshold to the highest one
 * that misses less than a fifth. When none does because the signal threshold holds the posts back,
 * both are lowered, to the pair that lets the fewest irrelevant posts in. If that is nowhere, warn.
 */
export function recommend(rows: { limits: Limits; missed: number; irrelevant: number }[], byDefault: Limits): Recommendation {
  const now = rows.find((r) => r.limits.relevanceThreshold === byDefault.relevanceThreshold && r.limits.minSignal === byDefault.minSignal);
  if (!now) throw new Error('The default thresholds were not measured.');
  if (Number.isNaN(now.missed)) return { verdict: 'unknown', limits: null };
  if (now.missed <= 1 / 3) return { verdict: 'keep', limits: byDefault };
  const enough = rows.filter((r) => r.limits.relevanceThreshold <= byDefault.relevanceThreshold && r.limits.minSignal <= byDefault.minSignal && r.missed < 1 / 5);
  const relevanceAlone = enough.filter((r) => r.limits.minSignal === byDefault.minSignal).sort((a, b) => b.limits.relevanceThreshold - a.limits.relevanceThreshold)[0];
  if (relevanceAlone) return { verdict: 'lower', limits: relevanceAlone.limits };
  const both = enough.sort((a, b) => a.irrelevant - b.irrelevant || b.limits.relevanceThreshold - a.limits.relevanceThreshold || b.limits.minSignal - a.limits.minSignal)[0];
  return both ? { verdict: 'lower both', limits: both.limits } : { verdict: 'warn', limits: null };
}
