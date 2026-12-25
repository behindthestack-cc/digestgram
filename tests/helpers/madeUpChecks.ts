// Made-up collections for the oracle of a check with a second reader (#147): the truth is known, Jev
// misses 40% of the matching posts and gives most of them 0.20 to 0.55, its false "yes" answers are as
// measured, and the reader is right (a), as measured (b) or worse (c).

import { BANDS, bandOf, planReading, type StageGroup } from '../../src/server/scopeCheck/secondStage.js';

/** mulberry32 */
export function randomFrom(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** How likely a post of each band of Jev's probability is, from under 0.05 up to 0.80 and more. */
const MATCHING = [0, 0.05, 0.15, 0.2, 0.15, 0.15, 0.3]; // 40% under 0.5
/** A question far from the collection's subject. */
export const FAR = [0.85, 0.09, 0.03, 0.015, 0.008, 0.004, 0.003];
/** A question close to it, such as the selection's own criteria: many posts that don't match look as if they might. */
export const NEAR = [0.33, 0.24, 0.2, 0.13, 0.07, 0.02, 0.01];
/** As the first real check had it (#145): Jev says a clear “no” of nearly every post that doesn’t match. */
export const REAL_SELECTED = [237, 36, 12, 3, 1, 3, 0];
export const REAL_LEFT = [1167, 25, 7, 1, 0, 0, 0];

export type Reader = 'right' | 'measured' | 'worse';
/** How often the reader says yes to a matching post and to one that doesn't match, by band. */
const FINDS = [0, 0.4, 0.5, 0.7, 0.85, 0.85, 0.95];
const FALSE = [0, 0.02, 0.05, 0.12, 0.2, 0.25, 0.3];
const READERS: Record<Reader, { finds: (h: number) => number; falsely: (h: number) => number }> = {
  right: { finds: () => 1, falsely: () => 0 },
  measured: { finds: (h) => FINDS[h]!, falsely: (h) => FALSE[h]! },
  worse: { finds: (h) => FINDS[h]! * 0.8, falsely: (h) => FALSE[h]! * 1.5 },
};

export interface MadePost {
  band: number;
  truth: boolean;
  /** What the reader would say. */
  says: boolean;
}

export interface MadeGroup {
  posts: number;
  matching: number;
  /** How the posts that don't match are spread over the bands. */
  other: number[];
  /** How those that match are; as `MATCHING` where not said. */
  like?: number[];
}

function pick(weights: number[], u: number): number {
  let rest = u * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < weights.length; i++) {
    rest -= weights[i]!;
    if (rest < 0) return i;
  }
  return weights.length - 1;
}

/** The posts of one group in a random order, so that the first n are a random sample. */
export function madeGroup(spec: MadeGroup, reader: Reader, random: () => number): MadePost[] {
  const { finds, falsely } = READERS[reader];
  const posts = Array.from({ length: spec.posts }, (_, i): MadePost => {
    const truth = i < spec.matching;
    const band = pick(truth ? (spec.like ?? MATCHING) : spec.other, random());
    return { band, truth, says: random() < (truth ? finds(band) : falsely(band)) };
  });
  for (let i = posts.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [posts[i], posts[j]] = [posts[j]!, posts[i]!];
  }
  return posts;
}

/** The sample sizes of #145 for these two groups. */
export const usualSizes = (selected: number): [number, number] => [Math.min(selected, 300), 1200 + Math.max(0, 300 - selected)];

const probabilityIn = (h: number) => (BANDS[h]! + (BANDS[h + 1] ?? 1)) / 2;
if (BANDS.some((_, h) => bandOf(probabilityIn(h)) !== h)) throw new Error('the bands of the made-up posts are not the app’s');

/** A group as a check sees it after Jev and after the planned reading; `budget` in posts, null for none. */
export function seen(posts: [MadePost[], MadePost[]], sizes: [number, number], budget: number | null): [StageGroup, StageGroup] {
  const samples = posts.map((group, g) => group.slice(0, Math.min(sizes[g]!, group.length)));
  const byBand = samples.map((sample) => BANDS.map((_, h) => sample.filter((p) => p.band === h)));
  const groups = byBand.map((bands, g): StageGroup => ({
    posts: posts[g]!.length,
    asked: samples[g]!.length,
    refused: 0,
    bands: bands.map((b) => ({ answered: b.length, read: 0, confirmed: 0 })),
  })) as [StageGroup, StageGroup];
  if (budget !== null) {
    const plan = planReading(groups[0], groups[1], budget);
    groups.forEach((group, g) =>
      group.bands.forEach((band, h) => {
        band.read = plan[g]![h]!;
        band.confirmed = byBand[g]![h]!.slice(0, band.read).filter((p) => p.says).length;
      }),
    );
  }
  return groups;
}

/** The reader "as measured", by band, for a made-up world that draws its own posts. */
export const MEASURED_READER = { finds: FINDS, falsely: FALSE };

/**
 * A group with a fixed number of posts in each band, as a real selection had them, of which `matching`
 * match, spread over the bands by `like`; in a random order.
 */
export function bandedGroup(sizes: number[], matching: number, like: number[], finds: number[], falsely: number[], random: () => number): MadePost[] {
  const inBand = like.map((weight, h) => Math.min(sizes[h]!, Math.round(weight * matching)));
  const posts = sizes.flatMap((size, h) =>
    Array.from({ length: size }, (_, i): MadePost => {
      const truth = i < inBand[h]!;
      return { band: h, truth, says: random() < (truth ? finds[h]! : falsely[h]!) };
    }),
  );
  for (let i = posts.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [posts[i], posts[j]] = [posts[j]!, posts[i]!];
  }
  return posts;
}
