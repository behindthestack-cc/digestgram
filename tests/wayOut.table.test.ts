import { describe, expect, it } from 'vitest';
import { chooseWay, mayNarrow } from '../src/shared/wayOut.js';
import type { ScopeResult } from '../src/shared/scopeCheck.js';

/** Which way out stands beside a result (#149). Code decides; one card has one way out. */
const measured = (...results: ScopeResult[]) => ({ state: 'measured' as const, results });

describe('the way out of a result', () => {
  it.each([
    [['fits'], 'question', null],
    [['fits'], 'criteria', null],
    [['may_miss'], 'question', 'wider'],
    [['may_miss'], 'criteria', 'thresholds'],
    [['other'], 'question', 'wider'],
    [['other'], 'criteria', 'thresholds'],
    [['too_little'], 'question', 'collection'],
    [['too_little'], 'criteria', 'collection'],
  ] as const)('%j about the %s gives %s', (results, about, way) => {
    expect(chooseWay(measured(...results), about)).toEqual({ way, quiet: false });
  });

  it('gives the way out of the worse result as a quiet link when the check isn’t sure', () => {
    expect(chooseWay(measured('fits', 'may_miss'), 'question')).toEqual({ way: 'wider', quiet: true });
    expect(chooseWay(measured('fits', 'may_miss'), 'criteria')).toEqual({ way: 'thresholds', quiet: true });
    expect(chooseWay(measured('other', 'too_little'), 'question')).toEqual({ way: 'collection', quiet: true });
    expect(chooseWay(measured('may_miss', 'other'), 'question')).toEqual({ way: 'wider', quiet: true });
  });

  it('gives none where nothing was measured', () => {
    expect(chooseWay({ state: 'not_measured', results: [] }, 'question')).toEqual({ way: null, quiet: false });
  });
});

describe('a narrower selection', () => {
  const selected = (posts: number, high: number) => ({ ...measured('fits'), selected: { posts, high } });
  it('is offered when the whole range of the matching share within the selection is under 10 %', () => {
    expect(mayNarrow(selected(2000, 199), 'question')).toBe(true);
    expect(mayNarrow(selected(2000, 200), 'question')).toBe(false);
    expect(mayNarrow(selected(300, 29), 'question')).toBe(true);
  });
  it('is not offered for a small selection, for its own criteria, or for another result', () => {
    expect(mayNarrow(selected(299, 1), 'question')).toBe(false);
    expect(mayNarrow(selected(2000, 10), 'criteria')).toBe(false);
    expect(mayNarrow({ ...measured('fits', 'may_miss'), selected: { posts: 2000, high: 10 } }, 'question')).toBe(false);
    expect(mayNarrow({ state: 'not_measured', results: [], selected: { posts: 2000, high: 10 } }, 'question')).toBe(false);
  });
});
