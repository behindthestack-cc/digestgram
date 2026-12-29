import { describe, expect, it } from 'vitest';
import { staysOpen } from '../../src/server/scopeCheck/settle.js';
import { estimateStages, type StageGroup } from '../../src/server/scopeCheck/secondStage.js';
import { DEFAULT_LIMITS } from '../../src/shared/scopeCheck.js';

/** Whether the second model's mistakes keep a check open, whatever it reads (#151). */

const group = (posts: number, asked: number, yes: number, read: number, confirmed: number): StageGroup => ({
  posts,
  asked,
  refused: 0,
  bands: [asked - yes, 0, 0, 0, 0, 0, yes].map((answered, h) => ({ answered, read: h === 6 ? read : 0, confirmed: h === 6 ? confirmed : 0 })),
});
const openNow = (a: StageGroup, b: StageGroup) => estimateStages(a, b, DEFAULT_LIMITS).results.length > 1;

describe('a check that isn’t sure', () => {
  it('stays open where the shares lie on the border between two results', () => {
    const [a, b] = [group(400, 100, 40, 20, 18), group(4000, 400, 4, 4, 4)];
    expect(openNow(a, b)).toBe(true);
    expect(staysOpen(a, b, DEFAULT_LIMITS, false)).toBe(true);
  });

  it('isn’t kept open by the second model where only the sample or the reading was small', () => {
    // Four of 40 left-out posts are doubtful, and the second model says “no” to them: too few to rule out more.
    const doubtful = group(2000, 40, 0, 0, 0);
    doubtful.bands[3] = { answered: 4, read: 4, confirmed: 0 };
    const kept = group(200, 20, 16, 16, 16);
    expect(openNow(kept, doubtful)).toBe(true);
    expect(staysOpen(kept, doubtful, DEFAULT_LIMITS, false)).toBe(false);
    // All posts asked, as in a check of criteria, and three of them read.
    const [whole, left] = [group(600, 600, 600, 2, 2), group(3000, 3000, 0, 0, 0)];
    expect(staysOpen(whole, left, DEFAULT_LIMITS, true)).toBe(false);
  });
});
