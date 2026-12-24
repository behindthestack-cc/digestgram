import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { JevPill } from '../src/client/JevPill.js';
import type { JevVerdict } from '../src/shared/types.js';

/** What the Run page's list of posts says about Jev's verdict on a post. */

const verdict = (over: Partial<JevVerdict>): JevVerdict => ({ relevance: 0.91, signal: 0.8, kind: 'news', keep: true, reason: null, ...over });
const text = (v: JevVerdict) => renderToStaticMarkup(<JevPill verdict={v} />).replace(/<[^>]+>/g, '');

describe('the Jev verdict of a post', () => {
  it('shows the scores, the kind and the reason of an answer', () => {
    expect(text(verdict({}))).toBe('jev 0.91/0.80 · news');
    expect(text(verdict({ keep: false, reason: 'jev_off_topic' }))).toBe('jev 0.91/0.80 · news · Off topic');
  });

  it('names the kind in words, and only once where it is the reason too', () => {
    expect(text(verdict({ kind: 'off_topic', keep: false, reason: 'jev_off_topic' }))).toBe('jev 0.91/0.80 · Off topic');
    expect(text(verdict({ kind: 'promotion', keep: false, reason: 'jev_promotion' }))).toBe('jev 0.91/0.80 · Promotion');
    expect(text(verdict({ kind: 'off_topic', keep: false, reason: 'jev_low_signal' }))).toBe('jev 0.91/0.80 · off topic · Too little substance');
  });

  it('says in words that a post is without an answer, and shows no scores it never got', () => {
    const none = { relevance: 0, signal: 0, kind: null, keep: false };
    expect(text(verdict({ ...none, reason: 'jev_error' }))).toBe('without an answer from Jev: the request failed (not a drop)');
    expect(text(verdict({ ...none, reason: 'jev_refusal' }))).toBe('without an answer from Jev: it refused the post (not a drop)');
  });
});
