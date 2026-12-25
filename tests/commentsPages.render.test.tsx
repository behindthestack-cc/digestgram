import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { reactionOf, type CountedComment } from '../src/shared/commentNumbers.js';
import { CommentFetchForm } from '../src/client/pages/CommentFetch.js';
import { CommentSetPage } from '../src/client/pages/Comments.js';
import { readUntil } from '../src/client/comments/api.js';
import { CommentSets, CommentSetsCard } from '../src/client/comments/CommentSetsCard.js';
import { SelectionView } from '../src/client/pages/Selection.js';
import type { PartState, SelectionDetail } from '../src/shared/collections.js';
import { CommentsRun } from '../src/client/runs/CommentsRun.js';
import type { RunSummary } from '../src/shared/types.js';
import { Comments } from '../src/client/comments/CommentList.js';
import { FetchTakes } from '../src/client/comments/FetchEstimate.js';
import { estimateWords } from '../src/client/comments/words.js';
import { MarkPosts, postsToMark, toggled } from '../src/client/comments/MarkPosts.js';
import { incompleteWarning } from '../src/shared/selectionWarnings.js';
import { DeletionDialogBody } from '../src/client/deletion/DeletionDialogBody.js';
import type { CommentCandidate, CommentPage, CommentPostView, CommentSetView, CommentView, JudgingCost } from '../src/shared/comments.js';
import type { Deletion } from '../src/shared/deletion.js';

/** The pages of the comments (#119). */

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

const post = (n: number, over: Partial<CommentPostView> = {}): CommentPostView => ({
  postId: n, msgId: n, channelId: '100', fewAccounts: null, channelTitle: 'Rock pool diary', username: 'rockpool', date: 1_772_000_000, excerpt: `Crab ${n}`, url: `https://t.me/rockpool/${n}`,
  state: 'read', why: null, read: 3, total: 3, whole: true, pool: null, hasText: true, own: [], waiting: (over.reaction?.open ?? 0) + (over.reaction?.without ?? 0),
  reaction: reactionOf([], { postHasText: true, hostileFrom: 0.5, sureFrom: 0.6 }), ...over,
});

const set = (over: Partial<CommentSetView> = {}): CommentSetView => ({
  id: 'cms_1', runId: 'run_1', createdAt: '2026-01-02T10:00:00Z', status: 'finished', selectionId: 'sel_1', projectId: 'prj_1',
  settings: { version: 1, choose: 'newest', posts: 'all', most: null, marked: 0, perPost: 100, total: 5000, hostileFrom: 0.5, sureFrom: 0.6 },
  fewAccounts: null, comments: 103, postsWithComments: 2, questions: [], exist: 260, existOpen: false, extraRequests: 0, run: null, judgedBy: null, reliability: null,
  posts: [post(1, { read: 100, total: 257 }), post(2), post(3, { state: 'no_number', read: 0, total: null })],
  ...over,
});

const page = (over: Partial<CommentSetView> = {}) => text(renderToStaticMarkup(<CommentSetPage set={set(over)} />));

describe('the page of a fetch', () => {
  it('says once how often it asked Telegram, beside what was read', () => {
    const run = { id: 'run_1', status: 'cancelled', phase: 'cancelled', createdAt: '2026-01-02T10:00:00Z', commentSetId: 'cms_1', error: null, deleted: [],
      stats: { comments: { posts: 2, done: 1, read: 100, postsWithComments: 1, requests: 7 }, cost: { totalUsd: 0 } } } as unknown as RunSummary;
    const shown = text(renderToStaticMarkup(<CommentsRun run={run} events={[]} cancelling={false} onCancel={() => {}} />));
    expect(shown).toContain('Comments read 100 Requests to Telegram 7');
    expect(shown.match(/Requests to Telegram/g)).toHaveLength(1);
  });
});

describe('the page of a selection', () => {
  const selection = (status: PartState): SelectionDetail => ({ id: 'sel_1', status, stages: { read: 3, droppedByPrefilter: 0, withoutAnswer: 1, droppedByJev: 0, kept: 2 } }) as SelectionDetail;
  /** Whether the page holds the card of the comment sets, which loads them itself and so renders nothing here. */
  const holds = (node: React.ReactNode): boolean =>
    React.Children.toArray(node).some((c) => React.isValidElement<{ children?: React.ReactNode }>(c) && (c.type === CommentSetsCard || holds(c.props.children)));

  it.each(['finished', 'incomplete'] as const)('shows its comment sets when it is %s', (status) => {
    const incomplete = { ...selection(status), collection: { id: 'col_1', status: 'finished' }, digests: [], snapshot: null } as unknown as SelectionDetail;
    expect(holds(SelectionView({ selection: incomplete }))).toBe(true);
  });
});

describe('the page of a comment set', () => {
  it('says how many it has of how many exist, and that they are not the public', () => {
    expect(page()).toContain('This set has 103 comments. The 2 posts with comments have 260 in all.');
    // A post without comments has none under it.
    expect(page({ posts: [...set().posts, post(4, { state: 'none', read: 0, total: 0 })] })).toContain('The 2 posts with comments have 260 in all.');
    const unknown = post(5, { state: 'private', read: 0, total: null });
    expect(page({ existOpen: true, posts: [...set().posts, unknown] })).toContain('The 3 posts with comments have at least 260 in all.');
    expect(page({ comments: 260 })).toContain('This set has all 260 comments under 2 posts.');
    expect(page({ comments: 0, exist: 0, posts: [post(1, { state: 'none', read: 0, total: 0 })] })).toContain('None of these posts has a comment.');
    expect(page()).toContain('commenters under these posts');
    expect(page()).not.toContain('public opinion');
  });

  it('says that nobody knows how many there are where no post has a number, and speaks of no commenters where there are none', () => {
    const unknown = { comments: 0, exist: 0, existOpen: true, posts: [post(1, { state: 'private', read: 0, total: null })] };
    expect(page(unknown)).toContain('This set has 0 comments. How many the post has isn’t known.');
    expect(page({ ...unknown, posts: [...unknown.posts, post(2, { state: 'not_reached', read: 0, total: null })] })).toContain('How many the 2 posts have isn’t known.');
    expect(page(unknown)).not.toContain('at least 0');
    expect(page(unknown)).not.toContain('These are the commenters');
  });

  it('has all comments also where parts of albums, which it says it didn’t ask about, carry no number', () => {
    expect(page({ comments: 260, existOpen: true })).toContain('This set has all 260 comments under 2 posts.');
    const albumOnly = page({ comments: 0, exist: 0, existOpen: true, posts: [post(3, { state: 'no_number', read: 0, total: null })] });
    expect(albumOnly).not.toContain('at least');
    expect(albumOnly).not.toContain('0 posts');
    expect(albumOnly).not.toContain('None of these posts has a comment');
  });

  it('offers no filter and no sorting where the set holds no comment', () => {
    const none = { comments: 0, postsWithComments: 0, posts: [post(1, { state: 'not_reached', read: 0, total: 5 }), post(2, { state: 'not_reached', read: 0, total: 9 })] };
    expect(page()).toContain('Sort by');
    expect(page(none)).not.toContain('Sort by');
    expect(page(none)).not.toContain('A filter of your own');
  });

  it('says first that a fetch was cancelled, before what can be done with the comments', () => {
    const shown = page({ status: 'incomplete', posts: [post(1, { waiting: 3 })], run: { id: 'run_1', status: 'cancelled', error: null } as CommentSetView['run'] });
    expect(shown.indexOf('This fetch was cancelled')).toBeLessThan(shown.indexOf('Jev hasn’t judged'));
  });

  it('warns once, above the posts, that posts may be missing from a selection that was not finished (#116)', () => {
    const gap = incompleteWarning({ status: 'finished', stages: { read: 100, droppedByPrefilter: 0, withoutAnswer: 0, droppedByJev: 50, kept: 50 } }, 'incomplete');
    const html = renderToStaticMarkup(<CommentSetPage set={set()} gap={gap} />);
    expect(html.match(/Posts may be missing from this result/g)).toHaveLength(1);
    expect(html.indexOf('Posts may be missing')).toBeLessThan(html.indexOf('Crab 1'));
    expect(html).toContain('href="#/selection/sel_1"');
    expect(page()).not.toContain('Posts may be missing');
  });

  it('says what was asked for, and of each post how much of it is here', () => {
    expect(page()).toContain('at most 100 per post and 5,000 in all, from every kept post.');
    expect(page()).toContain('100 of 257 comments');
    expect(page()).toContain('3 comments');
  });

  it('says once that album parts carry no number, and does not list them', () => {
    const html = renderToStaticMarkup(<CommentSetPage set={set()} />);
    expect(text(html)).toContain('1 post carries no number of comments, most likely as further parts of albums');
    expect(html).not.toContain('Crab 3');
  });

  it('lists what was left out, and says at the top why a set is incomplete', () => {
    const left = page({ posts: [post(1, { state: 'partly', why: 'total_limit' }), post(2, { state: 'left_out', read: 0 })] });
    expect(left).toContain('1 post was left out. 1 post was read only partly.');
    expect(left).toContain('Left out');
    expect(left.match(/limit for the whole fetch was reached/g)).toHaveLength(1);
    const failed = page({
      status: 'incomplete',
      run: { id: 'run_1', status: 'failed', error: 'The connection to Telegram broke.' },
      posts: [post(1, { state: 'closed', read: 0 }), post(2, { state: 'private', read: 0 }), post(4, { state: 'not_reached', read: 0 })],
    });
    expect(failed).toContain('This fetch didn’t finish');
    expect(failed).toContain('The connection to Telegram broke.');
    expect(failed).toContain('Closed or deleted since the walk');
    expect(failed).toContain('can’t be read without joining it');
    expect(failed).toContain('Not reached');
    expect(failed).not.toContain('What was read is here.');
    const cancelled = page({ status: 'incomplete', run: { id: 'run_1', status: 'cancelled', error: null } });
    expect(cancelled).toContain('This fetch was cancelled');
    expect(cancelled).toContain('What was read is here.');
  });

  it('says that nothing is kept of a post whose ranking was not finished', () => {
    const stopped = { state: 'partly', why: 'stopped', whole: false } as const;
    const incomplete = { status: 'incomplete', run: { id: 'run_1', status: 'cancelled', error: null } } as const;
    expect(page({ ...incomplete, posts: [post(1, { ...stopped, read: 0, total: 900, pool: 300 })] })).toContain('Nothing kept: the fetch ended before its comments could be compared');
    expect(page({ ...incomplete, posts: [post(1, { ...stopped, read: 40, total: 900 })] })).toContain('Partly read: the fetch ended first');
  });

  it('shows a running set as one, with no way to delete it yet', () => {
    const running = page({ status: 'being_made', run: { id: 'run_1', status: 'running', error: null } });
    expect(running).toContain('Still being fetched');
    expect(running).not.toContain('Delete comment set');
    expect(page()).toContain('Delete comment set');
  });
});

describe('the comments of a post', () => {
  const comment = (msgId: number, over: Partial<CommentView> = {}): CommentView => ({
    msgId, date: 1_772_000_000, text: 'نظر من', reactions: 2, who: { kind: 'commenter', number: 17 }, replyTo: null, replies: 0, place: 1, standing: 'open', stance: null, leaned: null, hostile: null, probabilities: {}, own: [],
    url: `https://t.me/rockpool/1?comment=${msgId}`, ...over,
  });
  const html = renderToStaticMarkup(
    <Comments
      postId={1}
      comments={[
        comment(3, { replyTo: { msgId: 1, read: true, who: { kind: 'channel' }, quote: null, url: 'https://t.me/rockpool/1?comment=1' } }),
        comment(2, { who: { kind: 'bot' }, text: '', replyTo: { msgId: 99, read: false, who: null, quote: null, url: 'https://t.me/rockpool/1?comment=99' } }),
        comment(1, { who: { kind: 'admin' }, replyTo: { msgId: 98, read: false, who: { kind: 'commenter', number: 4 }, quote: 'Bring a net.', url: 'https://t.me/rockpool/1?comment=98' } }),
      ]}
    />,
  );

  it('shows who wrote each by number or kind, and its text in its own direction', () => {
    const shown = text(html);
    for (const words of ['Commenter 17', 'A bot', 'An anonymous admin', 'No text.', '2 reactions']) expect(shown).toContain(words);
    expect(html).toContain('dir="auto"');
    expect(html).toContain('href="https://t.me/rockpool/1?comment=3"');
  });

  it('says which comment one answers, or that it was not read', () => {
    expect(text(html)).toContain('Answers the channel');
    expect(text(html)).toContain('Answers a comment that wasn’t read');
    expect(html).toContain('comment=99');
  });

  it('shows the words of an answered comment that was not chosen beside its answer', () => {
    expect(text(html)).toContain('Answers Commenter 4 (not chosen): “ Bring a net. ”');
  });
});

describe('jumping to the comment that one answers', () => {
  const pageOf = (from: number, next: number | null): CommentPage => ({ comments: [from, from - 1].map((msgId) => ({ msgId }) as CommentView), next });
  const pages = new Map([[8, pageOf(7, 6)], [6, pageOf(5, 4)], [4, pageOf(3, null)]]);

  it('reads older pages until it is there and no further, and keeps those that were shown', async () => {
    const asked: number[] = [];
    const read = (before: number) => (asked.push(before), Promise.resolve(pages.get(before)!));
    const first = pageOf(9, 8);
    const found = await readUntil(4, first.comments, first.next, read);
    expect(found.comments.map((c) => c.msgId)).toEqual([9, 8, 7, 6, 5, 4]);
    expect([found.next, asked]).toEqual([4, [8, 6]]);
    expect((await readUntil(9, first.comments, first.next, read)).comments).toHaveLength(2);
    expect((await readUntil(1, first.comments, first.next, read)).next).toBeNull();
  });
});

describe('asking for comments', () => {
  const candidates: CommentCandidate[] = [
    { postId: 1, channelTitle: 'Rock pool diary', date: 1_772_000_000, excerpt: 'Limpets', comments: 2 },
    { postId: 2, channelTitle: 'Rock pool diary', date: 1_772_100_000, excerpt: 'Anemones', comments: 40 },
    { postId: 3, channelTitle: 'Tide notes', date: 1_772_200_000, excerpt: 'Kelp', comments: null },
  ];

  it('says that nothing is joined or sent and no name stored, with both limits filled in', () => {
    const html = renderToStaticMarkup(<CommentFetchForm selectionId="sel_1" posts={candidates} defaults={{ perPost: 100, total: 5000 }} />);
    expect(text(html)).toContain('It joins nothing and sends nothing.');
    expect(text(html)).toContain('All 3 kept posts');
    expect(html).toContain('value="100"');
    expect(html).toContain('value="5000"');
    expect(html).not.toContain('disabled=""');
  });

  it('says how many posts have no answer from Jev, what a new selection starts without, and offers to ask again', () => {
    const form = (withoutAnswer: number) =>
      renderToStaticMarkup(
        <CommentFetchForm selectionId="sel_1" posts={candidates} defaults={{ perPost: 100, total: 5000 }} selection={{ status: 'incomplete', withoutAnswer }} />,
      );
    expect(text(form(4))).toContain('4 posts have no answer from Jev and so aren’t among these.');
    expect(text(form(4))).toContain('a new selection, which starts without the comments fetched for this one');
    expect(form(4)).toContain('href="#/selection/sel_1/new/ask-again"');
    expect(text(form(1))).toContain('1 post has no answer from Jev and so isn’t among these.');
    expect(form(0)).not.toContain('no answer from Jev');
    expect(form(0)).not.toContain('ask-again');
  });

  it('is not offered for a selection that is still being made, before anything is pressed', () => {
    const html = renderToStaticMarkup(
      <CommentFetchForm selectionId="sel_1" posts={candidates} defaults={{ perPost: 100, total: 5000 }} selection={{ status: 'being_made', withoutAnswer: 3 }} />,
    );
    expect(text(html)).toContain('This selection is still being made. Fetch its comments when that is done.');
    // There are no fields below for a sentence to point at.
    expect(text(html)).not.toContain('below');
    expect(html).not.toContain('<button');
    expect(html).not.toContain('<form');
  });

  it('offers a way out in its place where no post was kept, since such a fetch would be refused', () => {
    const page = (withoutAnswer: number) =>
      renderToStaticMarkup(<CommentFetchForm selectionId="sel_1" posts={[]} defaults={{ perPost: 100, total: 5000 }} selection={{ status: 'incomplete', withoutAnswer }} />);
    expect(text(page(3))).toContain('This selection kept no posts, so there are no comments to fetch. 3 posts have no answer from Jev: Ask again');
    expect(page(3)).toContain('href="#/selection/sel_1/new/ask-again"');
    expect(text(page(0))).toContain('Make a new selection with lower thresholds or other criteria.');
    for (const html of [page(3), page(0)]) expect(html).not.toContain('<form');
  });

  it('lists the posts to mark with the most comments first, and how many are marked', () => {
    const shown = text(renderToStaticMarkup(<MarkPosts posts={candidates} marked={new Set([2, 3])} onChange={() => {}} />));
    expect(shown).toContain('2 marked');
    expect(shown.indexOf('Anemones')).toBeLessThan(shown.indexOf('Limpets'));
    expect(shown.indexOf('Limpets')).toBeLessThan(shown.indexOf('Kelp'));
    expect(shown).toContain('40 comments');
    expect(shown).toContain('number of comments unknown');
  });

  it('finds posts to mark by their words or their channel, and marks and unmarks one', () => {
    const ids = (search: string, sort: 'comments' | 'newest' = 'comments') => postsToMark(candidates, search, sort).map((p) => p.postId);
    expect(ids('')).toEqual([2, 1, 3]);
    expect(ids('', 'newest')).toEqual([3, 2, 1]);
    expect(ids(' ANEM ')).toEqual([2]);
    expect(ids('tide')).toEqual([3]);
    const marked = new Set([2]);
    expect([...toggled(marked, 3)]).toEqual([2, 3]);
    expect([...toggled(marked, 2)]).toEqual([]);
    expect([...marked]).toEqual([2]);
  });

  it('lists on the selection the sets, which say when, how many and from how many posts', () => {
    const html = renderToStaticMarkup(<CommentSets sets={[{ ...set(), status: 'incomplete' }]} />);
    expect(html).toContain('href="#/comments/cms_1"');
    expect(text(html)).toContain('103 comments under 2 posts');
    expect(text(html)).toContain('incomplete');
  });
});

describe('the dialog of a deletion', () => {
  const list = { selections: [], runs: [{ id: 'run_1' }], digests: [], posts: 0, collections: 0, otherSelections: 1 };
  const shown = (over: object) =>
    text(renderToStaticMarkup(<DeletionDialogBody deletion={{ list: { ...list, ...over } as unknown as Deletion['list'], inUse: null, token: 't' }} />));

  it('of a comment set says what goes, and nothing about digests', () => {
    const html = shown({ kind: 'comment_set' });
    expect(html).toContain('This deletes the comments of this set');
    expect(html).not.toContain('digest');
    expect(html).toContain('1 run stays');
  });

  it('of a selection names the comment sets that go with it', () => {
    const html = shown({ kind: 'selection', commentSets: [{ id: 'cms_1', createdAt: '2026-01-02T10:00:00Z', comments: 103 }] });
    expect(html).toContain('These comment sets are deleted too');
    expect(html).toContain('103 comments');
  });
});

describe('choosing which comments', () => {
  const form = () => renderToStaticMarkup(<CommentFetchForm selectionId="sel_1" posts={[{ postId: 1, channelTitle: 'Harbour', date: 1_760_000_000, excerpt: 'The ferry runs again.', comments: 3 }]} defaults={{ perPost: 100, total: 5000 }} />);

  it('has the spread chosen, and says of each way what it shows and what it leaves out', () => {
    const shown = text(form());
    expect(form()).toMatch(/<input[^>]*name="choose"[^>]*checked=""[^>]*value="spread"|<input[^>]*name="choose"[^>]*value="spread"[^>]*checked=""/);
    expect(shown).toContain('Evenly by number and not by time, so a busy first hour weighs more.');
    expect(shown).toContain('The current mood, not the first reactions.');
    expect(shown).toContain('What caught on, among the oldest 1,000 comments. Later ones are not looked at.');
    expect(shown).toContain('the smaller counts');
  });
});

describe('what a fetch takes', () => {
  it('is said as a time for so many posts, with the comments and requests', () => {
    expect(estimateWords({ posts: 50, requests: 240, seconds: 240, comments: 4000, atMost: false })).toBe(
      'About 4 minutes for 50 posts: 4,000 comments, 240 requests to Telegram.',
    );
    expect(estimateWords({ posts: 1, requests: 2, seconds: 2, comments: 1, atMost: false })).toBe('Less than a minute for 1 post: 1 comment, 2 requests to Telegram.');
    expect(estimateWords({ posts: 900, requests: 9000, seconds: 9000, comments: 5000, atMost: false })).toContain('About 2 hours 30 minutes');
  });

  it('says why there is nothing to read, and which posts can’t be read at all', () => {
    const none = { posts: 2, requests: 0, seconds: 0, comments: 0, atMost: false };
    expect(estimateWords(none)).toBe('There is nothing to read: none of these posts has a comment.');
    expect(estimateWords({ ...none, unnamed: 2 })).toBe('There is nothing to read: the channels of 2 posts have no public name, so their comments can’t be read.');
    expect(estimateWords({ posts: 3, requests: 2, seconds: 2, comments: 40, atMost: false, unnamed: 1 })).toBe(
      'Less than a minute for 3 posts: 40 comments, 2 requests to Telegram. The channel of 1 post has no public name, so its comments can’t be read.',
    );
  });

  it('is said as “at most” where numbers of comments are missing', () => {
    expect(estimateWords({ posts: 2, requests: 90, seconds: 90, comments: 200, atMost: true })).toBe(
      'At most about 2 minutes for 2 posts: up to 200 comments, 90 requests to Telegram. Posts without a stored number of comments are asked for it first.',
    );
    expect(estimateWords({ posts: 2, requests: 9, seconds: 9, comments: 200, atMost: true })).toMatch(/^Less than a minute for 2 posts: up to 200 comments/);
  });
});

describe('the card of what a fetch takes', () => {
  const estimate = { posts: 50, requests: 240, seconds: 240, comments: 4000, atMost: false };
  const cost = (over: Partial<JudgingCost> = {}): JudgingCost => ({ comments: 4000, requests: 134, costUsd: 0.12, blocked: null, ...over });
  const card = (props: Partial<React.ComponentProps<typeof FetchTakes>> = {}) =>
    text(renderToStaticMarkup(<FetchTakes estimate={estimate} error={null} cost={cost()} costUnknown={false} {...props} />));

  it('says the time and the cost together, and the number of comments once', () => {
    expect(card()).toContain('About 4 minutes for 50 posts: 4,000 comments, 240 requests to Telegram. Judging the comments costs about $0.12. It is a rough figure');
    expect(card().match(/4,000/g)).toHaveLength(1);
  });

  it('says that the cost can’t be said when there is no price or no answer', () => {
    const words = 'Judging the comments costs money, but how much can’t be said now; the job shows it.';
    expect(card({ cost: cost({ costUsd: null }) })).toContain(words);
    expect(card({ cost: null, costUnknown: true })).toContain(words);
  });

  it('says nothing of a cost before it is known or where there is nothing to judge', () => {
    expect(card({ cost: null })).not.toContain('Judging');
    expect(card({ cost: cost({ comments: 0, requests: 0, costUsd: 0 }) })).not.toContain('Judging');
  });

  it('warns when the comments are only fetched, and says why settings make no fetch once', () => {
    expect(card({ cost: cost({ costUsd: null, blocked: 'No key is set.' }) })).toContain('The comments are fetched, but not judged No key is set. You can ask Jev later');
    const refused = card({ estimate: null, error: 'Mark at least one post.', cost: null, costUnknown: true });
    expect(refused).toContain('Mark at least one post.');
    expect(refused).not.toContain('Judging');
  });
});

describe('how a set was made', () => {
  const made = (over: Partial<CommentSetView['settings']>) => ({ ...set().settings, ...over });

  it('is said once on its page, and in each post what is special there', () => {
    expect(page({ settings: made({ choose: 'spread' }) })).toContain('Groups of comments spread evenly, by number and not by time, from the first to the last, at most 100 per post and 5,000 in all, from every kept post.');
    const most = page({ settings: made({ choose: 'most', share: 10 }), posts: [post(1, { read: 100, total: 4312, pool: 1000, whole: false })] });
    expect(most).toContain('The most reactions or replies, at most 100 per post, no more than 10 % of its comments, and 5,000 in all');
    expect(most).toContain('100 comments, chosen from the first 1,000 of 4,312');
    // Read whole, with a service message among its thirty.
    expect(page({ settings: made({ choose: 'most' }), posts: [post(1, { read: 5, total: 30, pool: 29 })] })).toContain('5 of 30 comments');
    expect(page({ extraRequests: 3 })).toContain('It took 3 requests more than planned.');
    expect(page()).not.toContain('more than planned');
  });

  it('tells the sets of a selection apart in their list', () => {
    const listed = text(renderToStaticMarkup(<CommentSets sets={[{ ...set(), settings: made({ choose: 'most', share: 10 }) }, { ...set(), id: 'cms_2' }]} />));
    expect(listed).toContain('The most reactions or replies, at most 100 per post, no more than 10 % of its comments');
    expect(listed).toContain('The newest, at most 100 per post');
  });
});

describe('the reaction of a post on the page', () => {
  const judged = (stances: [number, 'support' | 'oppose' | 'mixed' | 'unrelated'][], hostile: number, more: Partial<CountedComment> = {}) => {
    const all = stances.flatMap(([n, stance]) => Array.from({ length: n }, () => stance));
    return reactionOf(
      all.map((stance, i) => ({ sender: 'commenter' as const, text: true, stance, confidence: 0.9, hostile: i < hostile ? 1 : 0, ...more })),
      { postHasText: true, hostileFrom: 0.5, sureFrom: 0.6 },
    );
  };
  const html = (p: Partial<CommentPostView>, over: Partial<CommentSetView> = {}) => text(renderToStaticMarkup(<CommentSetPage set={set({ posts: [post(1, p)], ...over })} />));

  it('says percentages from 20 comments on, with how many of how many and how they were chosen', () => {
    const page = html({ read: 100, total: 4312, reaction: judged([[72, 'oppose'], [24, 'support'], [4, 'mixed']], 31) });
    expect(page).toContain('24% support · 72% oppose · 4% mixed · 31% hostile');
    expect(page).toContain('From 100 of 4,312 comments, the newest');
    expect(page.match(/4,312/g)).toHaveLength(1);
  });

  it('says the unsure ones as a part of the whole, and for and against as counts beside it', () => {
    const all = [...Array(15).fill('oppose'), ...Array(5).fill('support'), 'unrelated', 'mixed', 'mixed'] as const;
    const reaction = reactionOf(
      all.map((stance, i) => ({ sender: 'commenter' as const, text: true, stance, confidence: i > 20 ? 0.3 : 0.9, hostile: 0 })),
      { postHasText: true, hostileFrom: 0.5, sureFrom: 0.6 },
    );
    const page = html({ read: 23, total: 60, reaction });
    expect(page).toContain('22% support · 65% oppose · 4% take no side · 9% unsure · 0% hostile');
    expect(page).toContain('From 23 of 60 comments, the newest: 5 for, 15 against, 2 unsure');
    expect(page.match(/probably more for and against than shown/g)).toHaveLength(1);
  });

  it('says counts below 20, and each number in the same way', () => {
    const page = html({ read: 3, total: 3, reaction: judged([[2, 'oppose'], [1, 'support']], 1) });
    expect(page).toContain('1 supports · 2 oppose · 1 hostile');
    expect(page).toContain('From 3 of 3 comments');
    expect(page).not.toContain('comments, the newest');
    expect(page.slice(page.indexOf('Crab 1'))).not.toContain('%');
    expect(html({ read: 2, reaction: judged([[1, 'oppose'], [1, 'mixed']], 0) })).toContain('1 opposes · 1 mixed · none hostile');
  });

  it('names the way the comments were chosen, and none where every comment is there', () => {
    const rests = (choose: CommentSetView['settings']['choose'], over: Partial<CommentPostView>) =>
      html({ read: 100, total: 4312, reaction: judged([[97, 'oppose']], 0), ...over }, { settings: { ...set().settings, choose } });
    expect(rests('spread', {})).toContain('From 97 of 4,312 comments, spread from the first to the last: 0 for, 97 against');
    expect(rests('newest', {})).toContain('From 97 of 4,312 comments, the newest: 0 for');
    expect(rests('most', { pool: 1000, whole: false })).toContain('From 97 comments with the most reactions or replies among the first 1,000 of 4,312: 0 for');
    expect(rests('most', { total: 800, pool: 800 })).toContain('From 97 of 800 comments, those with the most reactions or replies: 0 for');
    for (const choose of ['spread', 'newest', 'most'] as const) {
      expect(rests(choose, { total: 100, pool: choose === 'most' ? 100 : null })).toContain('From 97 of 100 comments: 0 for');
    }
    expect(rests('spread', {})).not.toContain('the newest');
  });

  it('says of a post without text that only hostility is asked', () => {
    const reaction = reactionOf([{ sender: 'commenter', text: true, hostile: 1 }], { postHasText: false, hostileFrom: 0.5, sureFrom: 0.6 });
    const page = html({ hasText: false, excerpt: '', read: 1, total: 1, reaction });
    expect(page).toContain('This post has no text, so only hostility is asked.');
    expect(page).toContain('1 hostile');
  });

  it('counts what has no answer and what was not asked', () => {
    const reaction = reactionOf(
      [
        { sender: 'commenter', text: true, stance: 'oppose', confidence: 0.9, hostile: 0 },
        { sender: 'commenter', text: true, stance: null, hostile: null },
        { sender: 'commenter', text: false },
        { sender: 'channel', text: true },
      ],
      { postHasText: true, hostileFrom: 0.5, sureFrom: 0.6 },
    );
    const page = html({ read: 4, total: 4, reaction });
    expect(page).toContain('From 1 of 4 comments');
    expect(page).toContain('1 without an answer');
    expect(page).toContain('Not asked: 1 without text, 1 by the channel');
  });

  it('offers to ask Jev about those without an answer, and says once who these people are', () => {
    const reaction = reactionOf([{ sender: 'commenter', text: true }], { postHasText: true, hostileFrom: 0.5, sureFrom: 0.6 });
    const page = html({ read: 1, total: 1, reaction });
    expect(page).toContain('Jev hasn’t judged these comments yet');
    expect(page.match(/commenters under these posts, not people in general/g)).toHaveLength(1);
  });

  it('shows the stance of a comment, that it is hostile, and the probabilities only on demand', () => {
    const view: CommentView = {
      msgId: 1, date: 1_772_000_000, text: 'Go away', reactions: 0, who: { kind: 'commenter', number: 1 }, replyTo: null, replies: 0, place: 1,
      url: 'https://t.me/rockpool/1?comment=1', standing: 'judged', stance: 'oppose', leaned: null, hostile: true, probabilities: { stance: { oppose: 0.8, mixed: 0.2 }, hostile: 0.9 }, own: [],
    };
    const shown = renderToStaticMarkup(<Comments postId={1} comments={[view]} />);
    expect(text(shown)).toContain('Opposes the post');
    expect(text(shown)).toContain('Hostile or hateful');
    expect(shown).toMatch(/<details[^>]*>(?:(?!<\/details>).)*oppose 80%/);
    expect(shown).not.toContain('<details open');
    const unsure = renderToStaticMarkup(<Comments postId={1} comments={[{ ...view, stance: 'unsure', leaned: 'oppose', probabilities: { stance: { oppose: 0.4 } } }]} />);
    expect(text(unsure)).toContain('Stance unsure');
    expect(unsure).toMatch(/<details[^>]*>(?:(?!<\/details>).)*Jev leaned to: oppose/);
    const without = renderToStaticMarkup(<Comments postId={1} comments={[{ ...view, standing: 'without', stance: null, hostile: null, probabilities: {} }]} />);
    expect(text(without)).toContain('No answer from Jev');
  });
});
