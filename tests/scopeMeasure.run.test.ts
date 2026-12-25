import { describe, expect, it } from 'vitest';
import { flipped } from '../scripts/scopeMeasure/run.js';
import { measured, type Step } from '../scripts/scopeMeasure/replay.js';
import { DEFAULT_LIMITS } from '../src/shared/scopeCheck.js';
import type { PostRow } from '../src/server/db/scopeChecks.js';

describe('a check with one reading changed', () => {
  it('changes one of the sample, not one that only the search found', () => {
    const row = (postId: number, stratum: 'selected' | 'left_out', place: number | null, reader: boolean): PostRow => ({ postId, stratum, place, probability: 0.3, failure: null, reader });
    const rows = [row(9, 'left_out', null, false), row(1, 'left_out', 0, false), row(2, 'left_out', 1, false), row(3, 'selected', 0, true), row(4, 'selected', 1, true)];
    const size = { selectedSize: 2, leftOutSize: 2 };
    const { measurement } = measured(DEFAULT_LIMITS, { selected: 40, leftOut: 40 }, size, rows, [9], false);
    const step: Step = { rows, ...size, found: [9], again: false, stopped: false, given: {} as never, measurement, larger: null };
    expect(flipped(step, 'left_out', false)!.leftOut).toMatchObject({ matching: 1, known: 1 });
    expect(flipped(step, 'selected', true)!.selected.matching).toBe(1);
    expect(flipped(step, 'selected', false)).toBeNull();
  });
});
