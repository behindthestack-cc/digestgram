import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ScopeCheckCard } from '../src/client/scopeCheck/ScopeCheckCard.js';
import { ScopeCheckDetails } from '../src/client/scopeCheck/ScopeCheckPage.js';
import { answeredWords, judgeWords, unsavedWords, youWords } from '../src/shared/scopeJudgeWords.js';
import type { ScopeCheckView, ScopeMeasurement, ScopeResult } from '../src/shared/scopeCheck.js';
import type { JudgedPost } from '../src/shared/scopeJudge.js';

/** The list by which a person says of left-out posts whether they matter (#167). */

const group = (posts: number, matching: number) => ({ posts, asked: posts, answered: posts, matching, refused: 0, point: matching, low: 0, high: matching + 40 });
const post = (postId: number, matters: boolean | null, text = 'A left-out post.'): JudgedPost => ({ postId, channel: `Channel ${postId}`, date: 1_766_000_000, url: `https://t.me/c/${postId}`, text, matters });
const example = { postId: 9, channel: 'Alpha', date: 1_700_000_000, url: null, parts: [{ text: 'An example.', mark: false }], cutBefore: false, cutAfter: false, second: true };

function view(results: ScopeResult[], toJudge: JudgedPost[], m: Partial<ScopeMeasurement> = {}, about: 'question' | 'criteria' = 'question'): ScopeCheckView {
  return {
    id: 'chk_1', runId: 'run_1', selectionId: 'sel_1', status: 'done', about, error: null, question: 'Who speaks about the wall?', columns: [], postQuestion: 'Would this help?', ownQuestion: false,
    seed: 7, model: 'jev-x', wording: 1, limits: { fitsShare: 0.8, mayMissShare: 0.5, tooLittle: 20 }, costUsd: 0.012, createdAt: '2026-12-24T10:00:00Z', notSampled: { total: 0, nearDuplicates: 0, noText: 0, other: 0 },
    smaller: false, asked: 100, answered: 100, larger: null, search: null, reading: { model: 'm', read: 40, planned: 40, note: null, limited: false, costKnown: true, underPosts: 0, underRead: 0 },
    examples: [example] as never, toJudge,
    measurement: { state: 'measured', read: 40, selected: group(360, 180), leftOut: group(5000, 50), share: { low: 0, high: 1, point: null }, results, ...m },
  };
}

const card = (check: ScopeCheckView) => renderToStaticMarkup(<ScopeCheckCard check={check} matches cancelling={false} onCancel={() => {}} />);
const details = (check: ScopeCheckView) => renderToStaticMarkup(<ScopeCheckDetails check={check} busy={false} error={null} cancelling={false} onStart={() => {}} onCancel={() => {}} posts={false} />);
const open: ScopeResult[] = ['fits', 'may_miss', 'other'];

describe('the sentence before the posts', () => {
  it('asks for an answer on each where the check can’t tell', () => {
    expect(judgeWords(view(open, [post(1, null), post(2, null)]))).toBe('These 2 left-out posts look as if they matter; say for each, and the check can tell more.');
    expect(judgeWords(view(open, [post(1, null)]))).toBe('This left-out post looks as if it matters; say whether it does, and the check can tell more.');
    expect(judgeWords(view(['may_miss', 'other'], [post(1, null), post(2, null)]))).toContain('the check can tell more');
  });

  it('says how many are left once some are answered, and no more that they look as if they matter', () => {
    expect(judgeWords(view(open, [post(1, null), post(2, false), post(3, true)]))).toBe('You answered for 2 of these 3 left-out posts. Say it for the last one too, and the check can tell more.');
    expect(judgeWords(view(open, [post(1, null), post(2, false), post(3, null)]))).toBe('You answered for 1 of these 3 left-out posts. Say it for the other 2 too, and the check can tell more.');
    expect(judgeWords(view(['other'], [post(1, null), post(2, false)]))).toBe('You answered for 1 of these 2 left-out posts.');
  });

  it('is followed beside the posts, after an answer, by what the result now is', () => {
    expect(answeredWords(view(['other'], [post(1, null), post(2, true)]))).toBe('1 of 2 answered. The result now: This selection was made for something else: most posts that matter were left out.');
    expect(answeredWords(view(['fits'], [post(1, false)], {}, 'criteria'))).toBe('1 of 1 answered. The result now: The filter kept what its criteria ask for.');
  });

  it('promises nothing where the check can tell, or where every post has an answer', () => {
    expect(judgeWords(view(['other'], [post(1, null), post(2, null)]))).toBe('A second model says these 2 left-out posts match. Say for each whether it matters to you.');
    expect(judgeWords(view(open, [post(1, false), post(2, true)]))).toBe('You answered for all 2 of these left-out posts.');
    expect(judgeWords(view(open, [post(1, false)]))).toBe('You answered for this left-out post.');
    expect(judgeWords(view(open, []))).toBeNull();
  });

  it('says in plain words that the app doesn’t answer, and else what the app said', () => {
    expect(unsavedWords(new TypeError('Failed to fetch'))).toBe('The answer wasn’t saved, because the app doesn’t answer. Try it again.');
    expect(unsavedWords(new Error('Say whether the post matters.'))).toBe('The answer wasn’t saved: Say whether the post matters.');
  });

  it('says that the result includes the person’s own answers, and how many', () => {
    expect(youWords({ judged: 2 })).toBe('This result includes your own answers on 2 left-out posts.');
    expect(youWords({ judged: 1 })).toBe('This result includes your own answer on 1 left-out post.');
    expect(youWords({})).toBeNull();
  });
});

for (const [name, show, about] of [
  ['the form of a question', card, 'question'],
  ['the page of a question’s check', details, 'question'],
  ['the page of a digest’s check', details, 'criteria'],
] as const) {
  describe(`the posts to judge on ${name}`, () => {
    const posts = [post(1, null, 'نامه‌ای دربارهٔ دیوار'), post(2, true, 'رسالة عن السور'), post(3, false, '<b>Стена</b>')];
    const html = () => show(view(open, posts, { judged: 2 }, about));

    it('says “can’t tell” first, then the one sentence, then the posts', () => {
      const out = html();
      expect(out.indexOf('This check can’t tell')).toBeGreaterThan(-1);
      expect(out.indexOf('of these 3 left-out posts')).toBeGreaterThan(out.indexOf('This check can’t tell'));
      expect(out.indexOf('Channel 1')).toBeGreaterThan(out.indexOf('of these 3 left-out posts'));
      expect(out).toContain('This result includes your own answers on 2 left-out posts.');
      expect(out).not.toContain('confirmed');
      // The list replaces the examples: each post is shown once.
      expect(out).not.toContain('An example.');
      // The sentence is the heading of the list, once, right above it.
      expect(out.split('of these 3 left-out posts')).toHaveLength(2);
      expect(out.indexOf('of these 3 left-out posts')).toBeGreaterThan(out.indexOf('posts that matter were left out'));
    });

    it('is where the link to the left-out posts leads', () => {
      const out = html();
      if (name.startsWith('the page')) expect(out.indexOf('id="left-out-posts"')).toBeLessThan(out.indexOf('Channel 1'));
      if (name.startsWith('the page')) expect(out).toContain('id="left-out-posts"');
    });

    it('has both buttons for each, the chosen one marked, in words a screen reader can tell apart', () => {
      const out = html();
      expect(out.match(/aria-pressed="false"/g)).toHaveLength(4);
      expect(out.match(/aria-pressed="true"/g)).toHaveLength(2);
      expect(out.match(/>Matters</g)).toHaveLength(3);
      expect(out.match(/>Doesn’t matter</g)).toHaveLength(3);
      expect(out.match(/role="group" aria-label="Does the post of Channel \d, [^"]+, matter\?"/g)).toHaveLength(3);
      expect(out).toContain('dir="auto"');
      expect(out).toContain('&lt;b&gt;');
      expect(out).toContain('href="https://t.me/c/1"');
      expect(out).not.toMatch(/% yes/);
      expect(out).toContain('A wrong answer now and then is allowed for; leave a post open when you are unsure. Press the chosen answer again to take it back.');
    });
  });
}
