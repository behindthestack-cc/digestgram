import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PostFilters, filterOfDays } from '../src/client/posts/PostFilters.js';
import { PostRow, type PostRowPost } from '../src/client/posts/PostRow.js';

/** One post in a list and the filters above it (#83). */

const post = (text: string): PostRowPost => ({
  channelTitle: 'Rock pool diary', url: 'https://t.me/invented/1', date: 1_772_000_000, text, views: 0, isForward: false, comments: 'unknown', reactions: 'unknown',
});
const row = (text: string) => renderToStaticMarkup(<PostRow post={post(text)} />);

describe('the text of a post', () => {
  it('is only cut where a button shows the rest', () => {
    for (const text of ['Short.', 'A word. '.repeat(30), 'A word. '.repeat(200), 'a\nb\nc\nd\ne\nf']) {
      const html = row(text);
      expect(html.includes('line-clamp'), text).toBe(html.includes('show the whole text'));
    }
    expect(row('A word. '.repeat(200))).toContain('show the whole text');
  });

  it('is shown as text, whatever is in it', () => {
    expect(row('<img src=x onerror=alert(1)>')).toContain('&lt;img src=x');
  });
});

describe('the views of a post', () => {
  it('are one view, or many (#93)', () => {
    const views = (n: number) => renderToStaticMarkup(<PostRow post={{ ...post('Crab'), views: n }} />);
    expect(views(1)).toContain('>1 view<');
    expect(views(1200)).toContain('>1,200 views<');
  });
});

describe('the filters of a list', () => {
  it('ask for whole days, first to last second', () => {
    const { from, to } = filterOfDays({ fromDay: '2026-03-01', toDay: '2026-03-01' });
    expect(to! - from!).toBe(86_399);
  });

  it('never ask for a time before 1970, which is what a half-typed year is', () => {
    expect(filterOfDays({ fromDay: '0002-02-20', toDay: '0020-02-20' })).toMatchObject({ from: 0, to: 0 });
  });

  it('keep the direction of a channel title away from its count', () => {
    const html = renderToStaticMarkup(
      <PostFilters filter={{}} counts={{ stages: null, reasons: [], channels: [{ tgId: '-1', title: 'يوميات', count: 12 }], matching: null }} onChange={() => undefined} />,
    );
    expect(html).toContain('⁨يوميات⁩ (12)');
  });
});
