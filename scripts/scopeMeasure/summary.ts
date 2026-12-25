/** Each replayed check against the truth, counted per hundred, and the rules written down before the paid run. */
import type { ScopeResult } from '../../src/shared/scopeCheck.js';
import type { Truth } from './world.js';

export interface Seen {
  state: 'measured' | 'not_measured';
  selected: { low: number; high: number };
  leftOut: { low: number; high: number };
  share: { low: number; high: number } | null;
  results: ScopeResult[];
}

export type Wrong = 'fits' | 'other' | 'may_miss' | null;

/** May miss alone is wrong only from this true share on. */
const PLAINLY_FITS = 0.94;
const EPSILON = 1e-9;
const inside = (value: number, range: { low: number; high: number }) => value >= range.low - EPSILON && value <= range.high + EPSILON;

export function judge(seen: Seen, truth: Truth) {
  const only = seen.results.length === 1 ? seen.results[0] : null;
  const share = truth.share;
  let wrong: Wrong = null;
  if (share !== null) {
    if (only === 'fits' && share < 0.8 - EPSILON) wrong = 'fits';
    if (only === 'other' && share >= 0.8 - EPSILON) wrong = 'other';
    if (only === 'may_miss' && share >= PLAINLY_FITS - EPSILON) wrong = 'may_miss';
  }
  return {
    share: share === null || (seen.share !== null && inside(share, seen.share)),
    selected: inside(truth.selected, seen.selected),
    leftOut: inside(truth.leftOut, seen.leftOut),
    wrong,
    notSure: seen.results.length > 1,
  };
}

export interface Row {
  checks: number;
  notMeasured: number;
  /** All per hundred of the measured checks. */
  shareHeld: number;
  selectedHeld: number;
  leftOutHeld: number;
  results: Partial<Record<ScopeResult, number>>;
  notSure: number;
  wrongFits: number;
  wrongOther: number;
  wrongMayMiss: number;
}

export function tally() {
  let checks = 0;
  let notMeasured = 0;
  const sums = { share: 0, selected: 0, leftOut: 0, notSure: 0, fits: 0, other: 0, may_miss: 0 };
  const results: Partial<Record<ScopeResult, number>> = {};
  return {
    add(seen: Seen, truth: Truth) {
      checks++;
      if (seen.state !== 'measured') return void notMeasured++;
      const j = judge(seen, truth);
      sums.share += Number(j.share);
      sums.selected += Number(j.selected);
      sums.leftOut += Number(j.leftOut);
      sums.notSure += Number(j.notSure);
      if (j.wrong) sums[j.wrong]++;
      if (seen.results.length === 1) results[seen.results[0]!] = (results[seen.results[0]!] ?? 0) + 1;
    },
    row(): Row {
      const per = (n: number) => (checks === notMeasured ? 0 : Math.round((1000 * n) / (checks - notMeasured)) / 10);
      return {
        checks,
        notMeasured,
        shareHeld: per(sums.share),
        selectedHeld: per(sums.selected),
        leftOutHeld: per(sums.leftOut),
        results: Object.fromEntries(Object.entries(results).map(([k, v]) => [k, per(v)])),
        notSure: per(sums.notSure),
        wrongFits: per(sums.fits),
        wrongOther: per(sums.other),
        wrongMayMiss: per(sums.may_miss),
      };
    },
  };
}

export type NamedRow = Row & { label: string; truthShare: number | null };

/** The rules of STEPS-151.md: what holds the release back. Too many "not sure" changes nothing. */
export function verdictOf(rows: NamedRow[]): { tells: boolean; failures: string[] } {
  const outside = (held: number) => `outside its range in ${Math.round(10 * (100 - held)) / 10} of 100`;
  const failures = rows.flatMap((r) => {
    const at = `${r.label}${r.truthShare === null ? '' : `, true share ${(r.truthShare * 100).toFixed(1)} %`}`;
    const found: string[] = [];
    if (r.wrongFits > 5) found.push(`${at}: wrong "fits" in ${r.wrongFits} of 100`);
    if (r.shareHeld < 90) found.push(`${at}: true share ${outside(r.shareHeld)}`);
    if (r.selectedHeld < 90) found.push(`${at}: true number selected ${outside(r.selectedHeld)}`);
    if (r.leftOutHeld < 90) found.push(`${at}: true number left out ${outside(r.leftOutHeld)}`);
    if (r.wrongOther > 5) found.push(`${at}: wrong "made for something else" in ${r.wrongOther} of 100`);
    if (r.wrongMayMiss > 5) found.push(`${at}: wrong "may miss" in ${r.wrongMayMiss} of 100`);
    return found;
  });
  return { tells: failures.length === 0, failures };
}
