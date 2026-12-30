// @vitest-environment happy-dom
// The one line above an answer or a digest about its scope check (#148).

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ResultCheck, ResultCheckView } from '../src/client/scopeCheck/ResultCheck.js';
import type { CheckNote, LinkedCheck } from '../src/shared/linkedCheck.js';
import type { ScopeResult } from '../src/shared/scopeCheck.js';
import { mounted } from './helpers/mounted.js';

const group = (matching: number, posts: number) => ({ posts, asked: posts, answered: posts, matching, refused: 0, point: matching, low: matching, high: matching });
const check = (results: ScopeResult[], over: Partial<CheckNote> = {}) =>
  ({
    id: 'chk_1',
    status: 'done',
    about: 'question',
    error: null,
    measurement: { state: 'measured', selected: group(5, 100), leftOut: group(80, 500), share: { low: 0.05, high: 0.07, point: 0.06 }, results },
    ...over,
  }) as CheckNote;

const html = (of: Partial<LinkedCheck>, on: 'analyses' | 'digests' = 'analyses') => renderToStaticMarkup(<ResultCheckView of={on} linked={{ known: true, check: null, why: null, ...of }} />);

describe('above a result', () => {
  it('says that the check is still running', () => {
    expect(html({ check: check(['fits'], { status: 'running' }) })).toContain('Still checking whether the question fits the selection');
    expect(html({})).toContain('Still checking whether the question fits');
    expect(html({}, 'digests')).toContain('Still checking whether the filter kept what its criteria ask for');
  });

  it('offers a digest’s check on the Claude subscription with its tokens and its limit in posts, and no dollars', () => {
    const out = html({ offer: { limitUsd: 0, tokens: 21_340, readsUpTo: 60 } }, 'digests');
    expect(out).toContain('Check what the filter left out · about 21,000 tokens on your Claude subscription');
    expect(out).toContain('A second model reads at most 60 posts.');
    expect(out).not.toContain('$');
  });

  it('says a good result quietly, with its number and a link to the check', () => {
    const out = html({ check: check(['fits']) });
    expect(out).toContain('The question fits this selection.');
    expect(out).toContain('80 posts that matter were left out');
    expect(out).toContain('href="#/scope-check/chk_1"');
    expect(out).not.toContain('data-warning');
  });

  it('shows a bad result as a warning', () => {
    const out = html({ check: check(['other']) });
    expect(out).toContain('The scope check found a problem');
    expect(out).toContain('made for something else');
    expect(out).toContain('href="#/scope-check/chk_1"');
  });

  it('says that the check is about all posts beside a result of only the commented ones', () => {
    for (const results of [['fits'], ['other']] as ScopeResult[][]) {
      const linked: LinkedCheck = { known: true, why: null, check: check(results) };
      const out = renderToStaticMarkup(<ResultCheckView of="analyses" linked={linked} onlyCommented />);
      expect(out.split('This is about all posts of the selection')).toHaveLength(2);
      expect(html(linked)).not.toContain('This is about all posts');
    }
  });

  it('says in one quiet sentence why there is none, and nothing for an old result', () => {
    expect(html({ why: 'The check is switched off in the app.' })).toContain('The check is switched off in the app.');
    expect(html({ check: check(['fits'], { status: 'failed', error: 'No credit.' }) })).toContain('The check failed: No credit.');
    expect(html({ known: false })).toBe('');
  });

  it('says what a check without a result cost', () => {
    expect(html({ check: check([], { status: 'cancelled', costUsd: 0.02 }) })).toContain('The check cost $0.02.');
    expect(html({ check: check([], { status: 'cancelled', costUsd: 0 }) })).not.toContain('cost');
  });
});

describe('a digest without its check', () => {
  const sentence = 'It reads some of the kept and left-out posts and says roughly how many that matter the filter left out; often it can only give a wide range.';

  it('has the button with its price and one sentence, and no reason why none was made', () => {
    for (const linked of [{ why: 'not started', offer: { limitUsd: 0.03 } }, { known: false, offer: { limitUsd: 0.03 } }]) {
      const out = html(linked, 'digests');
      expect(out).toContain('Check what the filter left out · at most $0.03');
      expect(out).toContain(sentence);
      expect(out).not.toContain('No scope check was made');
    }
  });

  it('keeps what a failed check says, with the button to try again', () => {
    const out = html({ check: check([], { status: 'failed', error: 'Refused.' }), offer: { limitUsd: 0.03 } }, 'digests');
    expect(out).toContain('The check failed: Refused.');
    expect(out).toContain('Check what the filter left out');
  });

  it('says why where none is offered, also of a digest from before the check', () => {
    for (const known of [true, false]) {
      const out = html({ known, why: 'Jev was switched off.' }, 'digests');
      expect(out).not.toContain('Check what the filter left out');
      expect(out).toContain('No scope check was made. Jev was switched off.');
    }
  });

  it('says that it is free and reads nothing where no second model reads', () => {
    const out = html({ offer: { limitUsd: 0 } }, 'digests');
    expect(out).toContain('Check what the filter left out · free');
    expect(out).toContain('the second model is switched off');
    expect(out).not.toContain('It reads some');
  });

  it('says why a finished check can be made again', () => {
    const reading = { model: 'm', read: 0, planned: 9, note: 'failed' as const, why: 'no credit', limited: false, costKnown: true, underPosts: 0, underRead: 0 };
    const out = html({ check: check(['fits', 'may_miss'], { about: 'criteria', reading }), offer: { limitUsd: 0.03 } }, 'digests');
    expect(out).toContain('The second model couldn’t be asked (no credit)');
    expect(out.indexOf('couldn’t be asked')).toBeLessThan(out.indexOf('Check what the filter left out'));
  });

  it('leads from a check that can’t tell to the posts it found', () => {
    const out = html({ check: check(['fits', 'may_miss', 'other'], { about: 'criteria', toRead: 3 }) }, 'digests');
    expect(out).toContain('3 left-out posts look as if they matter; <a');
    expect(out).toContain('href="#/scope-check/chk_1?posts"');
    expect(html({ check: check(['fits', 'may_miss', 'other']) })).not.toContain('look as if');
  });
});

describe('above a result whose check can’t be asked about', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it.each([
    [500, 'The scope check couldn’t be loaded. Trying again every few seconds.'],
    [404, 'The scope check couldn’t be loaded.'],
  ])('says so after a %i, and only after a 500 that it goes on', async (status, line) => {
    vi.useFakeTimers();
    let asked = 0;
    vi.stubGlobal('fetch', async () => (asked++, new Response('{"error":"No."}', { status })));
    const page = await mounted(<ResultCheck of="analyses" id="ana_1" />);
    expect(page.text()).toBe(line);
    await page.act(() => vi.advanceTimersByTimeAsync(1500));
    expect(asked).toBe(status === 500 ? 2 : 1);
    await page.leave();
  });
});
