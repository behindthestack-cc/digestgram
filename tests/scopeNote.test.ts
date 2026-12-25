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
  reading: null,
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
    expect(text).toContain('2 posts that matter were left out; the selection has 90 of them.');
    expect(text).toContain('typesafe/jev-1.14 judged all 100 selected posts and all 500 left-out posts.');
    expect(text).toContain('with 80% or more of the posts that matter counts as good, and one with 50% or more may miss some');
    expect(text).toContain('fewer than 20 of them');
    expect(text).toContain('$0.01');
    expect(text).toContain('2026-05-04');
  });

  it('says the same of a result that was started although it says otherwise', () => {
    expect(said({ check: check(['other']) })).toContain('This selection was made for something else');
  });

  const reading = { model: 'test/second', read: 110, planned: 110, note: null, limited: false, costKnown: true, underPosts: 0, underRead: 0 };
  it('says how many posts a second model read, and that it can be wrong', () => {
    const text = said({ check: check(['fits'], { reading }) });
    expect(text).toContain('A second model read 110 of the posts');
    expect(text).toContain('its count can be a third too high or too low');
  });

  it('says why the second model couldn’t be asked', () => {
    const text = said({ check: check(['fits'], { reading: { ...reading, read: 0, note: 'failed', why: 'the OpenRouter account has no credit' } }) });
    expect(text).toContain('The second model couldn’t be asked (the OpenRouter account has no credit), so the numbers rest on Jev’s answers alone');
  });

  it('counts only posts that got an answer, of a sample and of criteria', () => {
    const of = check(['fits']);
    const some = { ...of.measurement, selected: { ...group(90, 4000), answered: 298 }, leftOut: group(0, 0) };
    expect(said({ check: { ...of, measurement: some } })).toContain('judged 298 of 4,000 selected posts and none of the left-out posts.');
    expect(said({ check: { ...of, about: 'criteria', measurement: some } })).toContain('judged 298 of 4,000 selected posts and none of the left-out posts when the selection was made.');
  });

  it.each([
    ['of a version without the check', { known: false }, 'No check was made: the version of the app that made this result didn’t have one.'],
    ['switched off', { why: 'The check is switched off in the app.' }, 'No check was made. The check is switched off in the app.'],
    ['still running', { check: check(['fits'], { status: 'running' }) }, 'The check was still running when this was exported.'],
    ['not started yet', {}, 'The check was still running when this was exported.'],
    ['cancelled', { check: check(['fits'], { status: 'cancelled' }) }, 'The check was cancelled, so there is no result. The check cost $0.01.'],
    ['cancelled before it cost anything', { check: check(['fits'], { status: 'cancelled', costUsd: 0 }) }, 'The check was cancelled, so there is no result.'],
    ['failed', { check: check(['fits'], { status: 'failed', error: 'Jev couldn’t be asked.' }) }, 'The check failed: Jev couldn’t be asked. The check cost $0.01.'],
  ])('%s', (_, of, words) => {
    expect(said(of)).toContain(words);
  });

  it('leads from a check that can’t tell to the posts it found, and gives no share', () => {
    const text = said({ check: check(['fits', 'may_miss', 'other'], { about: 'criteria', toRead: 4 }) });
    expect(text).toMatch(/^This check can’t tell whether the filter kept the posts that matter\. 4 left-out posts look as if they matter; read them on the check’s page\. /);
    expect(text).not.toContain('% of the posts that matter are in the selection');
    expect(said({ check: check(['fits', 'may_miss', 'other'], { toRead: 1 }) })).toContain('1 left-out post looks as if it matters; read it on the check’s page.');
  });

  it('never says confirmed', () => {
    const of = check(['fits']);
    expect(said({ check: { ...of, reading, measurement: { ...of.measurement, read: 9 } } })).not.toMatch(/confirm/i);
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
