import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { NewsSection } from '../src/client/findingNews/NewsSection.js';
import type { News } from '../src/client/findingNews/useNews.js';
import type { NewsView } from '../src/shared/findingNews.js';
import type { FindingView } from '../src/shared/questions.js';

/** What the page of a repeated analysis says of what is new (#164). */

const since = { id: 'old', createdAt: '2026-03-01T10:00:00.000Z', collection: 'Harbour' };
const finding = (number: number, quote: string): FindingView => ({
  id: number, number, part: 1, excluded: false, excludedReason: null, channelId: 'c', channel: 'Channel', date: 1_700_000_000, url: null, postId: 1, quote, readerQuote: null,
  quoteStart: null, quoteEnd: null, translation: quote, verified: true, reason: null, values: [],
});
const view = (more: Partial<NewsView> = {}): NewsView => ({
  choices: [since], since, differs: [], readAgain: [], comments: false, columns: [], marks: {},
  counts: [
    { group: 'known', now: 3, before: 3, excludedNow: 1, excludedBefore: 1 },
    { group: 'differently', now: 1, before: 1, excludedNow: 0, excludedBefore: 0 },
  ],
  only: [
    { finding: finding(2, 'the gate is shut'), group: 'gone_not_returned' },
    { finding: finding(3, 'read otherwise'), group: 'differently' },
  ],
  ...more,
});
const page = (news: Partial<News>) =>
  renderToStaticMarkup(<NewsSection analysisId="a" news={{ news: view(), answers: [], price: { costUsd: 0.01, costHighUsd: 0.03 }, writing: false, error: null, onSince() {}, onWrite() {}, ...news }} />);

describe('what is new, on the page', () => {
  it('shows the numbers, the gone ones apart with why, and the price of writing it', () => {
    const html = page({});
    expect(html).toContain('the model read this post differently');
    expect(html).toContain('it is neither new nor gone');
    expect(html).toContain('No longer there (1)');
    expect(html).toContain('gone, because its post is no longer returned by Telegram');
    expect(html).toContain('not counted as gone (1)');
    expect(html).toContain('href="#/analysis/old/2"');
    expect(html).toContain('Write what changed');
    expect(html).toContain('$0.01');
    expect(html).not.toContain('deleted');
  });

  it('compares nothing where the question differs, and offers nothing to write', () => {
    const html = page({ news: view({ differs: ['the question'], counts: [], only: [] }), price: undefined });
    expect(html).toContain('What differs: the question');
    expect(html).not.toContain('Write what changed');
  });

  it('keeps a written answer when the earlier analysis is deleted, and says so', () => {
    const html = page({
      news: null,
      answers: [{
        since, now: { ...since, id: 'a' }, writtenAt: '2026-04-01T10:00:00.000Z', model: 'm', costUsd: 0, counts: [], sinceDeleted: true, excludedSince: 2,
        sections: [{ title: '', statements: [{ text: 'A <b>claim</b>.', now: [1], before: [2], takenOut: 0, counts: { now: { findings: 1, posts: 1, channels: 1 }, before: { findings: 1, posts: 1, channels: 1 } } }] }],
      }],
    });
    expect(html).toContain('was deleted since');
    expect(html).toContain('2 findings were excluded after this was written');
    expect(html).toContain('before: 1 finding, 1 post, 1 channel · now: 1 finding, 1 post, 1 channel');
    expect(html).toContain('A &lt;b&gt;claim&lt;/b&gt;.');
    expect(html).not.toContain('href="#/analysis/old/2"');
  });
});
