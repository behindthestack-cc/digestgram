import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Seen } from '../src/client/merge/MergePage.js';
import { MadeFrom } from '../src/client/merge/MergedFacts.js';
import { PostRow } from '../src/client/posts/PostRow.js';
import type { MergePreview, MergedInfo } from '../src/shared/merge.js';

/** What the pages of merging say (#159). */

const part = { status: 'finished' as const, channels: 3, from: 1_772_000_000, to: 1_772_086_400, commentSets: 0 };
const preview: MergePreview = {
  parts: [
    { ...part, id: 'col_a', name: '', shortName: 'east', posts: 120 },
    { ...part, id: 'col_b', name: '', shortName: 'west', posts: 80, commentSets: 2, status: 'incomplete' },
  ],
  posts: { total: 190, inSeveral: 10, inAll: 10 },
  channels: { total: 5, inSeveral: 1, inAll: 1 },
  sharedTime: 0.5,
  uneven: true,
  sameParts: [{ id: 'col_m', names: ['east', 'west'] }],
};
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('the merge page', () => {
  const show = (p: MergePreview) => text(renderToStaticMarkup(<Seen preview={p} collections={[]} names={{}} onName={() => {}} />));

  it('shows the overlap, warns of uneven time with what to try, and says what becomes of comments and incomplete parts', () => {
    const page = show(preview);
    expect(page).toContain('190 posts in the new collection');
    expect(page).toContain('10 are in more than one part; each counts once');
    expect(page).not.toContain('in all of them');
    expect(page).toContain('only 50 %');
    expect(page).toContain('walk again from the project with the same window');
    expect(page).toContain('2 comment sets');
    expect(page).toContain('new ones can be fetched');
    expect(page).toContain('One part is incomplete');
    expect(page).toContain('exists already');
  });

  it('doesn’t warn where they cover the same time, and says so where a window is unknown', () => {
    expect(show({ ...preview, sharedTime: 0.9, uneven: false })).not.toContain('different times');
    expect(show({ ...preview, sharedTime: null, uneven: false })).toContain('can’t be checked');
  });
});

const info: MergedInfo = {
  parts: [
    { sourceId: 'col_a', name: '', shortName: 'east', status: 'finished', exists: true, posts: 120, channels: 3, from: 1_772_000_000, to: 1_772_086_400, commentSets: 0, inside: [] },
    { sourceId: 'col_b', name: 'Western shore', shortName: 'west', status: 'finished', exists: false, posts: 80, channels: 3, from: null, to: 1_772_086_400, commentSets: 1, inside: ['north', 'south'] },
  ],
  postsInSeveral: 10,
  editedPosts: 1,
  sharedTime: null,
  uneven: false,
};

describe('a merged collection’s page', () => {
  it('says what it was made from, with what was deleted and what was itself merged', () => {
    const page = text(renderToStaticMarkup(<MadeFrom merged={info} />));
    expect(page).toContain('“Western shore” was deleted');
    expect(page).toContain('Itself merged from north and south');
    expect(page).toContain('10 posts are in more than one part');
    expect(page).toContain('1 post has a text that differs');
    expect(page).toContain('1 comment set');
    expect(page).toContain('window wasn’t recorded');
    expect(page).not.toMatch(/\bwalk ended\b/);
  });

  it('marks a post with where it was and whether it was edited', () => {
    const post = { channelTitle: 'Quay', url: 'https://t.me/invented/1', date: 1_772_000_000, text: 'A post.', views: 1, isForward: false, comments: null, reactions: null };
    const page = text(renderToStaticMarkup(<PostRow post={{ ...post, origins: ['east', 'west'], edited: true } as never} withoutCounts />));
    expect(page).toContain('edited');
    expect(page).toContain('east, west');
  });
});
