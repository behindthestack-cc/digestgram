import { describe, expect, it } from 'vitest';
import { lowYesOf, perturbedOf, reread, rowOf, type Line } from '../scripts/scopeMeasure/checks.js';
import type { ReplayReport } from '../scripts/scopeMeasure/run.js';
import { estimateStages } from '../src/server/scopeCheck/secondStage.js';
import { DEFAULT_LIMITS } from '../src/shared/scopeCheck.js';

const group = { posts: 100, asked: 40, refused: 0, bands: [0, 1, 2, 3, 4, 5, 6].map(() => ({ answered: 5, read: 5, confirmed: 2 })) };
const given = { selected: group, leftOut: group, known: { matching: 0, surely: 0, found: 0, foundMatching: 0, foundOpen: 0, rest: { answered: 35, matching: 0, refused: 0 } }, again: false };
const truth = { selected: 40, leftOut: 10, share: 0.8, result: 'fits' as const };
const got = (result: 'fits' | 'other', low = 0, high = 100) => ({ state: 'measured' as const, selected: { low, high }, leftOut: { low, high }, share: { low: low / 100, high: high / 100 }, results: [result] });
const line = (seed: number, more: Partial<Line> = {}): Line => ({ selection: 'a', unread: 'drawn', way: 'real', target: null, kind: 'check', seed, variant: 0, larger: 0, given, truth, got: got('fits'), stopped: false, low: false, ...more });

const lines = [
  line(1, { stopped: true }),
  // Seed 1 takes two larger samples: the last one counts.
  line(1, { larger: 1, got: got('other') }),
  line(1, { larger: 2, got: got('other', 90), stopped: true }),
  line(2, { low: true, got: got('other') }),
  line(1, { kind: 'put in', got: got('other') }),
  line(1, { kind: 'one fewer selected', got: got('other') }),
  line(2, { kind: 'one more left out', got: got('other') }),
];

describe('the tables from the stored checks', () => {
  it('counts a row, its larger samples, the checks with a "yes" under 0.05 and the changed readings', () => {
    const row = rowOf(lines, true);
    expect(row).toMatchObject({ checks: 2, results: { fits: 50, other: 50 }, shareHeld: 100, stopped: 50 });
    expect(row.larger).toMatchObject({ checks: 2, results: { other: 100 }, shareHeld: 50, offered: 50, samples: 1, stopped: 50 });
    expect(lowYesOf('a', 'drawn', lines).map((r) => [r.held, r.row.checks])).toEqual([['no', 1], ['yes', 1], ['put in', 1]]);
    expect(perturbedOf('a', lines)).toEqual({ label: 'a', checks: 2, oneFewerSelected: 50, oneMoreLeftOut: 0 });
  });

  it('estimates anew only the checks it is told to, and counts the others as stored', () => {
    const report: ReplayReport = { seeds: 2, rows: [{ label: 'a', way: 'real', target: null, unread: 'drawn', truth, truthShare: 0.8, ...rowOf(lines, true) }], unreached: [], perturbed: [perturbedOf('a', lines)!], lowYes: lowYesOf('a', 'drawn', lines), first: [] };
    expect(reread(report, lines, () => got('fits'), () => false)).toEqual(report);
    const anew = reread(report, lines, () => got('fits'), (l) => l.low);
    expect(anew.rows[0]!.results).toEqual({ fits: 100 });
    expect(anew.rows[0]!.larger!.results).toEqual({ other: 50, fits: 50 });
  });

  it('estimates a check that asked every left-out post without what is known beside the sample, as the app does', () => {
    const all = { ...group, posts: group.asked };
    const known = { ...given.known, matching: 30, surely: 30, found: 30, foundMatching: 30 };
    const report: ReplayReport = { seeds: 1, rows: [{ label: 'a', way: 'real', target: null, unread: 'drawn', truth, truthShare: 0.8, ...rowOf([line(1)], false) }], unreached: [], perturbed: [], lowYes: [], first: [] };
    const anew = reread(report, [line(1, { given: { ...given, leftOut: all, known } })]);
    const app = estimateStages(group, all, DEFAULT_LIMITS, undefined, undefined, { again: false });
    expect(anew.lowYes[0]).toMatchObject({ low: app.share!.low, high: app.share!.high });
  });
});
