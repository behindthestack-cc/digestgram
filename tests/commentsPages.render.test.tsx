import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { reactionOf, type CountedComment } from '../src/shared/commentNumbers.js';
import { CommentFetchForm, JudgingLine } from '../src/client/pages/CommentFetch.js';
import { CommentSetPage } from '../src/client/pages/Comments.js';
import { readUntil } from '../src/client/comments/api.js';
import { CommentSets } from '../src/client/comments/CommentSetsCard.js';
import { Comments } from '../src/client/comments/CommentList.js';
import { MarkPosts, postsToMark, toggled } from '../src/client/comments/MarkPosts.js';
import { DeletionDialogBody } from '../src/client/deletion/DeletionDialogBody.js';
import type { CommentCandidate, CommentPage, CommentPostView, CommentSetView, CommentView } from '../src/shared/comments.js';
import type { Deletion } from '../src/shared/deletion.js';

/** The pages of the comments (#119). */

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

const post = (n: number, over: Partial<CommentPostView> = {}): CommentPostView => ({
  postId: n, msgId: n, channelTitle: 'Rock pool diary', username: 'rockpool', date: 1_772_000_000, excerpt: `Crab ${n}`, url: `https://t.me/rockpool/${n}`,
  state: 'read', why: null, read: 3, total: 3, hasText: true, own: [], waiting: (over.reaction?.open ?? 0) + (over.reaction?.without ?? 0), reaction: reactionOf([], { postHasText: true, hostileFrom: 0.5, sureFrom: 0.6 }), ...over,
});

const set = (over: Partial<CommentSetView> = {}): CommentSetView => ({
  id: 'cms_1', runId: 'run_1', createdAt: '2026-01-02T10:00:00Z', status: 'finished', selectionId: 'sel_1', projectId: 'prj_1',
  settings: { version: 1, choose: 'newest', posts: 'all', most: null, marked: 0, perPost: 100, total: 5000, hostileFrom: 0.5, sureFrom: 0.6 },
  comments: 103, postsWithComments: 2, questions: [], exist: 260, existOpen: false, run: null, judgedBy: null,
  posts: [post(1, { read: 100, total: 257 }), post(2), post(3, { state: 'no_number', read: 0, total: null })],
  ...over,
});

const page = (over: Partial<CommentSetView> = {}) => text(renderToStaticMarkup(<CommentSetPage set={set(over)} />));

describe('the page of a comment set', () => {
  it('says how many were read of how many exist, and that they are not the public', () => {
    expect(page()).toContain('103 of 260 comments under 2 posts read.');
    expect(page({ existOpen: true })).toContain('103 of at least 260 comments');
    expect(page()).toContain('commenters under these posts');
    expect(page()).not.toContain('public opinion');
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
        comment(3, { replyTo: { msgId: 1, read: true, who: { kind: 'channel' }, url: 'https://t.me/rockpool/1?comment=1' } }),
        comment(2, { who: { kind: 'bot' }, text: '', replyTo: { msgId: 99, read: false, who: null, url: 'https://t.me/rockpool/1?comment=99' } }),
        comment(1, { who: { kind: 'admin' } }),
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
    expect(page).toContain('From 3 of 3 comments, the newest');
    expect(page).not.toContain('%');
    expect(html({ read: 2, reaction: judged([[1, 'oppose'], [1, 'mixed']], 0) })).toContain('1 opposes · 1 mixed · none hostile');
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
    expect(page).toContain('From 1 of 4 comments, the newest');
    expect(page).toContain('1 without an answer');
    expect(page).toContain('Not asked: 1 without text, 1 by the channel');
  });

  it('offers to ask Jev about those without an answer, and says once who these people are', () => {
    const reaction = reactionOf([{ sender: 'commenter', text: true }], { postHasText: true, hostileFrom: 0.5, sureFrom: 0.6 });
    const page = html({ read: 1, total: 1, reaction });
    expect(page).toContain('Jev hasn’t judged these comments yet');
    expect(page.match(/commenters under these posts, not people in general/g)).toHaveLength(1);
  });

  it('says what judging costs, also when no price is to be had', () => {
    const line = (costUsd: number | null, comments = 40) => text(renderToStaticMarkup(<JudgingLine cost={{ comments, requests: 2, costUsd, blocked: null }} />));
    expect(line(0.12)).toContain('Judging up to 40 comments costs about $0.12. It is a rough figure');
    expect(line(null)).toContain('Judging up to 40 comments costs money, but how much can’t be said now; the job shows it.');
    expect(line(0, 0).trim()).toBe('');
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
