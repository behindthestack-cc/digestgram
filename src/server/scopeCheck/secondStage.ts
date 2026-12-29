// The estimate of a scope check with its second stage (#147): a stronger model, the reader, reads a
// random draw of each band of Jev's probability, and the share it confirms counts for the whole band,
// so that what Jev misses is in the numbers and its wrong "yes" answers are taken out of them. Pure
// numbers: no database, no model.
//
// The range is the middle 90% of a few thousand simulated collections that could have given what was
// seen: how the sample's bands stand in the whole group, how many of a band's unread posts match, and
// how far the reader itself is off, which is the same for both groups and so largely cancels in the
// share. The draws have a fixed seed: the same check always gives the same numbers.

import { MATCHES_FROM, type ScopeLimits, type ScopeResult } from '../../shared/scopeCheck.js';
import { withKnown, type GroupEstimate, type KnownPosts, type Range } from './estimate.js';
import { asJudged, onlyOpen, openIn, openShare, slipsOf, unjudged, type Answer, type Judged, type Slips } from './judged.js';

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
export const MEASURED: readonly (readonly [number, number])[] = [[0, 201], [2, 73], [7, 49], [5, 54], [12, 52], [19, 50], [132, 177]];
const PRIOR_POSTS = [3, 3, 0.5, 0.5, 0.5, 0.5, 0.5];
const PRIOR = MEASURED.map(([yes, all]) => (yes + 0.5) / (all + 1));
/**
 * The reader against the strong model, from the same measurement: it says "yes" 24 to 58% too often
 * and misses 8 to 41%. So what it would count may be this many times too high or too low. The two
 * lists judged in #151 by a third model (see `READER_FALSE_YES`) lie inside: 1.14 and 0.99 matching posts
 * for each “yes”.
 */
const READER_OFF = [0.6, 1.35] as const;
/**
 * How often the reader is wrong, by band of Jev's probability, from three measurements added up (#151):
 * the stored one on Persian and Russian posts with projects' own criteria, 10 posts per request, against
 * a strong model (docs/research/unclear-posts.md); 62 posts of one question; and 100 posts of the check
 * of one selection's criteria. These two were judged one by one by a third, stronger model (Claude
 * Opus 5.6), which didn't know what Jev and the reader had said; no human has judged them. The counts
 * aren't whole, because a post that judge was unsure of counts half on each side, and each of the 100 for
 * as many as it was drawn from.
 *
 * `READER_FALSE_YES`: [posts it called matching that don't match, posts that don't match].
 * `READER_MISSES`: [matching posts it said “no” to, matching posts].
 *
 * A wrong “yes” doesn't cancel in the share as `READER_OFF` does, for the posts that don't match are
 * spread over the groups otherwise than those that do. So it is taken out of what was confirmed, of a
 * group as a whole: what one band leaves over is weighed against what another takes away.
 *
 * Each simulated collection draws one factor for how this question's rates lie to these, the same for
 * both groups and all bands: log-normal, around `level`, which is that of the two lists of the third
 * model, with the spread `spread`. The three differ by no more than chance alone would make them, but
 * three can't show that all questions are alike: the spread is an assumed one of 1.5 times, and how
 * unsure the level is. A model that judges is no truth either: what all of them get wrong stays unseen.
 * The clear bands rest on few posts.
 */
export const READER_FALSE_YES: (readonly [number, number])[] = [[0, 66], [1, 72.5], [4.8, 64.5], [5.8, 66.6], [8.2, 58.4], [13.2, 43.3], [12, 23]];
export const READER_MISSES: (readonly [number, number])[] = [[0, 0], [0.5, 2.5], [5.7, 9.5], [2.8, 9.4], [6.4, 24.6], [4.4, 23.7], [2, 20]];
/** Of the wrong “yes” the factor is on the rate, of the misses on the odds of a miss. */
export const READER_FACTOR = { falseYes: { level: 0.69, spread: 0.5 }, misses: { level: 1.21, spread: 0.49 } };
/**
 * Beside what is common to all its answers the reader is wrong about single posts by chance, and in a
 * small group that doesn't even out: a count of its “yes” is off by about the root of this share of it.
 * It finds about three in four of the matching posts, which gives (1 - 0.75) / 0.75.
 */
const READER_CHANCE = 0.3;
/**
 * Under 0.05 nothing was ever relevant. A reader that says “yes” to more than half of at least so many
 * of these posts says it to nearly everything, or Jev was wrong all along: code can't tell which, so
 * nothing counts for certain then.
 *
 * The other way round, one that says “no” to every one of at least so many posts from 0.80 on fits
 * neither a subject that is there (it finds about 9 in 10 of these) nor one that isn't (it lets about a
 * third of Jev's wrong ones pass). So all of these posts may match then.
 */
const LOOKS_THAT_TELL = 5;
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
 * And for a check that draws again after another one of the same question. Whoever goes on until the
 * check is sure stops at ranges that happen to be narrow: with the same tail the last range held the
 * truth in 81 to 83 of 100 at the worst, under the 85 that #145 asks for. How many posts a check asks
 * doesn't matter: a large one that is the first look keeps the usual tail.
 */
const AGAIN_TAIL = 0.015;
export const DRAWS = 4000;
const SEED = 68;

/** One band of a group: the sampled posts Jev answered into it, those the reader read and confirmed. */
interface StageBand {
  answered: number;
  read: number;
  confirmed: number;
  /** What a person said of posts read here (#167): see judged.ts. */
  judged?: Judged;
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
    for (const c of cells) {
      if (left > 0 && isUnclear(c.h) && c.take < c.room && c.had + c.take < FEW) {
        c.take++;
        left--;
      }
    }
  }
  let open = cells.filter((c) => c.room > c.take);
  while (left > 0 && open.length > 0) {
    const total = open.reduce((s, c) => s + c.weight, 0);
    const full = open.filter((c) => (left * c.weight) / total >= c.room - c.take);
    if (full.length === 0) {
      const exact = open.map((c) => ({ c, share: (left * c.weight) / total }));
      for (const { c, share } of exact) c.take += Math.floor(share);
      const rest = left - exact.reduce((s, { share }) => s + Math.floor(share), 0);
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

/** The left-out posts a model says match, by band: those the reader read, and Jev's “yes” that nobody read. */
export interface SaidBand {
  read: number;
  confirmed: number;
  jevYes: number;
  /** Of those the reader confirmed, how many a person has answered for: they are not counted here (#167). */
  judged?: number;
}

/**
 * How many of the posts that a model says match surely do (19 times in 20), at the measured rates of a
 * wrong “yes”: a search asks about many posts, and a few wrong answers among them are no find.
 */
export function surelyMatching(bands: SaidBand[], matters = 0): number {
  const { level, spread } = READER_FACTOR.falseYes;
  let expected = 0;
  let variance = 0;
  let wrongYes = 0;
  // Of n posts a share measured on `of` posts: chance, and how little `of` posts say about it.
  const add = (n: number, share: number, of: number) => (variance += n * share * (1 - share) * (1 + n / (of + 2)));
  let said = 0;
  bands.forEach((counted, h) => {
    const { read, confirmed, jevYes } = unjudged(counted);
    said += confirmed + jevYes;
    const [wrong, of] = READER_FALSE_YES[h]!;
    const falsely = Math.min(0.95, (level * (wrong + 0.5)) / (of + 1));
    wrongYes += read * falsely;
    expected += confirmed - read * falsely + jevYes * PRIOR[h]!;
    add(read, falsely, of);
    add(jevYes, PRIOR[h]!, MEASURED[h]![1]);
  });
  // How far this question's rates may lie from the measured ones, which all its posts share.
  variance += wrongYes ** 2 * (Math.exp(spread ** 2) - 1);
  // What a person says matters surely does; the rates of a wrong “yes” are for the others.
  return matters + Math.min(said, Math.max(0, Math.floor(expected - 1.645 * Math.sqrt(variance))));
}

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
  return { count, asAnswered: count, least: certain, fewer: certain, more: certain, refused: group.refused + rest.at(-1)! };
}

interface Simulated {
  /** The matching posts of a group as the reader counts them. */
  count: number;
  /** Of those, the ones in bands where it confirmed something: the others may hold nothing. */
  least: number;
  /**
   * `least` with its wrong “yes” taken out. Under 0.05 there are two ways to count them, and this is the
   * one that gives fewer; `more` the other. Each end of a range takes the one that widens it.
   */
  fewer: number;
  more: number;
  /** `count` without the slips of the person that could add to it (see SLIP). */
  asAnswered: number;
  /** How many more there are when the refused ones all match. */
  refused: number;
}

/** How far the reader is off in one simulated collection, the same for both groups. */
interface ReaderError {
  off: number;
  /** Its rate of wrong “yes” by band. */
  falsely: number[];
  /** How many matching posts there are for each it finds, by band, beside what `off` says of all. */
  missed: number[];
  /** Whether its “yes” says anything, and whether it denies all that Jev is sure of (see LOOKS_THAT_TELL). */
  tells: boolean;
  denies: boolean;
}

/** The factor of one simulated collection on the measured rates (see READER_FALSE_YES). */
const factor = ({ level, spread }: { level: number; spread: number }, random: Random): number => level * Math.exp(spread * random.normal());

const falselyBy = (random: Random): number[] => {
  const by = factor(READER_FACTOR.falseYes, random);
  return READER_FALSE_YES.map(([wrong, of]) => Math.min(0.95, by * random.beta(wrong + 0.5, of - wrong + 0.5)));
};

const NONE_MISSED = BANDS.map(() => 1);
/**
 * Of the posts Jev doubts the reader finds fewer. Where the groups have nothing to do with Jev's answer
 * that cancels in the share; but where Jev's own answer made the groups, as in a check of a selection's
 * criteria (#148), all the doubted ones are on one side, and what is missed there would make the
 * selection look better than it is. So only how a band differs from the clearest one counts.
 */
function missedBy(random: Random): number[] {
  const by = factor(READER_FACTOR.misses, random);
  const finds = READER_MISSES.map(([missed, of]) => {
    const rate = Math.min(0.99, random.beta(missed + 0.5, of - missed + 0.5));
    return 1 / (1 + (by * rate) / (1 - rate));
  });
  return finds.map((f) => Math.max(1, finds.at(-1)! / Math.max(0.1, f)));
}

/** What is supposed of a band's share before anything of it was read. A band that nobody read may be anything; under 0.15 the measurement says that it holds little. */
function priorOf(h: number, read: number): [number, number] {
  if (h < 2 || (h === 6 && read > 0)) return [PRIOR_POSTS[h]! * PRIOR[h]!, PRIOR_POSTS[h]! * (1 - PRIOR[h]!)];
  return read > 0 ? [0.5, 0.5] : [1, 1];
}

/** One collection that could have given what was seen. */
function simulate(group: StageGroup, { off, falsely, missed, tells, denies }: ReaderError, random: Random, slips?: Slips): Simulated {
  const rest = spread(group, random);
  let count = 0;
  let least = 0;
  let fewer = 0;
  let more = 0;
  // What slips of the person add to `count` and to `more`. A post in no band stands for itself alone.
  let addedCount = slips?.more.at(-1) ?? 0;
  let addedMore = addedCount;
  const open = openShare(group);
  group.bands.forEach((read, h) => {
    const band = asJudged(read);
    const all = band.answered + rest[h]!;
    const [a, b] = priorOf(h, band.read);
    // A post read in the sample stands for so many of its band, and so does a slip about it.
    const stands = (all + a + b) / (band.read + a + b);
    const gained = (slips?.more[h] ?? 0) * stands;
    addedCount += off * missed[h]! * gained;
    addedMore += off * gained;
    // Under 0.05 nothing was ever relevant: a draw there is a look, and counts only when it found one.
    if (h === 0 && band.confirmed === 0) return;
    const matching = band.confirmed + random.binomial(all - band.read, random.beta(band.confirmed + a, band.read - band.confirmed + b));
    count += denies && h === 6 ? all : off * missed[h]! * matching;
    // With the slips taken out, for the ends that say fewer.
    const lost = slips?.fewer[h] ?? 0;
    const confirmed = band.confirmed - lost;
    const kept = lost === 0 ? matching : Math.max(confirmed, matching - lost * stands);
    // Where nothing was confirmed there may be nothing.
    const found = confirmed > 0 ? kept : 0;
    // One or two “yes” under 0.05, of which more are wrong than right, would stand for a hundred posts
    // of a band of thousands: there only the posts that were found are certain (#151).
    least += off * (h === 0 ? confirmed : found);
    // A band nobody read holds no mistake of the reader.
    if (band.read === 0) return;
    const without = (yes: number, posts: number) =>
      onlyOpen(off * yes, (off * (yes - falsely[h]! * posts)) / (1 - falsely[h]!), open(read));
    // Under 0.05 the two ways to count them: in the whole band, and among the posts read alone.
    const bothWays = (inBand: number, amongRead: number) => (h === 0 ? [without(inBand, all), without(amongRead, band.read)] : [without(inBand, all)]);
    fewer += Math.min(...bothWays(found, confirmed));
    // The end that says more keeps the “Matters” as they are: slips among them are taken out of the other alone.
    more += Math.max(...bothWays(band.confirmed > 0 ? matching : 0, band.confirmed));
  });
  const chance = random.normal() * Math.sqrt(READER_CHANCE * count);
  const certain = tells && group.bands.some((b) => asJudged(b).confirmed > 0);
  const end = (posts: number) => (certain ? Math.max(0, posts + chance) : 0);
  const asAnswered = Math.max(0, count + chance);
  return { count: asAnswered + addedCount, asAnswered, least: end(least), fewer: end(fewer), more: end(more) + addedMore, refused: group.refused + rest.at(-1)! };
}

/**
 * What the group holds as the reader counts it, or by the measured shares where nothing of the whole
 * check was read. A band nobody read beside read ones goes by Jev's threshold.
 */
function pointOf(group: StageGroup, nothingRead: boolean): number | null {
  const answered = group.bands.reduce((n, b) => n + b.answered, 0);
  if (group.posts === 0) return 0;
  if (answered === 0) return null;
  const inSample = group.bands.map(asJudged).reduce((n, b, h) => n + (b.read > 0 ? (b.confirmed / b.read) * b.answered : nothingRead ? PRIOR[h]! * b.answered : BANDS[h]! >= MATCHES_FROM ? b.answered : 0), 0);
  return (inSample * group.posts) / answered;
}

const sorted = (values: number[]) => Float64Array.from(values).sort();
const at = (values: Float64Array, p: number): number => values[Math.min(values.length - 1, Math.max(0, Math.round(p * (values.length - 1))))]!;

/**
 * What is known to match raises the lower end of the left-out posts (#146). The share only moves where
 * the sample was shown to be wrong: else a “yes” of the reader that the range allows to be wrong would
 * be taken for certain again.
 */
function raisedByKnown(posts: number, sampled: StageEstimate['leftOut'], share: Range | null, asAnswered: number, selected: GroupEstimate, known: KnownPosts, slipped: number): { leftOut: StageEstimate['leftOut']; share: Range | null } {
  // Whether the sample was shown to be wrong is asked as if no answer were a slip, and the higher upper
  // end counts: else the allowance could hide that it was, and make the range narrower.
  const { high, missed } = withKnown(posts, { low: sampled.low, high: asAnswered }, known);
  const leftOut = { ...sampled, low: Math.max(sampled.low, (known.surely ?? known.matching) - slipped), high: Math.max(sampled.high, high), missed };
  if (!leftOut.missed || !share) return { leftOut, share };
  return { leftOut, share: { low: Math.min(share.low, selected.low / (selected.low + leftOut.high || 1)), high: share.high } };
}

/**
 * The share no lower than without what a person dismissed, and no higher than what they say matters
 * leaves room for: that is certain, also of the search’s posts (#167). Of the `said` posts, `certain`
 * remain once a slip is allowed for.
 */
function bounded(share: Range | null, shareFrom: number, selectedHigh: number, said: number, certain: number): Range | null {
  if (!share) return share;
  const from = shareFrom > share.low ? { low: Math.min(shareFrom, share.high), high: share.high } : share;
  if (said <= 0) return from;
  const most = (matter: number) => selectedHigh / (selectedHigh + matter);
  // The bound holds the lower end down too: a slip allowed for mustn't raise that.
  return { low: Math.min(from.low, most(said)), high: Math.min(from.high, certain > 0 ? most(certain) : 1) };
}

/** Of the posts a person says matter, how many don't stay certain. */
const slippedOf = (answers: Answer[], slips: Slips[] | undefined, tail: number): number => (slips ? answers.filter((a) => a.matters).length - at(sorted(slips.map((s) => s.left)), tail) : 0);

/**
 * `again`: an earlier check of the same question drew other or fewer posts, so this one is another look
 * (see AGAIN_TAIL). A complete first stage, or any other first look, leaves it out.
 * `byJev`: Jev's own answers made the groups (see `missedBy`).
 * `shareFrom`: the lower end of the share without the posts a person dismissed, under which it doesn't go (#167).
 * `answers`: what a person said of left-out posts, of which a slip or two is allowed for (see SLIP).
 */
export function estimateStages(selected: StageGroup, leftOut: StageGroup, limits: ScopeLimits, draws = DRAWS, known?: KnownPosts, { again = false, byJev = false, shareFrom = 0, answers = [] as Answer[] } = {}): StageEstimate {
  const groups = [selected, leftOut];
  const measured = groups.every((g) => g.posts === 0 || g.bands.reduce((n, b) => n + b.answered, 0) * 2 >= g.asked);
  const nothingRead = groups.every((g) => g.bands.every((b) => b.read === 0));
  const tail = again ? AGAIN_TAIL : TAIL;
  // A stream of their own: the other draws are the same with answers and without.
  const chances = randoms(SEED + 1);
  const slips = answers.length > 0 ? Array.from({ length: draws }, () => slipsOf(answers, BANDS.length, chances.uniform)) : undefined;
  const { ranges, share, total, asAnswered } = simulated(selected, leftOut, nothingRead, draws, tail, byJev, slips);
  const slipped = slippedOf(answers, slips, tail);
  const [a, sampled] = groups.map((g, i): GroupEstimate => {
    const point = pointOf(g, nothingRead);
    // By the measured shares it can lie a little outside what Jev's own answers allow.
    return { point: point === null ? null : Math.min(ranges[i]!.high, Math.max(ranges[i]!.low, point)), ...ranges[i]! };
  });
  let b: StageEstimate['leftOut'] = sampled!;
  let shown = share;
  if (known) ({ leftOut: b, share: shown } = raisedByKnown(leftOut.posts, b, shown, asAnswered, a!, known, slipped));
  if (!measured) return { state: 'not_measured', selected: a!, leftOut: b, share: null, results: [] };
  const said = known?.byHand ?? 0;
  const byHand = Math.max(0, said - slipped);
  shown = bounded(shown, shareFrom, a!.high, said, byHand);
  return {
    state: 'measured',
    selected: a!,
    leftOut: b,
    share: shown,
    results: resultsOf(shown, { low: Math.max(total.low, byHand), high: b.missed ? Math.max(total.high, a!.high + b.high) : total.high }, limits),
  };
}

interface Ranges {
  ranges: [Range, Range];
  share: Range | null;
  total: Range;
  /** The upper end of the left-out posts as if no answer were a slip. */
  asAnswered: number;
}

function simulated(selected: StageGroup, leftOut: StageGroup, nothingRead: boolean, draws: number, tail: number, byJev: boolean, slips?: Slips[]): Ranges {
  const random = randoms(SEED);
  const counts: { low: number[]; high: number[] }[] = [{ low: [], high: [] }, { low: [], high: [] }];
  const shares = { low: [] as number[], high: [] as number[] };
  const totals = { low: [] as number[], high: [] as number[] };
  const asAnswered: number[] = [];
  const ofBand = (h: number) => ({ read: selected.bands[h]!.read + leftOut.bands[h]!.read, confirmed: selected.bands[h]!.confirmed + leftOut.bands[h]!.confirmed });
  const looks = ofBand(0);
  const tells = looks.read < LOOKS_THAT_TELL || looks.confirmed * 2 <= looks.read;
  const sure = ofBand(6);
  const denies = sure.read >= LOOKS_THAT_TELL && sure.confirmed === 0;
  const open = openIn(leftOut);
  for (let d = 0; d < draws; d++) {
    const off = READER_OFF[0] + random.uniform() * (READER_OFF[1] - READER_OFF[0]);
    const falsely = falselyBy(random);
    const missed = byJev ? missedBy(random) : NONE_MISSED;
    const drawn = [selected, leftOut].map((group, i) => {
      // A group that was read not at all has no mistake of the reader in it.
      const one = nothingRead ? simulateUnread(group, i === 0, random) : simulate(group, { off: group.bands.some((b) => b.read > 0) ? off : 1, falsely, missed, tells, denies }, random, i === 1 ? slips?.[d] : undefined);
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
    asAnswered.push(Math.round(Math.min(leftOut.posts, b.asAnswered + b.refused)));
    // The share from the counts before they are cut to the group's size, so that a mistake of the
    // reader, which is the same for both groups, cancels in it. A collection that holds a post only by a
    // slip says nothing of the share: counted, it could push the ends together.
    if (a.count + a.refused + b.asAnswered + b.refused >= 0.5) {
      const share = (kept: number, left: number, otherwise: number) => (kept + left > 0 ? kept / (kept + left) : otherwise);
      // The wrong “yes” of the reader may lie among the selected posts as well as among the left-out ones.
      // The lower end is the smaller of nothing taken out and the wrong “yes” taken out; the upper end
      // takes them out of the left-out posts.
      const low = share(a.least, b.count + b.refused, 1);
      // As far as a person judged the left-out posts no wrong “yes” is left among them, but it still is among
      // the selected ones: then what may match unread counts in full against these (#167).
      const others = onlyOpen(Math.max(b.count, b.more), b.more, open);
      shares.low.push(Math.min(low, share(a.fewer, others + b.refused, low)));
      shares.high.push(share(a.count + a.refused, b.fewer, 0));
    }
  }
  const range = (of: { low: number[]; high: number[] }): Range => ({ low: at(sorted(of.low), tail), high: at(sorted(of.high), 1 - tail) });
  return {
    ranges: [range(counts[0]!), range(counts[1]!)],
    share: shares.low.length > 0 ? { low: at(sorted(shares.low), tail), high: at(sorted(shares.high), 1 - tail) } : null,
    total: range(totals),
    asAnswered: at(sorted(asAnswered), 1 - tail),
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
