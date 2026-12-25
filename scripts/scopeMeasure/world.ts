/**
 * What the measurement asks and what it takes for the truth, from stored answers alone: which posts
 * the second model reads, the posts a person judges blind, what "full knowledge" says matches, and
 * selections with another share made from the same posts. Posts are ids; no text is here.
 */
import { createHash } from 'node:crypto';
import { MATCHES_FROM, type ScopeLimits, type ScopeResult } from '../../src/shared/scopeCheck.js';
import { BANDS, bandOf } from '../../src/server/scopeCheck/secondStage.js';

/** Posts without a number here are past the prefilter; the probability is Jev's. */
export type Probabilities = Map<number, number>;
export type Matching = Map<number, boolean>;

/** A random number from 0 to 1 that the parts give again. */
export const chance = (...parts: (string | number)[]): number => createHash('sha256').update(parts.join(':')).digest().readUInt32BE(0) / 4294967296;

const shuffled = (ids: number[], seed: number, what: string): number[] =>
  ids.map((id) => ({ id, key: chance(what, seed, id) })).sort((a, b) => a.key - b.key).map((x) => x.id);

export const UNCLEAR_FROM = 0.15;
export const UNCLEAR_TO = 0.8;
/** How many clear posts the second model reads for the measurement beyond the unclear ones. */
const CLEAR_DRAW = 60;

/** The posts the second model is to read: every unclear one, a draw of the clear ones and the blind ones. */
export function toRead(probabilities: Probabilities, read: { has(id: number): boolean }, blind: number[], seed: number, others = CLEAR_DRAW): number[] {
  const open = [...probabilities].filter(([id]) => !read.has(id));
  const unclear = open.filter(([, p]) => p >= UNCLEAR_FROM && p < UNCLEAR_TO).map(([id]) => id);
  const clear = (from: number, to: number) => shuffled(open.filter(([, p]) => p >= from && p < to).map(([id]) => id), seed, 'clear');
  const high = clear(UNCLEAR_TO, 2).slice(0, Math.floor(others / 3));
  // Under 0.05 and from 0.05 up share the rest.
  const [under, above] = [clear(0, 0.05), clear(0.05, UNCLEAR_FROM)];
  const rest = others - high.length;
  const fromAbove = above.slice(0, Math.max(Math.ceil(rest / 2), rest - under.length));
  const drawn = [...unclear, ...high, ...fromAbove, ...under.slice(0, rest - fromAbove.length)];
  const have = new Set(drawn);
  return [...drawn, ...blind.filter((id) => !read.has(id) && !have.has(id))];
}

export const BLIND_BANDS = [
  ['0.5 and up', 0.5, 2],
  ['0.15 to 0.5', 0.15, 0.5],
  ['0.05 to 0.15', 0.05, 0.15],
  ['under 0.05', 0, 0.05],
] as const;
export const BLIND_EACH = 15;

export const blindBand = (p: number): string => BLIND_BANDS.find(([, from, to]) => p >= from && p < to)![0];

export function bandsOfDraw(probabilities: number[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const p of probabilities) out[blindBand(p)] = (out[blindBand(p)] ?? 0) + 1;
  return out;
}

/** 15 posts of each band at random, all of a band that has fewer, in a random order. */
export function blindDraw(probabilities: Probabilities, seed: number): number[] {
  const all = BLIND_BANDS.flatMap(([, from, to]) =>
    shuffled([...probabilities].filter(([, p]) => p >= from && p < to).map(([id]) => id), seed, 'blind').slice(0, BLIND_EACH),
  );
  return shuffled(all, seed, 'order');
}

/** Under 0.15 most posts are never read: whether none of them match, or as many as of those read in their band. */
export type Unread = 'drawn' | 'none';

/** The share of "yes" among the read posts of each of the two bands under 0.15. */
export function drawnRates(probabilities: Probabilities, verdicts: Matching): { read: number; yes: number }[] {
  const rates = [
    { read: 0, yes: 0 },
    { read: 0, yes: 0 },
  ];
  for (const [id, verdict] of verdicts) {
    const h = bandOf(probabilities.get(id) ?? 2);
    if (h < 2 && probabilities.has(id)) {
      rates[h]!.read++;
      rates[h]!.yes += Number(verdict);
    }
  }
  return rates;
}

/**
 * What matches when every post is known: what the second model says, and Jev's "yes" above 0.80 where
 * nobody read it. `world` picks which unread posts under 0.15 match, the same for every check of it.
 */
export function fullAnswers(probabilities: Probabilities, verdicts: Matching, world: number, unread: Unread): Matching {
  const rates = drawnRates(probabilities, verdicts);
  return new Map(
    [...probabilities].map(([id, p]) => {
      const verdict = verdicts.get(id);
      if (verdict !== undefined) return [id, verdict];
      if (p >= BANDS[2]) return [id, p >= MATCHES_FROM];
      const { read, yes } = rates[bandOf(p)]!;
      return [id, unread === 'drawn' && read > 0 && chance('unread', world, id) < yes / read];
    }),
  );
}

export interface Truth {
  selected: number;
  leftOut: number;
  /** Null when nothing matches. */
  share: number | null;
  result: ScopeResult;
}

export function resultOf(selected: number, leftOut: number, limits: ScopeLimits): ScopeResult {
  const total = selected + leftOut;
  if (total < limits.tooLittle || total === 0) return 'too_little';
  const share = selected / total;
  return share >= limits.fitsShare ? 'fits' : share >= limits.mayMissShare ? 'may_miss' : 'other';
}

export function truthOf(kept: Set<number>, posts: number[], matching: Matching, limits: ScopeLimits): Truth {
  let selected = 0;
  let leftOut = 0;
  for (const id of posts) {
    if (!matching.get(id)) continue;
    if (kept.has(id)) selected++;
    else leftOut++;
  }
  const total = selected + leftOut;
  return { selected, leftOut, share: total === 0 ? null : selected / total, result: resultOf(selected, leftOut, limits) };
}

/** `move`: matching posts go to the other group. `move_low`: the less sure ones likelier. `leave`: matching posts are taken away. */
export type Way = 'move' | 'move_low' | 'leave';
/** A share is made only while so many matching posts stay. */
export const AT_LEAST = 30;

export interface MadeSelection {
  posts: number[];
  kept: Set<number>;
  matching: Matching;
  probabilities: Probabilities;
}

/** `n` of the ids at random; `weight` makes some likelier. */
function pick(ids: number[], n: number, seed: number, weight: (id: number) => number = () => 1): Set<number> {
  const keyed = ids.map((id) => ({ id, key: Math.log(1 - chance('pick', seed, id)) / weight(id) }));
  return new Set(keyed.sort((a, b) => b.key - a.key).slice(0, n).map((x) => x.id));
}

/** The selection with about this share of the matching posts; null when too few of them would be left. */
export function variant(from: MadeSelection, target: number, seed: number, way: Way): { posts: number[]; kept: Set<number> } | null {
  const { posts, kept, matching, probabilities } = from;
  const inside = posts.filter((id) => matching.get(id) && kept.has(id));
  const outside = posts.filter((id) => matching.get(id) && !kept.has(id));
  const lower = inside.length / (inside.length + outside.length) > target;
  if (way === 'leave') {
    const left = lower ? Math.round((target * outside.length) / (1 - target)) : Math.round((inside.length * (1 - target)) / target);
    const [group, other] = lower ? [inside, outside] : [outside, inside];
    if (left > group.length || left + other.length < AT_LEAST) return null;
    const gone = pick(group, group.length - left, seed);
    return { posts: posts.filter((id) => !gone.has(id)), kept: new Set([...kept].filter((id) => !gone.has(id))) };
  }
  const total = inside.length + outside.length;
  if (total < AT_LEAST) return null;
  const wanted = Math.round(target * total);
  const unsure = way === 'move_low' ? (id: number) => Math.max(0.02, 1 - probabilities.get(id)!) ** 3 : undefined;
  const moved = pick(lower ? inside : outside, Math.abs(inside.length - wanted), seed, unsure);
  const next = new Set(kept);
  for (const id of moved) {
    if (lower) next.delete(id);
    else next.add(id);
  }
  return { posts, kept: next };
}
