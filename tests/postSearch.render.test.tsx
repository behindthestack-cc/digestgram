import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PostRow } from '../src/client/posts/PostRow.js';
import { SearchResult } from '../src/client/posts/SearchResult.js';
import { excerptStart } from '../src/client/posts/MarkedText.js';
import { searchInAddress, addressWithSearch } from '../src/client/posts/searchAddress.js';
import { markedRanges, readQuery } from '../src/shared/searchQuery.js';

/** What a search shows on the pages (#86). */

const post = { channelTitle: 'Rock pools', url: 'https://t.me/x/1', date: 1_770_000_000, views: 3, isForward: false, comments: 'unknown' as const, reactions: 'unknown' as const };
const row = (text: string, query?: string) =>
  renderToStaticMarkup(<PostRow post={{ ...post, text }} query={query === undefined ? undefined : readQuery(query)} />);

describe('a post in the list of a search', () => {
  it('marks the found places as they were written', () => {
    const html = row('Die ЁЛКА und die ёлка', 'елка');
    expect(html).toContain('<mark>ЁЛКА</mark>');
    expect(html).toContain('<mark>ёлка</mark>');
  });

  it('marks right-to-left text and leaves its direction to the text', () => {
    const html = row('کتابخانه', 'كتاب');
    expect(html).toContain('<mark>کتاب</mark>خانه');
    expect(html).toContain('dir="auto"');
  });

  it('shows the text as text, whatever it holds', () => {
    expect(row('<img src=x> crab', 'img')).toContain('&lt;<mark>img</mark> src=x&gt; crab');
  });

  it('shows the part of a long post where the word is', () => {
    const html = row(`${'sand and water '.repeat(60)}the crab is here ${'and more '.repeat(40)}`, 'crab');
    expect(html).toContain('<mark>crab</mark>');
    expect(html).toContain('…');
    expect(html.indexOf('<mark>') - html.indexOf('…')).toBeLessThan(120);
  });

  it('marks nothing without a search', () => {
    expect(row('crab')).not.toContain('<mark>');
  });
});

describe('where the shown part of a long post starts', () => {
  const start = (text: string) => excerptStart(text, markedRanges(text, readQuery('crab')));

  it('is the beginning when the word is near it', () => {
    expect(start('A crab')).toBe(0);
  });

  it('is the line of the word, or a place between words shortly before it', () => {
    expect(start(`${'x\n'.repeat(20)}one crab`)).toBe(40);
    const text = `${'word '.repeat(100)}crab`;
    expect(text.slice(start(text))).toMatch(/^word .*crab$/);
    expect(text.length - start(text)).toBeLessThanOrEqual(90);
  });

  it('does not cut a sign in half', () => {
    const text = `${'👍🏽'.repeat(60)}crab`;
    expect(text.slice(start(text))).toMatch(/^(👍🏽)+crab$/);
  });
});

describe('what the result says', () => {
  const matching = {
    stages: { read: 9, droppedByPrefilter: 2, withoutAnswer: 1, droppedByJev: 4, kept: 2 },
    reasons: [
      { reason: 'jev_off_topic', count: 4 },
      { reason: 'too_short', count: 2 },
      { reason: 'jev_error', count: 1 },
    ],
  };
  const counts = { stages: null, reasons: [], channels: [], matching };

  it('counts the matching posts that were kept, dropped by reason, and without an answer', () => {
    const html = renderToStaticMarkup(<SearchResult total={9} counts={counts} />);
    expect(html).toContain('9 posts match');
    expect(html).toContain('2 kept');
    expect(html).toContain('6 dropped');
    expect(html).toContain('1 without an answer');
    expect(html).toContain('Off topic');
    expect(html).toContain('Too short');
    expect(html).not.toContain('request to Jev failed');
  });

  it('says how many of them the chosen stage and reason leave in the list', () => {
    const html = renderToStaticMarkup(<SearchResult total={2} counts={counts} />);
    expect(html).toContain('9 posts match');
    expect(html).toContain('The filters for stage and reason show 2 of them.');
    expect(html).toContain('Off topic 4 · Too short 2');
  });

  it('counts the groups of two selections compared, and gives no reasons, which can be of either', () => {
    const groups = { read: 9, both: 1, onlyFirst: 2, onlySecond: 0, withoutAnswer: 1, neither: 5 };
    const html = renderToStaticMarkup(<SearchResult total={2} counts={{ ...counts, matching: { stages: null, groups, reasons: matching.reasons } }} />);
    expect(html).toContain('9 posts match');
    expect(html).toContain('1 in both · 2 only in the first · 0 only in the second · 1 without an answer in at least one · 5 in neither');
    expect(html).toContain('The filters for group and reason show 2 of them.');
    expect(html).not.toContain('Why they were dropped');
  });

  it('says for a collection only how many match', () => {
    const html = renderToStaticMarkup(<SearchResult total={1} counts={{ ...counts, matching: null }} />);
    expect(html).toContain('1 post matches');
    expect(html).not.toContain('kept');
  });
});

describe('the search in the address of a page', () => {
  it('is written and read back, and leaves the page the same', () => {
    const address = addressWithSearch('#/selection/sel_1', 'crab & "a b" ё?');
    expect(address.startsWith('#/selection/sel_1?q=')).toBe(true);
    expect(searchInAddress(address)).toBe('crab & "a b" ё?');
    expect(addressWithSearch(address, '')).toBe('#/selection/sel_1');
    expect(searchInAddress('#/selection/sel_1')).toBe('');
  });
});
