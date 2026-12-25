import { describe, expect, it } from 'vitest';
import { judge, tally, verdictOf, type Seen } from '../scripts/scopeMeasure/summary.js';
import type { Truth } from '../scripts/scopeMeasure/world.js';

const seen = (share: [number, number] | null, results: Seen['results'], selected: [number, number] = [50, 60], leftOut: [number, number] = [0, 10]): Seen => ({
  state: 'measured',
  selected: { low: selected[0], high: selected[1] },
  leftOut: { low: leftOut[0], high: leftOut[1] },
  share: share && { low: share[0], high: share[1] },
  results,
});
const truth = (selected: number, leftOut: number, result: Truth['result']): Truth => ({ selected, leftOut, share: selected / (selected + leftOut), result });

describe('what a replayed check is compared with', () => {
  it('holds the truth only inside the ranges and calls a clear result wrong by the rules', () => {
    expect(judge(seen([0.8, 1], ['fits']), truth(55, 5, 'fits'))).toEqual({ share: true, selected: true, leftOut: true, wrong: null, notSure: false });
    expect(judge(seen([0.85, 1], ['fits']), truth(55, 15, 'may_miss'))).toMatchObject({ share: false, leftOut: false, wrong: 'fits' });
    expect(judge(seen([0.1, 0.4], ['other']), truth(55, 5, 'fits'))).toMatchObject({ wrong: 'other' });
    expect(judge(seen([0.6, 0.7], ['may_miss']), truth(95, 5, 'fits'))).toMatchObject({ wrong: 'may_miss' });
    expect(judge(seen([0.6, 0.7], ['may_miss']), truth(90, 10, 'fits'))).toMatchObject({ wrong: null });
    expect(judge(seen([0.4, 1], ['fits', 'may_miss']), truth(30, 30, 'may_miss'))).toMatchObject({ wrong: null, notSure: true });
  });

  it('counts per hundred and says which rule fails', () => {
    const t = tally();
    for (let i = 0; i < 100; i++) t.add(seen([0.8, 1], ['fits']), i < 6 ? truth(30, 30, 'may_miss') : truth(55, 5, 'fits'));
    const row = t.row();
    expect(row).toMatchObject({ checks: 100, shareHeld: 94, wrongFits: 6, results: { fits: 100 }, notSure: 0 });
    expect(verdictOf([{ label: 'a', truthShare: 0.9, ...row }])).toEqual({ tells: false, failures: [expect.stringContaining('wrong "fits"')] });
    expect(verdictOf([{ label: 'a', truthShare: 0.9, ...row, wrongFits: 5, shareHeld: 89 }]).failures).toEqual([expect.stringContaining('true share outside')]);
    expect(verdictOf([{ label: 'a', truthShare: 0.9, ...row, wrongFits: 0 }])).toEqual({ tells: true, failures: [] });
    expect(verdictOf([{ label: 'a', truthShare: null, ...row, wrongFits: 0, leftOutHeld: 89.4 }]).failures).toEqual(['a: true number left out outside its range in 10.6 of 100']);
  });
});
