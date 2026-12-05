import { describe, expect, it } from 'vitest';
import { judgeLevel, type GateChannel, type GateConfig } from '../src/server/pipeline/expansionGate.js';
import type { JevVerdict } from '../src/shared/types.js';

const DEFAULTS: GateConfig = { expandMinKeptPosts: 2, expandMinChannelScore: 0.35, gateSamplePosts: 30 };

/** Thresholds at 0: every channel with posts at a classified level passes. */
const OPEN_GATE = { expandMinKeptPosts: 0, expandMinChannelScore: 0 } satisfies Partial<GateConfig>;

function verdict(relevance: number, signal: number, keep = true): JevVerdict {
  return { relevance, signal, kind: null, keep, reason: null };
}

function channel(tgId: string, verdicts: JevVerdict[], over: Partial<GateChannel> = {}): GateChannel {
  return {
    tgId,
    postsFetched: verdicts.length,
    postsAfterPrefilter: verdicts.length,
    verdicts,
    ...over,
  };
}

function judgeOne(c: GateChannel, cfg: Partial<GateConfig> = {}) {
  const [result] = judgeLevel([c], { ...DEFAULTS, ...cfg });
  if (!result) throw new Error('no result');
  return result;
}

describe('judgeLevel', () => {
  describe('score branch', () => {
    it('expands a channel with enough surviving posts and a high enough score', () => {
      // 0.5*0.8 + 0.3*0.6 + 0.2*min(1, 2/4) = 0.4 + 0.18 + 0.1
      const r = judgeOne(channel('a', [verdict(0.8, 0.6), verdict(0.8, 0.6)]));
      expect(r).toEqual({
        tgId: 'a',
        expand: true,
        score: 0.68,
        stats: {
          postsFetched: 2,
          postsAfterPrefilter: 2,
          postsAfterJev: 2,
          meanRelevance: 0.8,
          meanSignal: 0.6,
          keptRatio: 1,
        },
      });
    });

    it('is gated out with a score reason when the surviving-post count passes but the score is too low', () => {
      // 0.5*0.1 + 0.3*0.1 + 0.2*0.5 = 0.18
      const r = judgeOne(channel('a', [verdict(0.1, 0.1), verdict(0.1, 0.1)]), { expandMinKeptPosts: 2 });
      expect(r.expand).toBe(false);
      expect(r.score).toBe(0.18);
      if (!r.expand) expect(r.reason).toBe('score 0.18 below 0.35');
    });

    it('saturates the surviving-post term at 1', () => {
      // 0.5*1 + 0.3*1 + 0.2*1
      expect(judgeOne(channel('a', [verdict(1, 1), verdict(1, 1), verdict(1, 1), verdict(1, 1), verdict(1, 1)])).score).toBe(1);
    });
  });

  describe('surviving-post boundary (expandMinKeptPosts, inclusive)', () => {
    const withSurvivors = (surviving: number) =>
      channel('a', [verdict(0.9, 0.9, surviving > 0), verdict(0.9, 0.9, surviving > 1), verdict(0.9, 0.9, surviving > 2), verdict(0.9, 0.9, surviving > 3)]);

    it('is gated out below the threshold with the surviving-post reason', () => {
      const r = judgeOne(withSurvivors(2), { ...OPEN_GATE, expandMinKeptPosts: 3 });
      expect(r.expand).toBe(false);
      if (!r.expand) expect(r.reason).toBe('only 2 surviving post(s), needs 3');
    });

    it('expands exactly at the threshold', () => {
      expect(judgeOne(withSurvivors(3), { ...OPEN_GATE, expandMinKeptPosts: 3 }).expand).toBe(true);
    });

    it('expands above the threshold', () => {
      expect(judgeOne(withSurvivors(4), { ...OPEN_GATE, expandMinKeptPosts: 3 }).expand).toBe(true);
    });

    it('prefers the surviving-post reason when both checks fail', () => {
      const r = judgeOne(channel('a', [verdict(0, 0, true)]), { expandMinKeptPosts: 5, expandMinChannelScore: 0.9 });
      if (!r.expand) expect(r.reason).toBe('only 1 surviving post(s), needs 5');
    });
  });

  describe('score boundary (expandMinChannelScore, inclusive)', () => {
    const c = () => channel('a', [verdict(0.1, 0.1), verdict(0.1, 0.1)]); // score 0.18

    it('expands when the score equals the threshold', () => {
      expect(judgeOne(c(), { expandMinChannelScore: 0.18 }).expand).toBe(true);
    });

    it('is gated out just below the score', () => {
      const r = judgeOne(c(), { expandMinChannelScore: 0.181 });
      expect(r.expand).toBe(false);
      if (!r.expand) expect(r.reason).toBe('score 0.18 below 0.181');
    });
  });

  describe('gate sample', () => {
    // 4 verdicts, 3 surviving. Sample of 2 sees rel 1 and 0.5, sig 0.5 and 0.5.
    const posts = () => [verdict(1, 0.5, true), verdict(0.5, 0.5, false), verdict(0, 0, true), verdict(0, 0, true)];

    it('averages over the first gateSamplePosts verdicts, dropped posts included', () => {
      const r = judgeOne(channel('a', posts()), { ...OPEN_GATE, gateSamplePosts: 2 });
      expect(r.stats.meanRelevance).toBe(0.75);
      expect(r.stats.meanSignal).toBe(0.5);
    });

    it('counts surviving posts over all verdicts, not only the sample', () => {
      const r = judgeOne(channel('a', posts()), { ...OPEN_GATE, gateSamplePosts: 2 });
      expect(r.stats.postsAfterJev).toBe(3);
    });

    it('uses every verdict when the sample is larger than the verdict list', () => {
      const r = judgeOne(channel('a', posts()), { ...OPEN_GATE, gateSamplePosts: 100 });
      expect(r.stats.meanRelevance).toBe(0.375);
      expect(r.stats.meanSignal).toBe(0.25);
    });

    it.each([0, -5])('treats a sample size of %i as 1', (size) => {
      const r = judgeOne(channel('a', posts()), { ...OPEN_GATE, gateSamplePosts: size });
      expect(r.stats.meanRelevance).toBe(1);
      expect(r.stats.meanSignal).toBe(0.5);
    });

    it('sums the means in verdict order', () => {
      const r = judgeOne(channel('a', [verdict(0.1, 0.2), verdict(0.2, 0.4), verdict(0.7, 0.9)]), OPEN_GATE);
      expect(r.stats.meanRelevance).toBe((0.1 + 0.2 + 0.7) / 3);
      expect(r.stats.meanSignal).toBe((0.2 + 0.4 + 0.9) / 3);
    });
  });

  describe('keptRatio', () => {
    it('is surviving posts over posts fetched', () => {
      const r = judgeOne(channel('a', [verdict(0.5, 0.5), verdict(0.5, 0.5), verdict(0.5, 0.5, false)], { postsFetched: 4 }), OPEN_GATE);
      expect(r.stats.keptRatio).toBe(0.5);
    });

    it('is 0 when nothing was fetched', () => {
      const r = judgeOne(channel('a', [verdict(0.5, 0.5)], { postsFetched: 0 }), OPEN_GATE);
      expect(r.stats.keptRatio).toBe(0);
    });
  });

  describe('empty level', () => {
    const empty = () => [
      channel('a', [], { postsFetched: 3, postsAfterPrefilter: 0 }),
      channel('b', [], { postsFetched: 0, postsAfterPrefilter: 0 }),
    ];

    it('gates out every channel with zeroed Jev stats under default thresholds', () => {
      const results = judgeLevel(empty(), DEFAULTS);
      expect(results).toEqual([
        {
          tgId: 'a',
          expand: false,
          score: 0,
          reason: 'only 0 surviving post(s), needs 2',
          stats: { postsFetched: 3, postsAfterPrefilter: 0, postsAfterJev: 0, meanRelevance: 0, meanSignal: 0, keptRatio: 0 },
        },
        {
          tgId: 'b',
          expand: false,
          score: 0,
          reason: 'only 0 surviving post(s), needs 2',
          stats: { postsFetched: 0, postsAfterPrefilter: 0, postsAfterJev: 0, meanRelevance: 0, meanSignal: 0, keptRatio: 0 },
        },
      ]);
    });

    it('still gates out with both thresholds at 0', () => {
      const results = judgeLevel(empty(), { ...OPEN_GATE, gateSamplePosts: 30 });
      expect(results.map((r) => r.expand)).toEqual([false, false]);
      for (const r of results) {
        expect(r.score).toBe(0);
        if (!r.expand) expect(r.reason).toBe('score 0 below 0');
      }
    });

    it('returns an empty array for no channels', () => {
      expect(judgeLevel([], DEFAULTS)).toEqual([]);
    });
  });

  describe('channel with no verdicts at a non-empty level', () => {
    const level = () => [
      channel('a', [verdict(0.9, 0.9), verdict(0.9, 0.9)]),
      channel('b', [], { postsFetched: 5, postsAfterPrefilter: 3 }),
    ];

    it('keeps zero means and is gated out under default thresholds', () => {
      const [, b] = judgeLevel(level(), DEFAULTS);
      expect(b).toEqual({
        tgId: 'b',
        expand: false,
        score: 0,
        reason: 'only 0 surviving post(s), needs 2',
        stats: { postsFetched: 5, postsAfterPrefilter: 3, postsAfterJev: 0, meanRelevance: 0, meanSignal: 0, keptRatio: 0 },
      });
    });

    it('passes the gate with thresholds at 0, since only an empty level is special', () => {
      const [a, b] = judgeLevel(level(), { ...OPEN_GATE, gateSamplePosts: 30 });
      expect(a?.expand).toBe(true);
      expect(b?.expand).toBe(true);
    });
  });

  describe('contract', () => {
    it('returns one result per input channel in input order', () => {
      const results = judgeLevel(
        [channel('c', [verdict(0.9, 0.9), verdict(0.9, 0.9)]), channel('a', [verdict(0, 0)]), channel('b', [verdict(0.9, 0.9), verdict(0.9, 0.9)])],
        DEFAULTS,
      );
      expect(results.map((r) => r.tgId)).toEqual(['c', 'a', 'b']);
      expect(results.map((r) => r.expand)).toEqual([true, false, true]);
    });

    it('returns fresh stats and does not mutate the input', () => {
      const input = [channel('a', [verdict(0.9, 0.9), verdict(0.4, 0.2, false)], { postsFetched: 3 })];
      const before = JSON.parse(JSON.stringify(input));
      const first = judgeLevel(input, DEFAULTS);
      expect(input).toEqual(before);
      const second = judgeLevel(input, DEFAULTS);
      expect(second).toEqual(first);
      expect(second[0]?.stats).not.toBe(first[0]?.stats);
    });
  });
});
