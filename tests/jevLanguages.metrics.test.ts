import { describe, expect, it } from 'vitest';
import {
  agreement,
  estimator,
  irrelevantKept,
  irrelevantShare,
  keptTotal,
  lossReasons,
  missed,
  ranking,
  recommend,
  weigh,
  type Judged,
} from '../scripts/jevLanguages/metrics.js';

/** The numbers of the Jev language measurement, on made-up answers. */

const limits = { relevanceThreshold: 0.55, minSignal: 0.35 };

function item(relevance: number, relevant: boolean, over: { signal?: number; kind?: string } = {}): Judged {
  return { stored: relevance, weight: 1, relevant, arms: { stored: { relevance, signal: over.signal ?? 0.6, kind: over.kind ?? 'news' } } };
}

describe('weigh', () => {
  it('weights each score bin back to its real size', () => {
    // 100 posts scored near 0 and 10 near 0.95 were stored; two of each were judged.
    const population = [...Array<number>(100).fill(0.02), ...Array<number>(10).fill(0.95)];
    const items = weigh([item(0.02, true), item(0.03, false), item(0.95, true), item(0.95, true)], population);
    expect(items.map((i) => i.weight)).toEqual([50, 50, 5, 5]);
    // 50 relevant posts missed, 10 kept: an unweighted sample would have said a third.
    expect(missed('stored', limits)(items)).toBeCloseTo(50 / 60);
    expect(agreement('stored', limits)(items)).toBeCloseTo(60 / 110);
  });
});

describe('the metrics', () => {
  const items = [
    item(0.9, true),
    item(0.8, false),
    item(0.6, true, { signal: 0.1 }),
    item(0.7, true, { kind: 'promotion' }),
    item(0.3, true, { signal: 0.1, kind: 'off_topic' }),
    item(0.1, false),
  ];

  it('count what is missed, what is kept wrongly and how much is kept', () => {
    expect(missed('stored', limits)(items)).toBeCloseTo(3 / 4);
    expect(irrelevantKept('stored', limits)(items)).toBe(1);
    expect(irrelevantShare('stored', limits)(items)).toBeCloseTo(1 / 2);
    expect(keptTotal('stored', limits)(items)).toBe(2);
    expect(agreement('stored', limits)(items)).toBeCloseTo(2 / 6);
  });

  it('say which of the three tests loses the relevant posts, by the first one failed', () => {
    expect(lossReasons('stored', limits, items)).toEqual({ relevance: 1 / 4, signal: 1 / 4, kind: 1 / 4 });
  });

  it('measure how well the relevance scores rank, whatever the threshold', () => {
    expect(ranking('stored')([item(0.9, true), item(0.1, false)])).toBe(1);
    expect(ranking('stored')([item(0.1, true), item(0.9, false)])).toBe(0);
    expect(ranking('stored')([item(0.5, true), item(0.5, false)])).toBe(0.5);
  });
});

describe('estimator', () => {
  const population = [...Array<number>(900).fill(0.05), ...Array<number>(100).fill(0.95)];
  const judged = (relevantLow: number) =>
    weigh([...Array.from({ length: 30 }, (_, i) => item(0.05, i < relevantLow)), ...Array.from({ length: 30 }, (_, i) => item(0.95, i < 27))], population);

  it('gives the weighted value with a 90% range around it, the same every time', () => {
    const e = estimator(judged(3))(missed('stored', limits));
    expect(e.value).toBeCloseTo(90 / 180);
    expect(e.low).toBeGreaterThan(0.2);
    expect(e.low).toBeLessThan(0.45);
    expect(e.high).toBeGreaterThan(0.55);
    expect(e.high).toBeLessThan(0.75);
    expect(estimator(judged(3))(missed('stored', limits))).toEqual(e);
  });

  it('does not claim certainty when no relevant post was found among the low scores', () => {
    const e = estimator(judged(0))(missed('stored', limits));
    expect(e.value).toBe(0);
    expect(e.high).toBeGreaterThan(0.1);
  });

  it('narrows with more posts', () => {
    const wide = estimator(judged(3))(missed('stored', limits));
    const more = weigh([...Array.from({ length: 300 }, (_, i) => item(0.05, i < 30)), ...Array.from({ length: 300 }, (_, i) => item(0.95, i < 270))], population);
    const narrow = estimator(more)(missed('stored', limits));
    expect(narrow.high - narrow.low).toBeLessThan((wide.high - wide.low) / 2);
  });
});

describe('recommend', () => {
  const byDefault = { relevanceThreshold: 0.55, minSignal: 0.35 };
  const rows = (values: [relevance: number, signal: number, missed: number, irrelevant: number][]) =>
    values.map(([relevanceThreshold, minSignal, m, irrelevant]) => ({ limits: { relevanceThreshold, minSignal }, missed: m, irrelevant }));

  it('keeps the default when it misses no more than a third', () => {
    expect(recommend(rows([[0.3, 0.35, 0.1, 50], [0.55, 0.35, 0.33, 10]]), byDefault)).toEqual({ verdict: 'keep', limits: byDefault });
  });

  it('lowers the relevance threshold alone when that is enough, to the highest one that misses less than a fifth', () => {
    const measured = rows([[0.2, 0.35, 0.05, 90], [0.3, 0.35, 0.19, 50], [0.4, 0.35, 0.2, 40], [0.5, 0.1, 0.1, 30], [0.55, 0.35, 0.5, 10]]);
    expect(recommend(measured, byDefault)).toEqual({ verdict: 'lower', limits: { relevanceThreshold: 0.3, minSignal: 0.35 } });
  });

  it('lowers both when the signal threshold stands in the way, to the pair that lets the fewest irrelevant posts in', () => {
    const measured = rows([[0.2, 0.35, 0.4, 50], [0.2, 0.2, 0.05, 90], [0.3, 0.2, 0.15, 70], [0.3, 0.1, 0.12, 80], [0.55, 0.35, 0.5, 10]]);
    expect(recommend(measured, byDefault)).toEqual({ verdict: 'lower both', limits: { relevanceThreshold: 0.3, minSignal: 0.2 } });
  });

  it('warns when no thresholds get there', () => {
    expect(recommend(rows([[0.05, 0.05, 0.25, 90], [0.55, 0.35, 0.5, 10]]), byDefault)).toEqual({ verdict: 'warn', limits: null });
  });

  it('says nothing when no relevant post was judged', () => {
    expect(recommend(rows([[0.55, 0.35, NaN, 10]]), byDefault)).toEqual({ verdict: 'unknown', limits: null });
  });
});
