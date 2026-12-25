import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ChangesView } from '../src/client/changes/ChangesPage.js';
import { CommentsCompared } from '../src/client/changes/CommentsCompared.js';
import { headlineOf, type Changes, type CommentsSide, type PostChanges } from '../src/shared/changes.js';

/** What the page of a comparison says (#163). */

const side = (id: string, incomplete = false) => ({ id, name: `Reading ${id}`, readAt: '2026-03-01T10:00:00.000Z', incomplete, posts: 9 });

function view(posts: Partial<PostChanges>, incomplete = false): string {
  const all: PostChanges = { new: 0, edited: 0, gone: 0, same: 9, notComparable: [], ...posts };
  const changes: Changes = {
    projectId: 'p',
    projectName: 'Harbour',
    earlier: side('a', incomplete),
    later: side('b'),
    headline: headlineOf(all, []),
    posts: all,
    channels: [],
    seeds: { added: [], removed: [] },
  };
  return renderToStaticMarkup(<ChangesView data={{ changes, selections: { earlier: [], later: [] } }} line={[side('a'), side('b')]} />);
}

describe('the page of what changed', () => {
  it('says "Nothing changed" only when everything could be compared', () => {
    expect(view({})).toContain('>Nothing changed</h1>');
    const some = view({ notComparable: [{ side: 'earlier', reason: 'limit', count: 3 }] });
    expect(some).toContain('>Nothing changed in what could be compared</h1>');
    expect(some).toContain('Not comparable (3)');
    expect(some).toContain('limit of messages per channel');
  });

  it('puts what couldn’t be compared below the changes', () => {
    const html = view({ new: 2, notComparable: [{ side: 'later', reason: 'older', count: 1 }] });
    expect(html.indexOf('Not comparable (1)')).toBeGreaterThan(html.indexOf('New posts'));
  });

  it('says that only "no longer returned", never "deleted", and that the app can’t know why', () => {
    const html = view({ gone: 1 });
    expect(html).toContain('1 no longer returned by Telegram');
    expect(html).toContain('The app can’t know why');
  });

  it('warns when one reading didn’t finish', () => {
    expect(view({}, true)).toContain('One of the two is incomplete');
    expect(view({})).not.toContain('incomplete');
  });
});

const comments = (judged: number): CommentsSide => ({
  setId: 's',
  createdAt: '2026-03-01T10:00:00.000Z',
  asked: 'Up to 10 comments of each post, the newest.',
  fetched: 40,
  exist: 90,
  existOpen: false,
  sets: 1,
  judged,
  counts: { support: judged / 2, oppose: judged / 2, mixed: 0, unrelated: 0, unsure: 0, hostile: 0, hostileOf: judged },
});

describe('the comments of two selections', () => {
  it('puts shares side by side only from 20 judged comments on in both', () => {
    expect(renderToStaticMarkup(<CommentsCompared sides={[comments(20), comments(20)]} />)).toContain('50 %');
    const few = renderToStaticMarkup(<CommentsCompared sides={[comments(20), comments(18)]} />);
    expect(few).not.toContain('50 %');
    expect(few).toContain('at least 20');
  });

  it('says how many were fetched of how many, and that different comments were read', () => {
    const html = renderToStaticMarkup(<CommentsCompared sides={[comments(4), null]} />);
    expect(html).toContain('40 comments fetched of 90');
    expect(html).toContain('different comments');
    expect(html).toContain('No comments were fetched');
  });
});
