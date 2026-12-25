import { describe, expect, it } from 'vitest';
import { report, type ReportInput } from '../scripts/scopeMeasure/report.js';
import type { ReplayRow } from '../scripts/scopeMeasure/run.js';

/** Invented numbers: a selection the rules bind, and the small one that is only shown. */
const row = (label: string, more: Partial<ReplayRow> = {}): ReplayRow => ({
  label,
  way: 'real',
  target: null,
  unread: 'drawn',
  truth: { selected: 41, leftOut: 10, share: 41 / 51, result: 'fits' },
  truthShare: 41 / 51,
  checks: 100,
  notMeasured: 0,
  shareHeld: 96,
  selectedHeld: 97,
  leftOutHeld: 98,
  results: { fits: 20 },
  notSure: 80,
  wrongFits: 0,
  wrongOther: 0,
  wrongMayMiss: 0,
  larger: null,
  stopped: 0,
  ...more,
});

const input = (rows: ReplayRow[], low: Partial<ReportInput['low']> = {}): ReportInput => ({
  replay: { seeds: 100, rows, unreached: [{ label: '300', way: 'leave', target: 0.25, unread: 'drawn' }], perturbed: [], lowYes: [], first: [] },
  main: '300',
  small: '40 of 90',
  posts: { main: 1200, small: 90, refused: 0, refusedSmall: 0 },
  made: false,
  lines: [],
  prices: { jev: { prompt: 1, completion: 1 }, chat: { prompt: 1, completion: 1 }, reader: { prompt: 1, completion: 1 } },
  probabilities: new Map(),
  verdicts: new Map(),
  blind: null,
  low: { draw: [{ group: 'left out', posts: 900, drawn: 100, yes: 0, unread: 800 }], hand: null, moreRead: 0, ...low },
  criteria: null,
});

const hand = (foundInBand: number) => ({ matches: [], unsure: 0, foundInBand, listedFound: 120, countedFound: 0, scaledFound: 0 });

describe('the report', () => {
  it('says yes when the bound rows keep the rules, and names what the small selection would break', () => {
    const text = report(input([row('300'), row('40 of 90', { shareHeld: 70 })]));
    expect(text).toContain('**Yes, by the rules');
    expect(text).toContain('| 40 of 90 (not held to the rules) |');
    expect(text).toContain('held to them it would break these: 40 of 90, true share 80.4 %: true share outside its range in 30 of 100.');
    expect(text).toContain('| 41 | 10 | 80.4 % | fits |');
    expect(text).toContain('fewer than 30 matching posts would be left: 25 % (made: left out).');
  });

  it('counts the broken rules of the bound rows in its first line and names those of the shown ones apart', () => {
    const text = report(input([row('300'), row('300', { way: 'move', target: 0.8, wrongFits: 7 }), row('300', { way: 'move_low', target: 0.8, selectedHeld: 80 })]));
    expect(text).toContain('broken in 1 place, listed at the end');
    const [, fails, shown] = /## What fails\n([\s\S]*?)\n\nThe other made selections, which are only shown, would break:\n([\s\S]*?)\n\n/.exec(text)!;
    expect(fails).toBe('- 300 (made: moved), true share 80.4 %: wrong "fits" in 7 of 100');
    expect(shown).toBe('- 300 (made: moved, less sure likelier), true share 80.4 %: true number selected outside its range in 20 of 100');
  });

  it('calls the word search a search only when it found a small part of the band', () => {
    expect(report(input([row('300')], { hand: hand(150) }))).toContain('A word search found 150 posts of the band.');
    expect(report(input([row('300')], { hand: hand(450) }))).toContain('close to a random draw');
  });
});
