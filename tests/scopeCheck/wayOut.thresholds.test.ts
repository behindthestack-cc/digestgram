import { describe, expect, it } from 'vitest';
import { suggestThresholds, type FoundAnswer } from '../../src/server/scopeCheck/thresholds.js';
import { judgeAgain } from '../../src/server/filter/jev.js';
import type { JevVerdict } from '../../src/shared/types.js';

/** Lower thresholds for the posts that matter and were left out (#149): code alone, no model. */

const verdict = (relevance: number, signal: number, kind: string | null = 'report'): JevVerdict => ({ relevance, signal, kind: kind as JevVerdict['kind'], keep: false, reason: 'jev_off_topic' });
const NOW = { relevanceThreshold: 0.55, minSignal: 0.35, dropKinds: ['promotion' as const, 'off_topic' as const] };
const drawn = (relevance: number, signal: number, stands = 1): FoundAnswer => ({ verdict: verdict(relevance, signal), stands });
const share = (found: FoundAnswer[], at: typeof NOW) => {
  const let_in = found.filter((f) => f.verdict && judgeAgain(f.verdict, at).keep);
  const weight = (list: FoundAnswer[]) => list.reduce((n, f) => n + f.stands, 0);
  return { posts: let_in.length / found.length, weight: weight(let_in) / weight(found) };
};

describe('suggested thresholds', () => {
  it('are the highest that let in 80 % of the found posts, rounded down to 0.05', () => {
    const found = [drawn(0.91, 0.8), drawn(0.72, 0.6), drawn(0.5, 0.5), drawn(0.47, 0.3), drawn(0.1, 0.05)];
    expect(suggestThresholds(found, NOW, [])).toMatchObject({ relevanceThreshold: 0.45, minSignal: 0.3, reaches: true });
  });

  it('counts a post of the random draw for as many posts as it stands for', () => {
    // Four posts of the search would do at 0.5; the one of the draw stands for 40 and is at 0.2.
    const found = [drawn(0.6, 0.6), drawn(0.55, 0.6), drawn(0.52, 0.6), drawn(0.5, 0.6), drawn(0.2, 0.6, 40)];
    expect(suggestThresholds(found, NOW, [])).toMatchObject({ relevanceThreshold: 0.2 });
  });

  it('never goes above what the selection has, nor under 0', () => {
    expect(suggestThresholds([drawn(0.99, 0.99)], NOW, [])).toMatchObject({ relevanceThreshold: 0.55, minSignal: 0.35 });
    expect(suggestThresholds([drawn(0.01, 0.02)], NOW, [])).toMatchObject({ relevanceThreshold: 0, minSignal: 0, reaches: true });
    expect(suggestThresholds([drawn(0.01, 0.99)], { ...NOW, relevanceThreshold: 0.32 }, [])).toMatchObject({ relevanceThreshold: 0, minSignal: 0.35 });
  });

  it('says what keeps them out when thresholds can’t do it', () => {
    const found: FoundAnswer[] = [
      { verdict: verdict(0.9, 0.9, 'promotion'), stands: 1 },
      { verdict: verdict(0.9, 0.9, 'off_topic'), stands: 1 },
      { verdict: null, stands: 1 },
      drawn(0.4, 0.4),
    ];
    expect(suggestThresholds(found, NOW, [])).toMatchObject({ reaches: false, relevanceThreshold: 0.55, minSignal: 0.35, keptOut: { promotion: 1, off_topic: 1, unanswered: 1 } });
  });

  it('can’t be worked out without a found post', () => {
    expect(suggestThresholds([], NOW, [])).toMatchObject({ reaches: false, found: 0 });
  });

  it('of two equal ways takes the one that lets in fewer other posts', () => {
    const found = [drawn(0.3, 0.9), drawn(0.9, 0.3), drawn(0.9, 0.9), drawn(0.9, 0.9), drawn(0.9, 0.9)];
    const others = Array.from({ length: 10 }, () => verdict(0.4, 0.9));
    expect(suggestThresholds(found, { ...NOW, relevanceThreshold: 0.95, minSignal: 0.95 }, others)).toMatchObject({ relevanceThreshold: 0.9, minSignal: 0.3 });
  });

  it('let in at least 80 % of the found posts of any collection, or say that they can’t', () => {
    let s = 7;
    const random = () => (s = (s * 48271) % 2147483647) / 2147483647;
    for (let run = 0; run < 400; run++) {
      const found: FoundAnswer[] = Array.from({ length: 1 + Math.floor(random() * 25) }, () => ({
        verdict: random() < 0.1 ? null : verdict(random(), random(), random() < 0.15 ? 'promotion' : 'report'),
        stands: random() < 0.6 ? 1 + random() * 30 : 1,
      }));
      const now = { ...NOW, relevanceThreshold: random() < 0.5 ? 0.55 : random(), minSignal: random() < 0.5 ? 0.35 : random() };
      const out = suggestThresholds(found, now, []);
      expect(out.relevanceThreshold).toBeGreaterThanOrEqual(0);
      expect(out.relevanceThreshold).toBeLessThanOrEqual(now.relevanceThreshold);
      expect(out.minSignal).toBeLessThanOrEqual(now.minSignal);
      const got = share(found, { ...now, ...out });
      if (out.reaches) {
        expect(got.posts).toBeGreaterThanOrEqual(0.8 - 1e-9);
        expect(got.weight).toBeGreaterThanOrEqual(0.8 - 1e-9);
      } else {
        const most = share(found, { ...now, relevanceThreshold: 0, minSignal: 0 });
        expect(Math.min(most.posts, most.weight)).toBeLessThan(0.8);
      }
    }
  });
});

describe('suggested thresholds, of two ways', () => {
  it('takes the lower relevance when that one lets in fewer other posts', () => {
    const found = [drawn(0.3, 0.9), drawn(0.9, 0.3), drawn(0.9, 0.9), drawn(0.9, 0.9), drawn(0.9, 0.9)];
    const others = Array.from({ length: 10 }, () => verdict(0.9, 0.4));
    expect(suggestThresholds(found, { ...NOW, relevanceThreshold: 0.95, minSignal: 0.95 }, others)).toMatchObject({ relevanceThreshold: 0.3, minSignal: 0.9 });
  });
});
