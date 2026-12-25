import { describe, expect, it } from 'vitest';
import { matchFindings, SHARED_WORDS, type Matchable } from '../src/shared/findingNews.js';

const f = (number: number, quote: string, more: Partial<Matchable> = {}): Matchable => ({ number, place: '1:1', fixed: '[]', quote, excluded: false, ...more });
const pairs = (before: Matchable[], now: Matchable[]) => matchFindings(before, now).map(([a, b]) => `${a.number}-${b.number}`).sort();

describe('the same finding in two analyses', () => {
  it('is found again word for word, also in another spelling of the same letters', () => {
    expect(pairs([f(1, 'The quay opens in spring.')], [f(1, 'the quay  opens in Spring')])).toEqual(['1-1']);
    expect(pairs([f(1, 'اسکله در بهار باز می‌شود')], [f(1, 'اسكله در بهار باز ميشود')])).toEqual(['1-1']);
  });

  it('is found again where one quote holds the other', () => {
    expect(pairs([f(1, 'the quay opens')], [f(1, 'The council said the quay opens in spring for every boat in town')])).toEqual(['1-1']);
  });

  it(`is the same from ${SHARED_WORDS * 100} % of the longer quote's words on, and not under it`, () => {
    expect(SHARED_WORDS).toBe(0.6);
    expect(pairs([f(1, 'alpha beta gamma delta epsilon')], [f(1, 'alpha beta gamma zeta theta')])).toEqual(['1-1']);
    expect(pairs([f(1, 'alpha beta gamma delta epsilon')], [f(1, 'alpha beta zeta eta theta')])).toEqual([]);
  });

  it('is of the same post or comment, with the same fixed values', () => {
    expect(pairs([f(1, 'the quay opens')], [f(1, 'the quay opens', { place: '1:2' })])).toEqual([]);
    expect(pairs([f(1, 'the quay opens', { fixed: '["for"]' })], [f(1, 'the quay opens', { fixed: '["against"]' })])).toEqual([]);
    expect(pairs([f(1, 'the quay opens', { place: null })], [f(1, 'the quay opens', { place: null })])).toEqual(['1-1']);
  });

  it('takes the closest first, each finding once', () => {
    const before = [f(1, 'the old quay opens in spring'), f(2, 'the quay opens in spring')];
    const now = [f(1, 'the quay opens in spring'), f(2, 'the old quay opens in the spring')];
    expect(pairs(before, now)).toEqual(['1-2', '2-1']);
    expect(pairs([f(1, 'a b c')], [f(1, 'a b c'), f(2, 'a b c')])).toEqual(['1-1']);
  });

  it('matches excluded ones among themselves first', () => {
    const before = [f(1, 'the quay opens', { excluded: true }), f(2, 'the quay opens in spring')];
    expect(pairs(before, [f(1, 'the quay opens', { excluded: false }), f(2, 'the quay opens', { excluded: true })])).toEqual(['1-2', '2-1']);
  });
});
