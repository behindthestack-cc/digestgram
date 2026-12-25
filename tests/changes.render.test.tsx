import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ChangesView } from '../src/client/changes/ChangesPage.js';
import { CommentsCompared } from '../src/client/changes/CommentsCompared.js';
import { EditedPost } from '../src/client/changes/EditedPost.js';
import { fromChangesWords, headlineOf, isGroup, type ChannelChange, type Changes, type CommentsSide, type PostChanges } from '../src/shared/changes.js';

/** What the page of a comparison says (#163). */

const side = (id: string, incomplete = false) => ({ id, name: `Reading ${id}`, readAt: '2026-03-01T10:00:00.000Z', incomplete, posts: 9 });

const channel = (tgId: string, state: ChannelChange['state']): ChannelChange => ({ tgId, title: `Channel ${tgId}`, username: null, state, posts: { earlier: 3, later: 3 } });

function view(posts: Partial<PostChanges>, incomplete = false, channels = [channel('1', 'both')]): string {
  const all: PostChanges = { new: 0, edited: 0, gone: 0, same: 9, notComparable: [], ...posts };
  const changes: Changes = {
    projectId: 'p',
    projectName: 'Harbour',
    earlier: side('a', incomplete),
    later: side('b'),
    headline: headlineOf(all, channels),
    posts: all,
    channels,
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
    expect(some).toContain('only so many of the newest messages of a channel');
    expect(view({}, false, [channel('1', 'both'), channel('2', 'gone')])).toContain('>Nothing changed in what could be compared</h1>');
  });

  it('says that nothing could be compared where no post or channel was seen both times', () => {
    expect(view({ same: 0 }, false, [])).toContain('>Nothing could be compared</h1>');
    expect(view({ same: 0, notComparable: [{ side: 'earlier', reason: 'channel_once', count: 3 }] }, false, [channel('1', 'gone')])).toContain('>Nothing could be compared</h1>');
    expect(view({ same: 0, notComparable: [{ side: 'later', reason: 'window', count: 3 }] })).toContain('>Nothing could be compared</h1>');
    // Two readings that both found a channel empty did compare it.
    expect(view({ same: 0 })).toContain('>Nothing changed</h1>');
  });

  it('counts thousands in the headline', () => {
    expect(view({ new: 12345, edited: 1, gone: 2000 })).toContain('>12,345 new posts, 1 edited, 2,000 no longer returned by Telegram</h1>');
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
    expect(view({}, true)).toContain('The earlier collection is incomplete');
    expect(view({})).not.toContain('incomplete');
  });
});

describe('an edited post', () => {
  it('says so where one version has no text, and where the difference can’t be seen', () => {
    expect(renderToStaticMarkup(<EditedPost before="" after="The quay opens." />)).toContain('No text.');
    const unseen = 'Only spaces or signs that can’t be seen differ.';
    expect(renderToStaticMarkup(<EditedPost before={'Caf\u00e9 am Hafen'} after={'Cafe\u0301 am\u200b Hafen'} />)).toContain(unseen);
    expect(renderToStaticMarkup(<EditedPost before="The quay opens." after="The quay closes." />)).not.toContain(unseen);
  });
});

describe('a group of a comparison', () => {
  it('tells two readings of the same name and day apart by their time', () => {
    const reading = (id: string, readAt: string) => ({ id, name: 'Harbour', readAt });
    const words = fromChangesWords({ kind: 'changes', earlier: reading('a', '2026-03-01T08:05:00.000Z'), later: reading('b', '2026-03-01T17:30:00.000Z'), group: 'gone', posts: 1 });
    expect(words).toContain('“Harbour” (read 2026-03-01 08:05 UTC) with “Harbour” (read 2026-03-01 17:30 UTC)');
  });

  it('is one of those that exist, whatever a request names', () => {
    expect(['gone', 'nc-later-window', 'now-new'].every(isGroup)).toBe(true);
    expect(['toString', 'new-window', ''].some(isGroup)).toBe(false);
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
    expect(renderToStaticMarkup(<CommentsCompared sides={[comments(20), comments(20)]} />)).toContain('50% (10)');
    const few = renderToStaticMarkup(<CommentsCompared sides={[comments(20), comments(18)]} />);
    expect(few).not.toContain('50%');
    expect(few).toContain('at least 20');
  });

  it('counts a stance among the comments judged for one, as the comments’ own page does', () => {
    // 20 more were asked only whether they are hostile, under a post without text.
    const side = { ...comments(20), judged: 40, counts: { ...comments(20).counts, hostile: 4, hostileOf: 40 } };
    const html = renderToStaticMarkup(<CommentsCompared sides={[side, side]} />);
    expect(html).toContain('50% (10)');
    expect(html).toContain('10% (4)');
  });

  it('says how many were fetched of how many, and that different comments were read', () => {
    const html = renderToStaticMarkup(<CommentsCompared sides={[comments(4), null]} />);
    expect(html).toContain('40 comments fetched of 90');
    expect(html).toContain('different comments');
    expect(html).toContain('No comments were fetched');
  });
});
