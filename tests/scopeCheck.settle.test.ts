import { describe, expect, it } from 'vitest';
import { staysOpen } from '../src/server/scopeCheck/settle.js';
import type { StageGroup } from '../src/server/scopeCheck/secondStage.js';
import { DEFAULT_LIMITS } from '../src/shared/scopeCheck.js';

/** Whether a larger sample with the same shares could still say anything (#151). */

const group = (posts: number, asked: number, yes: number, read = 0, confirmed = 0): StageGroup => ({
  posts,
  asked,
  refused: 0,
  bands: [asked - yes, 0, 0, 0, 0, 0, yes].map((answered, h) => ({ answered, read: h === 6 ? read : 0, confirmed: h === 6 ? confirmed : 0 })),
});

describe('a larger sample', () => {
  it('stays open where the same shares leave every result possible', () => {
    // No model read after Jev, and Jev alone leaves half of its “yes” open: more posts don’t change that.
    expect(staysOpen(group(400, 100, 25), group(4000, 200, 3), DEFAULT_LIMITS, { selected: 400, leftOut: 4000 })).toBe(true);
  });

  it('can settle where the range is wide only because the sample is small', () => {
    expect(staysOpen(group(2000, 20, 16, 16, 16), group(2000, 20, 0), DEFAULT_LIMITS, { selected: 2000, leftOut: 2000 })).toBe(false);
  });
});
