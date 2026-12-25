// The estimate of a scope check with its second stage (#147): a stronger model, the reader, reads a
// random draw of each band of Jev's probability, and the share it confirms counts for the whole band,
// so that what Jev misses is in the numbers and its wrong "yes" answers are taken out of them. Pure
// numbers: no database, no model.
//
// The range is the middle 90% of a few thousand simulated collections that could have given what was
// seen: how the sample's bands stand in the whole group, how many of a band's unread posts match, and
// how far the reader itself is off, which is one number for both groups and so largely cancels in the
// share. The draws have a fixed seed: the same check always gives the same numbers.

import { DEFAULT_SIZES, MATCHES_FROM, type ScopeLimits, type ScopeResult } from '../../shared/scopeCheck.js';
import { withKnown, type GroupEstimate, type KnownPosts, type Range } from './estimate.js';

/** Where the bands of Jev's probability begin. */
export const BANDS = [0, 0.05, 0.15, 0.3, 0.5, 0.65, 0.8] as const;
export const bandOf = (probability: number): number => BANDS.findLastIndex((from) => probability >= from);
/** Posts from 0.15 to 0.80 are unclear: all of them are read when the budget allows. */
export const isUnclear = (h: number): boolean => BANDS[h]! >= 0.15 && BANDS[h]! < 0.8;
/** The share is as far off as each group is in itself, and the selected posts are the fewer: they weigh more. */
const SELECTED_WEIGHT = 2;
/** At least so many of each unclear band are read, as long as the budget holds. */
const FEW = 16;
/** How many posts of a clear band are drawn at most, from each group. Under 0.05 it is only a look. */
const CLEAR_DRAW = [10, 30, 0, 0, 0, 0, 20];

/**
 * Relevant posts of all posts, by band, against the strong model: the stored measurement of Jev 1.16
 * on Persian and Russian posts with the projects' own criteria (docs/research/unclear-posts.md). Only
 * a weak prior, worth half a post and under 0.15 three, so that a band read a little doesn't blow up its upper end.
 */
const MEASURED: readonly (readonly [number, number])[] = [[0, 201], [2, 73], [7, 49], [5, 54], [12, 52], [19, 50], [132, 177]];
const PRIOR_POSTS = [3, 3, 0.5, 0.5, 0.5, 0.5, 0.5];
const PRIOR = MEASURED.map(([yes, all]) => (yes + 0.5) / (all + 1));
/**
 * The reader against the strong model, from the same measurement: it says "yes" 24 to 58% too often
 * and misses 8 to 41%. So what it would count may be this many times too high or too low.
 */
const READER_OFF = [0.6, 1.35] as const;
/**
 * The reader's wrong "yes" by band of Jev's probability, against the strong model: [posts it called
 * matching that aren't relevant, posts that aren't relevant]. From the stored measurement of the
 * reader, 10 posts per request, on Persian and Russian posts (docs/research/unclear-posts.md). #151
 * measures it on real posts; its numbers replace these, here and nowhere else.
 *
 * This mistake doesn't cancel in the share, for the posts that don't match are nearly all left out. So
 * each simulated collection takes a part of it (from none to all, the same for both groups and every
 * band) out of what was confirmed, with rates drawn as unsure as so few posts leave them. It is taken
 * out of a group as a whole, so that what one band happens to leave over is weighed against what
 * another takes away. That only allows for fewer matching posts: the end of a range with more of them
 * stays as it is. How often the reader misses is in READER_OFF.
 */
export const READER_FALSE_YES: (readonly [number, number])[] = [[0, 47], [1, 54], [4, 42], [5, 49], [7, 37], [7, 25], [10, 16]];
/**
 * Where nothing of the whole check was read (no reader, or it failed), Jev's answers are all there is.
 * A post it said “no” to matches at the share measured for its band, worth so many posts: the
 * measurement asked another kind of question, so it says little more than roughly. Of the posts it
 * said “yes” to, as many as half may be wrong, and it may have missed as many again (the measurement:
 * a “yes” is right in about 6 of 10, and 4 in 10 of the relevant posts get a “no”).
 */
const UNREAD_WORTH = 10;
const JEV_YES_RIGHT = 0.5;
const JEV_YES_MISSED = 1;
/**
 * Among the left-out posts a “yes” of Jev may well be wrong every time. So only what is more than a
 * quarter of the posts it said “no” to could explain counts for certain there.
 */
const JEV_FALSE = 0.25;
/** A weight for a band that the sample holds no post of, when the rest of a group is spread over the bands. */
const UNSEEN = 0.1;

/** What is left outside the range on each side: a little under 5%, for the simulation isn’t exact. */
const TAIL = 0.04;
/**
 * And for a check with more posts than the usual sizes. Such a one is mostly taken because the usual
 * check wasn't sure, and a user who goes on until it is stops at ranges that happen to be narrow:
 * with the same tail the last range held the truth in 81 to 83 of 100 at the worst, under the 85 that #145 asks for.
 */
const LARGER_TAIL = 0.015;
export const DRAWS = 4000;
const SEED = 68;

/** One band of a group: the sampled posts Jev answered into it, those the reader read and confirmed. */
export interface StageBand {
  answered: number;
  read: number;
  confirmed: number;
}

export interface StageGroup {
  posts: number;
  /** The sample. */
  asked: number;
  /** Those of the sample that Jev refused. */
  refused: number;
  bands: StageBand[];
}

export interface StageEstimate {
  state: 'measured' | 'not_measured';
  selected: GroupEstimate;
  /** With `known` when the posts known to match were given (#146), and `missed` when they are more than the sample allowed for. */
  leftOut: GroupEstimate & { missed?: boolean };
  share: Range | null;
  results: ScopeResult[];
}

/**
 * How many posts of each band of each group are read, fixed before the reading starts. All unclear
 * ones and a small draw of the clear bands when the budget allows; else more where many posts stand
 * and the answer is open. `known` posts, read before, are free and are part of the plan.
 */
export function planReading(selected: StageGroup, leftOut: StageGroup, budget: number, known?: number[][]): number[][] {
  const groups = [selected, leftOut];
  const cells = groups.flatMap((group, g) => {
    const answered = group.bands.reduce((n, b) => n + b.answered, 0);
    return group.bands.map((band, h) => {
      const had = known?.[g]?.[h] ?? 0;
      const wanted = isUnclear(h) ? band.answered : Math.min(band.answered, CLEAR_DRAW[h]!);
      const open = Math.sqrt(PRIOR[h]! * (1 - PRIOR[h]!));
      return { g, h, had, room: Math.max(0, wanted - had), weight: answered ? ((g === 0 ? SELECTED_WEIGHT : 1) * band.answered * group.posts * open) / answered : 0, take: 0 };
    });
  });
  let left = Math.max(0, Math.floor(budget));
  // First a few of every unclear band of both groups, so that none rests on the prior alone.
  for (let round = 0; round < FEW && left > 0; round++) {
    for (const c of cells) if (left > 0 && isUnclear(c.h) && c.take < c.room && c.had + c.take < FEW) (c.take++, left--);
  }
  let open = cells.filter((c) => c.room > c.take);
  while (left > 0 && open.length > 0) {
    const total = open.reduce((s, c) => s + c.weight, 0);
    const full = open.filter((c) => (left * c.weight) / total >= c.room - c.take);
    if (full.length === 0) {
      const exact = open.map((c) => ({ c, share: (left * c.weight) / total }));
      for (const { c, share } of exact) c.take += Math.floor(share);
      const rest = left - exact.reduce((s, { c }) => s + c.take, 0);
      exact.sort((a, b) => (b.share % 1) - (a.share % 1)).slice(0, rest).forEach(({ c }) => c.take++);
      break;
    }
    for (const c of full) {
      left -= c.room - c.take;
      c.take = c.room;
    }
    open = open.filter((c) => !full.includes(c));
  }
  const plan = groups.map((group) => group.bands.map(() => 0));
  for (const c of cells) plan[c.g]![c.h] = c.had + c.take;
  return plan;
}

export function randoms(seed: number) {
  let s = seed;
  const uniform = (): number => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const normal = (): number => Math.sqrt(-2 * Math.log(1 - uniform())) * Math.cos(2 * Math.PI * uniform());
  const gamma = (a: number): number => {
    if (a < 1) return gamma(a + 1) * Math.pow(1 - uniform(), 1 / a);
    const d = a - 1 / 3;
    const c = 1 / Math.sqrt(9 * d);
    for (;;) {
      let x: number;
      let v: number;
      do {
        x = normal();
        v = 1 + c * x;
      } while (v <= 0);
      v = v * v * v;
      if (Math.log(1 - uniform()) < 0.5 * x * x + d - d * v + d * Math.log(v)) return d * v;
    }
  };
  const beta = (a: number, b: number): number => {
    const x = gamma(a);
    return x / (x + gamma(b));
  };
  const binomial = (n: number, p: number): number => {
    if (n <= 0) return 0;
    if (n <= 30) {
      let k = 0;
      for (let i = 0; i < n; i++) if (uniform() < p) k++;
      return k;
    }
    const q = Math.min(p, 1 - p);
    let k: number;
    if (n * q < 10) {
      // Poisson.
      const floor = Math.exp(-n * q);
      let product = uniform();
      for (k = 0; product > floor && k < n; k++) product *= uniform();
    } else k = Math.min(n, Math.max(0, Math.round(n * q + normal() * Math.sqrt(n * q * (1 - q)))));
    return p <= 0.5 ? k : n - k;
  };
  return { uniform, normal, gamma, beta, binomial };
}

type Random = ReturnType<typeof randoms>;

/** How the unsampled posts of a group could stand in the bands; the last number is of those Jev would refuse. */
function spread(group: StageGroup, random: Random): number[] {
  const answered = group.bands.reduce((n, b) => n + b.answered, 0);
  const unseen = Math.max(0, group.posts - answered - group.refused);
  const counts = [...group.bands.map((b) => b.answered), group.refused];
  const weights = counts.map((c, h) => (unseen === 0 ? 0 : random.gamma(c + (h < group.bands.length || group.refused ? UNSEEN : 0.001))));
  let weightLeft = weights.reduce((a, b) => a + b, 0);
  let postsLeft = unseen;
  return weights.map((w) => {
    const taken = postsLeft === 0 || weightLeft <= 0 ? 0 : random.binomial(postsLeft, Math.min(1, w / weightLeft));
    weightLeft -= w;
    postsLeft -= taken;
    return taken;
  });
}

/** The same as `simulate`, for a check of which nothing was read: see UNREAD_WORTH. */
function simulateUnread(group: StageGroup, selected: boolean, random: Random): Simulated {
  const rest = spread(group, random);
  let yes = 0;
  let rare = 0;
  group.bands.forEach((band, h) => {
    const posts = band.answered + rest[h]!;
    if (BANDS[h]! >= MATCHES_FROM) yes += posts;
    else rare += random.binomial(posts, random.beta(UNREAD_WORTH * PRIOR[h]!, UNREAD_WORTH * (1 - PRIOR[h]!)));
  });
  const certain = selected ? yes * (JEV_YES_RIGHT + random.uniform() * (1 - JEV_YES_RIGHT)) + rare : Math.max(0, yes - JEV_FALSE * (group.posts - yes));
  const count = yes * (1 + random.uniform() * JEV_YES_MISSED) + rare;
  return { count, least: certain, fewer: certain, refused: group.refused + rest.at(-1)! };
}

interface Simulated {
  count: number;
  least: number;
  fewer: number;
  refused: number;
}

/**
 * One collection that could have given what was seen: the matching posts of a group as the reader
 * counts them, `fewer` with its wrong "yes" at the rates `falsely` taken out, and how many more there
 * are when the refused ones all match.
 */
function simulate(group: StageGroup, off: number, falsely: number[], random: Random): Simulated {
  const rest = spread(group, random);
  let count = 0;
  let fewer = 0;
  group.bands.forEach((band, h) => {
    // Under 0.05 nothing was ever relevant: a draw there is a look, and counts only when it found one.
    if (h === 0 && band.confirmed === 0) return;
    const open = band.answered - band.read + rest[h]!;
    // A band that nobody read may be anything; under 0.15 the measurement says that it holds little.
    const [a, b] = h < 2 || (h === 6 && band.read > 0) ? [PRIOR_POSTS[h]! * PRIOR[h]!, PRIOR_POSTS[h]! * (1 - PRIOR[h]!)] : band.read > 0 ? [0.5, 0.5] : [1, 1];
    const matching = band.confirmed + random.binomial(open, random.beta(band.confirmed + a, band.read - band.confirmed + b));
    count += off * matching;
    const all = band.answered + rest[h]!;
    // A band nobody read holds no mistake of the reader.
    const wrong = band.read > 0 ? falsely[h]! : 0;
    fewer += off * ((matching - wrong * (band.answered + rest[h]!)) / (1 - wrong));
  });
  // Where the reader confirmed nothing in the whole group, there may be nothing.
  const found = group.bands.some((b) => b.confirmed > 0);
  return { count, least: found ? count : 0, fewer: found ? Math.max(0, fewer) : 0, refused: group.refused + rest.at(-1)! };
}

/**
 * What the group holds as the reader counts it, or by the measured shares where nothing of the whole
 * check was read. A band nobody read beside read ones goes by Jev's threshold.
 */
function pointOf(group: StageGroup, nothingRead: boolean): number | null {
  const answered = group.bands.reduce((n, b) => n + b.answered, 0);
  if (group.posts === 0) return 0;
  if (answered === 0) return null;
  const inSample = group.bands.reduce((n, b, h) => n + (b.read > 0 ? (b.confirmed / b.read) * b.answered : nothingRead ? PRIOR[h]! * b.answered : BANDS[h]! >= MATCHES_FROM ? b.answered : 0), 0);
  return (inSample * group.posts) / answered;
}

const sorted = (values: number[]) => Float64Array.from(values).sort();
const at = (values: Float64Array, p: number): number => values[Math.min(values.length - 1, Math.max(0, Math.round(p * (values.length - 1))))]!;

export function estimateStages(
  selected: StageGroup,
  leftOut: StageGroup,
  limits: ScopeLimits,
  draws = DRAWS,
  known?: KnownPosts,
  /** A large check that isn't a second look at the same question, as that of criteria is (#148). */
  oneLook = false,
): StageEstimate {
  const groups = [selected, leftOut];
  const measured = groups.every((g) => g.posts === 0 || g.bands.reduce((n, b) => n + b.answered, 0) * 2 >= g.asked);
  const nothingRead = groups.every((g) => g.bands.every((b) => b.read === 0));
  const usual = DEFAULT_SIZES.leftOut + Math.max(0, DEFAULT_SIZES.selected - selected.posts);
  const larger = !oneLook && (selected.asked > DEFAULT_SIZES.selected || leftOut.asked > usual);
  const { ranges, share, total } = simulated(selected, leftOut, nothingRead, draws, larger ? LARGER_TAIL : TAIL);
  const [a, sampled] = groups.map((g, i): GroupEstimate => {
    const point = pointOf(g, nothingRead);
    // By the measured shares it can lie a little outside what Jev's own answers allow.
    return { point: point === null ? null : Math.min(ranges[i]!.high, Math.max(ranges[i]!.low, point)), ...ranges[i]! };
  });
  let b: StageEstimate['leftOut'] = sampled!;
  let shown = share;
  if (known) {
    // What is known to match raises the lower end of the left-out posts (#146). The share only moves
    // where the sample was shown to be wrong: else a “yes” of the reader
    // that the range allows to be wrong would be taken for certain again.
    b = { ...b, ...withKnown(leftOut.posts, b, known) };
    if (b.missed && shown) shown = { low: Math.min(shown.low, a!.low / (a!.low + b.high || 1)), high: shown.high };
  }
  return {
    state: measured ? 'measured' : 'not_measured',
    selected: a!,
    leftOut: b,
    share: measured ? shown : null,
    results: measured ? resultsOf(shown, { low: total.low, high: b.missed ? Math.max(total.high, a!.high + b.high) : total.high }, limits) : [],
  };
}

interface Ranges {
  ranges: [Range, Range];
  share: Range | null;
  total: Range;
}

function simulated(selected: StageGroup, leftOut: StageGroup, nothingRead: boolean, draws: number, tail: number): Ranges {
  const random = randoms(SEED);
  const counts: { low: number[]; high: number[] }[] = [{ low: [], high: [] }, { low: [], high: [] }];
  const shares = { low: [] as number[], high: [] as number[] };
  const totals = { low: [] as number[], high: [] as number[] };
  for (let d = 0; d < draws; d++) {
    const off = READER_OFF[0] + random.uniform() * (READER_OFF[1] - READER_OFF[0]);
    const part = random.uniform();
    const falsely = READER_FALSE_YES.map(([wrong, of]) => Math.min(0.95, part * random.beta(wrong + 0.5, of - wrong + 0.5)));
    const drawn = [selected, leftOut].map((group, i) => {
      // A group that was read not at all has no mistake of the reader in it.
      const one = nothingRead ? simulateUnread(group, i === 0, random) : simulate(group, group.bands.some((b) => b.read > 0) ? off : 1, falsely, random);
      const counted = Math.round(Math.min(group.posts, one.least));
      const range = { low: Math.round(Math.min(group.posts, one.fewer)), high: Math.round(Math.min(group.posts, one.count + one.refused)) };
      counts[i]!.low.push(range.low);
      counts[i]!.high.push(range.high);
      return { ...one, range, counted };
    });
    const [a, b] = drawn as [(typeof drawn)[number], (typeof drawn)[number]];
    // Whether the collection has too little is asked of what the reader counted: that its wrong “yes” is
    // allowed for is for the share, and mustn't turn a selection that fits into a doubt about both.
    totals.low.push(a.counted + b.counted);
    totals.high.push(a.range.high + b.range.high);
    // The share from the counts before they are cut to the group's size, so that a mistake of the
    // reader, which is the same for both groups, cancels in it.
    if (a.count + a.refused + b.count + b.refused >= 0.5) {
      shares.low.push(a.least + b.count + b.refused > 0 ? a.least / (a.least + b.count + b.refused) : 1);
      shares.high.push(a.count + a.refused + b.fewer > 0 ? (a.count + a.refused) / (a.count + a.refused + b.fewer) : 0);
    }
  }
  const range = (of: { low: number[]; high: number[] }): Range => ({ low: at(sorted(of.low), tail), high: at(sorted(of.high), 1 - tail) });
  return {
    ranges: [range(counts[0]!), range(counts[1]!)],
    share: shares.low.length > 0 ? { low: at(sorted(shares.low), tail), high: at(sorted(shares.high), 1 - tail) } : null,
    total: range(totals),
  };
}

/** Every result that the range of the share and of all matching posts still allows. */
function resultsOf(share: Range | null, { low, high }: Range, limits: ScopeLimits): ScopeResult[] {
  const results: ScopeResult[] = [];
  if (share && high >= limits.tooLittle) {
    if (share.high >= limits.fitsShare) results.push('fits');
    if (share.low < limits.fitsShare && share.high >= limits.mayMissShare) results.push('may_miss');
    if (share.low < limits.mayMissShare) results.push('other');
  }
  if (low < limits.tooLittle || low === 0 || !share) results.push('too_little');
  return results;
}
