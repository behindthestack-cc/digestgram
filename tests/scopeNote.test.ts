// What the method note says of the scope check (#148): one paragraph in every case.

import { describe, expect, it } from 'vitest';
import { noteParagraph } from '../src/shared/checkWords.js';
import { scopeWarning } from '../src/shared/warnings.js';
import type { CheckNote, LinkedCheck } from '../src/shared/linkedCheck.js';
import type { ScopeResult } from '../src/shared/scopeCheck.js';

const group = (matching: number, posts: number) => ({ posts, asked: posts, answered: posts, matching, refused: 0, point: matching, low: matching, high: matching });
const check = (results: ScopeResult[], over: Partial<CheckNote> = {}): CheckNote => ({
  id: 'chk_1',
  runId: 'run_1',
  status: 'done',
  about: 'question',
  error: null,
  postQuestion: 'Would this post help to answer the question “Who?”?',
  ownQuestion: false,
  model: 'typesafe/jev-1.14',
  limits: { fitsShare: 0.8, mayMissShare: 0.5, tooLittle: 20 },
  costUsd: 0.0123,
  createdAt: '2026-05-04T10:00:00.000Z',
  smaller: false,
  measurement: {
    state: 'measured',
    selected: group(results[0] === 'fits' ? 90 : 5, 100),
    leftOut: group(results[0] === 'fits' ? 2 : 80, 500),
    share: { low: 0.9, high: 0.99, point: 0.95 },
    results,
  },
  ...over,
});
const said = (of: Partial<LinkedCheck>) => noteParagraph({ known: true, check: null, why: null, ...of }).join(' ');

describe('the note’s paragraph', () => {
  it('says what was found, with the sizes and the cost', () => {
    const text = said({ check: check(['fits']) });
    expect(text).toContain('The question fits this selection.');
    expect(text).toContain('2 posts that matter were left out; the selection has 90.');
    expect(text).toContain('100 of 100 selected posts and 500 of 500 left-out posts');
    expect(text).toContain('typesafe/jev-1.14');
    expect(text).toContain('$0.01');
    expect(text).toContain('2026-05-04');
  });

  it('says the same of a result that was started although it says otherwise', () => {
    expect(said({ check: check(['other']) })).toContain('This selection was made for something else');
  });

  it('says how many posts a stronger model read', () => {
    const of = check(['fits']);
    expect(said({ check: { ...of, measurement: { ...of.measurement, read: 110 } as never } })).toContain('a second model read 110 of them');
  });

  it.each([
    ['of a version without the check', { known: false }, 'No check was made: this version of the app didn’t have one.'],
    ['switched off', { why: 'The check is switched off in the app.' }, 'No check was made. The check is switched off in the app.'],
    ['still running', { check: check(['fits'], { status: 'running' }) }, 'The check was still running when this was exported.'],
    ['not started yet', {}, 'The check was still running when this was exported.'],
    ['cancelled', { check: check(['fits'], { status: 'cancelled' }) }, 'The check was cancelled, so there is no result.'],
    ['failed', { check: check(['fits'], { status: 'failed', error: 'Jev couldn’t be asked.' }) }, 'The check failed: Jev couldn’t be asked.'],
  ])('%s', (_, of, words) => {
    expect(said(of)).toContain(words);
  });

  it('never says confirmed', () => {
    const of = check(['fits']);
    expect(said({ check: { ...of, measurement: { ...of.measurement, read: 9 } as never } })).not.toMatch(/confirm/i);
  });
});

describe('the warning on the page of a result', () => {
  it('is there for a result that says the selection is not right, and quiet for one that fits or isn’t sure', () => {
    for (const results of [['may_miss'], ['other'], ['too_little']] as ScopeResult[][]) expect(scopeWarning(check(results)), results[0]).not.toBeNull();
    expect(scopeWarning(check(['fits']))).toBeNull();
    expect(scopeWarning(check(['fits', 'may_miss']))).toBeNull();
    expect(scopeWarning(check(['other'], { status: 'running' }))).toBeNull();
  });
});
