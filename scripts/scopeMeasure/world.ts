/**
 * What the measurement asks and what it takes for the truth, from stored answers alone: which posts
 * the second model reads, the posts a judge reads blind, what "full knowledge" says matches, and
 * selections with another share made from the same posts. Posts are ids; no text is here.
 */
import { createHash } from 'node:crypto';
import { groupEstimate } from '../../src/server/scopeCheck/estimate.js';
import { MATCHES_FROM, type ScopeLimits, type ScopeResult } from '../../src/shared/scopeCheck.js';

/** Posts without a number here are past the prefilter; the probability is Jev's. */
export type Probabilities = Map<number, number>;
export type Matching = Map<number, boolean>;

/** A random number from 0 to 1 that the parts give again. */
export const chance = (...parts: (string | number)[]): number => createHash('sha256').update(parts.join(':')).digest().readUInt32BE(0) / 4294967296;

const shuffled = (ids: number[], seed: number, what: string): number[] =>
  ids.map((id) => ({ id, key: chance(what, seed, id) })).sort((a, b) => a.key - b.key).map((x) => x.id);

/** Under this Jev is all but sure of a "no": of those posts only a random draw is read. */
export const LOW = 0.05;
const isLow = (p: number) => p < LOW;

/**
 * The posts the second model is to read: every one from 0.05 up that nobody read, `under` of those
 * under it at random, and the blind ones. `random`: the posts under 0.05 the band's share is taken
 * from, which are the draw and the blind posts, both at random within the band.
 */
export function toRead(probabilities: Probabilities, read: { has(id: number): boolean }, blind: number[], seed: number, under: number): { ids: number[]; random: number[] } {
  const open = [...probabilities].filter(([id]) => !read.has(id));
  const above = open.filter(([, p]) => !isLow(p)).map(([id]) => id);
  const drawn = shuffled(open.filter(([, p]) => isLow(p)).map(([id]) => id), seed, 'low').slice(0, under);
  const have = new Set([...above, ...drawn]);
  return {
    ids: [...above, ...drawn, ...blind.filter((id) => !read.has(id) && !have.has(id))],
    random: [...new Set([...drawn, ...blind.filter((id) => isLow(probabilities.get(id)!))])],
  };
}

/** `n` further posts under 0.05 that nobody read, at random. */
export const moreUnder = (probabilities: Probabilities, used: { has(id: number): boolean }, seed: number, n: number): number[] =>
  shuffled([...probabilities].filter(([id, p]) => isLow(p) && !used.has(id)).map(([id]) => id), seed, 'more-low').slice(0, n);

export const BLIND_BANDS = [
  ['0.5 and up', 0.5, 2],
  ['0.15 to 0.5', 0.15, 0.5],
  ['0.05 to 0.15', 0.05, 0.15],
  ['under 0.05', 0, 0.05],
] as const;
export const BLIND_EACH = 15;

export const blindBand = (p: number): string => BLIND_BANDS.find(([, from, to]) => p >= from && p < to)![0];

/** 15 posts of each band at random, all of a band that has fewer, in a random order. */
export function blindDraw(probabilities: Probabilities, seed: number): number[] {
  const all = BLIND_BANDS.flatMap(([, from, to]) =>
    shuffled([...probabilities].filter(([, p]) => p >= from && p < to).map(([id]) => id), seed, 'blind').slice(0, BLIND_EACH),
  );
  return shuffled(all, seed, 'order');
}

/** Under 0.05 most posts are never read: whether none of them match, or as many as of those drawn in their group. */
export type Unread = 'drawn' | 'none';

/** The groups the draws under 0.05 are counted in: the first real try drew by group, so they are added by size. */
export type GroupOf = (postId: number) => string;

export interface LowGroup {
  group: string;
  /** Posts of the band in this group, and those of them nobody read. */
  posts: number;
  drawn: number;
  yes: number;
  unread: number;
}

export function lowDraw(probabilities: Probabilities, verdicts: Matching, random: { has(id: number): boolean }, groupOf: GroupOf): LowGroup[] {
  const groups = new Map<string, LowGroup>();
  for (const [id, p] of probabilities) {
    if (!isLow(p)) continue;
    const name = groupOf(id);
    const g = groups.get(name) ?? { group: name, posts: 0, drawn: 0, yes: 0, unread: 0 };
    groups.set(name, g);
    g.posts++;
    const verdict = verdicts.get(id);
    if (verdict === undefined) g.unread++;
    else if (random.has(id)) {
      g.drawn++;
      g.yes += Number(verdict);
    }
  }
  return [...groups.values()].sort((a, b) => (a.group < b.group ? -1 : 1));
}

/** How many unread posts of a group could match, by its draw alone: the upper end at 95 %, as the app's estimate has it. */
export const couldMatch = (g: LowGroup): number => groupEstimate(g.drawn + g.unread, g.drawn, g.yes).high - g.yes;

/**
 * What the second model says when every post is known: its reading, and where there is none Jev's
 * answer from 0.05 up. `world` picks which unread posts under 0.05 match, the same for every check of
 * it. `byHand`: posts the judge found there (`blind.ts`: a model, not a human), which the model says "yes" to only if it really did.
 */
export function fullAnswers(probabilities: Probabilities, verdicts: Matching, world: number, unread: Unread, random: { has(id: number): boolean }, groupOf: GroupOf, byHand: { has(id: number): boolean } = new Set<number>()): Matching {
  const rates = new Map(lowDraw(probabilities, verdicts, random, groupOf).map((g) => [g.group, g.drawn ? g.yes / g.drawn : 0]));
  return new Map(
    [...probabilities].map(([id, p]) => {
      const verdict = verdicts.get(id);
      if (verdict !== undefined) return [id, verdict];
      if (!isLow(p)) return [id, p >= MATCHES_FROM];
      return [id, unread === 'drawn' && !byHand.has(id) && chance('unread', world, id) < rates.get(groupOf(id))!];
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

/** The least whole number that isn't under this one, whatever a division left over. */
const atLeast = (n: number): number => Math.ceil(n - 1e-9);

/**
 * The selection with this share of the matching posts, or as little over it as whole posts allow, so
 * that "80 %" is never a true "may miss"; null when too few of them would be left. The rounding was
 * settled before any number of a replay was known.
 */
export function variant(from: MadeSelection, target: number, seed: number, way: Way): { posts: number[]; kept: Set<number> } | null {
  const { posts, kept, matching, probabilities } = from;
  const inside = posts.filter((id) => matching.get(id) && kept.has(id));
  const outside = posts.filter((id) => matching.get(id) && !kept.has(id));
  const lower = inside.length / (inside.length + outside.length) > target;
  if (way === 'leave') {
    const left = lower ? atLeast((target * outside.length) / (1 - target)) : -atLeast((-inside.length * (1 - target)) / target);
    const [group, other] = lower ? [inside, outside] : [outside, inside];
    if (left > group.length || left + other.length < AT_LEAST) return null;
    const gone = pick(group, group.length - left, seed);
    return { posts: posts.filter((id) => !gone.has(id)), kept: new Set([...kept].filter((id) => !gone.has(id))) };
  }
  const total = inside.length + outside.length;
  if (total < AT_LEAST) return null;
  const wanted = atLeast(target * total);
  const unsure = way === 'move_low' ? (id: number) => Math.max(0.02, 1 - probabilities.get(id)!) ** 3 : undefined;
  const moved = pick(lower ? inside : outside, Math.abs(inside.length - wanted), seed, unsure);
  const next = new Set(kept);
  for (const id of moved) {
    if (lower) next.delete(id);
    else next.add(id);
  }
  return { posts, kept: next };
}
