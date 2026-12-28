// @vitest-environment happy-dom
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { mounted } from './helpers/mounted.js';
import { MergePage, Seen } from '../src/client/merge/MergePage.js';
import { MadeFrom } from '../src/client/merge/MergedFacts.js';
import { CollectionView } from '../src/client/pages/Collection.js';
import { PostRow } from '../src/client/posts/PostRow.js';
import type { CollectionDetail } from '../src/shared/collections.js';
import type { MergePreview, MergedInfo } from '../src/shared/merge.js';

/** What the pages of merging say (#159). */

const part = { status: 'finished' as const, channels: 3, from: 1_772_000_000, to: 1_772_086_400 };
const preview: MergePreview = {
  parts: [
    { ...part, id: 'col_a', name: '', shortName: 'east', posts: 120 },
    { ...part, id: 'col_b', name: '', shortName: 'west', posts: 80, status: 'incomplete' },
  ],
  posts: { total: 190, inSeveral: 10, inAll: 10 },
  channels: { total: 5, inSeveral: 1, inAll: 1 },
  sharedTime: 0.5,
  uneven: true,
  commentSets: 2,
  sameParts: [{ id: 'col_m', names: ['east', 'west'] }],
};
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('the merge page', () => {
  const show = (p: MergePreview) => text(renderToStaticMarkup(<Seen preview={p} projectId="pro_1" collections={[]} names={{}} onName={() => {}} />));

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

describe('the collections to choose from', () => {
  it('are told apart where they began with nearly the same channels (#172)', async () => {
    const began = (...names: string[]) => names.map((n) => ({ tgId: n, username: n, title: n, participants: 1 }));
    const one = (id: string, seeds: ReturnType<typeof began>) => ({ id, name: null, status: 'finished', createdAt: '2026-03-01T10:00:00.000Z', runId: null, posts: 9, channelCount: 5, window: null, selections: [], seeds });
    const collections = [one('col_a', began('a', 'b', 'c', 'd', 'e')), one('col_b', began('a', 'b', 'c', 'd', 'f'))];
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ collections, digestsWithoutSelection: [] })));
    const page = await mounted(<MergePage projectId="pro_1" />);
    expect(page.text()).toContain('Seed channels: @e, @a, @b and 2 more');
    expect(page.text()).toContain('Seed channels: @f, @a, @b and 2 more');
    await page.leave();
    vi.unstubAllGlobals();
  });
});

const info: MergedInfo = {
  parts: [
    { sourceId: 'col_a', name: '', shortName: 'east', status: 'finished', exists: true, posts: 120, channels: 3, from: 1_772_000_000, to: 1_772_086_400, inside: [] },
    { sourceId: 'col_b', name: 'Western shore', shortName: 'west', status: 'finished', exists: false, posts: 80, channels: 3, from: null, to: 1_772_086_400, inside: ['north', 'south'] },
  ],
  postsInSeveral: 10,
  editedPosts: 1,
  sharedTime: null,
  uneven: false,
  commentSets: 1,
};

describe('a merged collection’s page', () => {
  it('says what it was made from, with what was deleted and what was itself merged', () => {
    const page = text(renderToStaticMarkup(<MadeFrom merged={info} />));
    expect(page).toContain('“Western shore” was deleted');
    expect(page).toContain('Itself merged from north + south');
    expect(page).toContain('1 comment set');
    expect(page).toMatch(/3 channels · read [^;]+; its window wasn’t recorded/);
    expect(page).not.toMatch(/\bwalk ended\b/);
  });

  it('says each number once, with its state by the part, and nothing of a walk of its own', () => {
    const unread = { selectionId: null, droppedByPrefilter: null, judged: null };
    const collection = {
      id: 'col_m', projectId: 'prj_1', projectName: 'Harbour', name: null, mergedOf: ['east', 'west'], status: 'incomplete', createdAt: '2026-03-01T10:00:00.000Z',
      runId: 'run_m', posts: 190, channelCount: 5, window: null, selections: [], snapshot: null, counts: { read: 190, withoutText: 0, ...unread }, channels: [],
      merged: { ...info, parts: [info.parts[0]!, { ...info.parts[1]!, status: 'incomplete' }] },
    } as CollectionDetail;
    const page = text(renderToStaticMarkup(<CollectionView collection={collection} />));
    expect(page).toContain('Merged: east + west');
    expect(page).toContain('The merging is finished, but the part “west” was incomplete when merged');
    expect(page).toContain('In several parts 10');
    expect(page.match(/more than one part/g)).toHaveLength(1);
    expect(page).toContain('Make a selection');
    expect(page).not.toMatch(/What the walk asked for|The walk (ended|reached)|passed the walk/);
  });

  it('marks a post with where it was and whether it was edited', () => {
    const post = { channelTitle: 'Quay', url: 'https://t.me/invented/1', date: 1_772_000_000, text: 'A post.', views: 1, isForward: false, comments: null, reactions: null };
    const page = text(renderToStaticMarkup(<PostRow post={{ ...post, origins: ['east', 'west'], edited: true } as never} withoutCounts />));
    expect(page).toContain('edited');
    expect(page).toContain('east, west');
  });
});
