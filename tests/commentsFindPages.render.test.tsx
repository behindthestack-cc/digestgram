import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ExampleGroups } from '../src/client/comments/Examples.js';
import { CommentSetPage } from '../src/client/pages/Comments.js';
import { PostRow } from '../src/client/posts/PostRow.js';
import { NO_FIND, type Find } from '../src/shared/commentFind.js';
import { reactionOf, type CountedComment, type Stance } from '../src/shared/commentNumbers.js';
import type { CommentPostView, CommentSetView } from '../src/shared/comments.js';

/** The page of a comment set as it finds posts by their reaction (#123). */

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

const said = (n: number, stance: Stance, confidence = 0.9, hostile = 0): CountedComment[] =>
  Array.from({ length: n }, () => ({ sender: 'commenter', text: true, stance, confidence, hostile }));

const post = (n: number, comments: CountedComment[], over: Partial<CommentPostView> = {}): CommentPostView => ({
  postId: n, msgId: n, channelId: '100', channelTitle: 'Rock pool diary', username: 'rockpool', date: 1_772_000_000, excerpt: `Crab ${n}`,
  url: `https://t.me/rockpool/${n}`, state: 'read', why: null, read: comments.length, total: comments.length, whole: true, pool: null, hasText: true,
  reaction: reactionOf(comments, { postHasText: true, hostileFrom: 0.5, sureFrom: 0.6 }), fewAccounts: null, own: [], waiting: 0, ...over,
});

const posts = [
  post(1, [...said(3, 'support'), ...said(12, 'oppose'), ...said(10, 'unrelated'), ...said(5, 'oppose', 0.2)]),
  post(2, [...said(3, 'support'), ...said(1, 'oppose'), ...said(20, 'unrelated')], { fewAccounts: { top: [9, 7, 6], wrote: 22, of: 24 } }),
  post(3, said(4, 'oppose'), { channelId: '101', channelTitle: 'Tide tables' }),
];

const set = (over: Partial<CommentSetView> = {}): CommentSetView => ({
  id: 'cms_1', runId: 'run_1', createdAt: '2026-01-02T10:00:00Z', status: 'finished', selectionId: 'sel_1', projectId: 'prj_1',
  settings: { version: 1, choose: 'spread', posts: 'all', most: null, marked: 0, perPost: 100, total: 5000, hostileFrom: 0.5, sureFrom: 0.6 },
  comments: 58, postsWithComments: 3, exist: 58, existOpen: false, extraRequests: 0, run: null, judgedBy: null,
  fewAccounts: { accounts: 3, wrote: 30, of: 58 }, reliability: null, questions: [], posts, ...over,
});

const page = (find: Partial<Find> = {}, over: Partial<CommentSetView> = {}) =>
  text(renderToStaticMarkup(<CommentSetPage set={set(over)} find={{ ...NO_FIND, ...find }} />));
const titles = (html: string) => [...html.matchAll(/Crab \d/g)].map((m) => m[0]);

describe('the reaction of the whole set', () => {
  it('is said with what it rests on, and how many accounts wrote much of it', () => {
    const all = page();
    expect(all).toContain('From 58 judged comments under 3 posts: 6 for, 17 against, 5 unsure');
    expect(all).toContain('3 accounts wrote 30 of 58 comments.');
    // Under a post, what each wrote, and nothing about who they are.
    expect(all).toContain('3 accounts wrote 22 of 24 comments: 9, 7 and 6.');
    expect(all.match(/accounts wrote/g)).toHaveLength(2);
  });

  it('counts under a channel the posts whose comments were judged', () => {
    // Read, and nobody asked Jev about them.
    const unjudged = post(4, Array.from({ length: 2 }, () => ({ sender: 'commenter' as const, text: true })));
    const all = page({}, { posts: [...posts, unjudged] });
    expect(all).toContain('From 54 judged comments under 2 posts');
    expect(all).not.toContain('From 54 judged comments under 3 posts');
  });

  it('says that the numbers count comments, and claims no silence about who wrote under two posts', () => {
    const all = page();
    expect(all).toContain('These numbers count comments, not people: one person can write several, also under more than one post.');
    expect(all).not.toContain('the app doesn’t say so');
  });

  it('compares the channels, with counts where there are too few', () => {
    const all = page();
    expect(all).toContain('Compare the 2 channels');
    expect(all).toContain('a post with many comments weighs more');
    expect(all).toContain('4 oppose');
    expect(page({}, { posts: posts.slice(0, 2) })).not.toContain('Compare the');
  });
});

describe('finding posts', () => {
  it('shows the posts a ready filter means, and how many are left out and why', () => {
    const against = page({ ready: 'against' });
    expect(titles(against)).toEqual(['Crab 1']);
    expect(against).toContain('needs 20 judged comments and at least 5 for or against; mixed ones are neither.');
    expect(against).toContain('2 posts are left out: 1 with under 20 judged comments, 1 with fewer than 5 comments for or against.');
    expect(against).toContain('1 of 3 posts.');
    const withLeft = page({ ready: 'against', showLeft: true });
    expect(titles(withLeft)).toEqual(['Crab 1', 'Crab 2', 'Crab 3']);
    expect(withLeft).toMatch(/Crab 1.*Left out: too few comments to say.*Crab 2/);
  });

  it('says the limit of a share, and reads a filter like a sentence', () => {
    expect(page({ ready: 'hostile', hostile: 35 })).toContain('at least 35% of their judged comments hostile');
    const own = renderToStaticMarkup(<CommentSetPage set={set()} find={{ ...NO_FIND, share: { of: 'oppose', from: 40 } }} />);
    expect(own).toContain('value="40"');
    expect(own).toContain('<option value="oppose" selected="">oppose</option>');
  });

  it('says so when no post is left', () => {
    expect(page({ ready: 'for' })).toContain('No post meets this.');
  });

  it('shows one post alone when a link means it', () => {
    const one = page({ post: 2 });
    expect(titles(one)).toEqual(['Crab 2']);
    expect(one).toContain('Show all posts');
    expect(page({ post: 99 })).toContain('The post of this link isn’t in this set.');
  });

  it('says how many of the posts are shown while there are more', () => {
    const many = Array.from({ length: 60 }, (_, i) => post(i + 1, said(2, 'support')));
    expect(page({}, { posts: many })).toContain('50 of 60 shown');
  });

  it('asks nothing by a question that the set doesn’t have', () => {
    expect(titles(page({ share: { of: 'q:cq_other:yes', from: 10 } }))).toEqual(['Crab 1', 'Crab 2', 'Crab 3']);
  });

  it('offers no filter by reaction where nothing is judged', () => {
    const none = page({}, { posts: [post(1, []), post(2, [])], fewAccounts: null });
    expect(none).not.toContain('More against than for');
    expect(none).toContain('Sort by');
  });

  it('offers none for a set of one post, whose numbers are its own', () => {
    const one = page({}, { posts: [posts[0]!] });
    expect(one).not.toContain('Sort by');
    expect(one).not.toContain('How the commenters');
  });

});

describe('the user’s own questions', () => {
  const questions = [{ id: 'cq_a', kind: 'yesno' as const, words: 'Calls to act?', options: [], values: [{ key: 'yes', words: 'yes' }, { key: 'no', words: 'no' }] }];
  const asked = posts.map((p) => ({ ...p, own: [{ id: 'cq_a', answered: 30, without: 0, open: 0, counts: { yes: 12, no: 18 } }] }));

  it('are choices of the filter and the order, and have their numbers for the set and each channel', () => {
    const html = renderToStaticMarkup(<CommentSetPage set={set({ questions, posts: asked })} />);
    expect(html).toContain('<option value="q:cq_a:yes">yes: Calls to act?</option>');
    expect(html.match(/<option value="q:cq_a:no">/g)).toHaveLength(2);
    // The set, its two channels and the three posts.
    expect(html.match(/<bdi class="text-ink">Calls to act\?<\/bdi>/g)).toHaveLength(6);
    expect(text(html)).toContain(', of 90');
  });

  it('say why posts are left out', () => {
    expect(page({ share: { of: 'q:cq_a:yes', from: 10 } }, { questions })).toContain('3 with under 20 answers to your question');
  });
});

describe('examples', () => {
  it('say by which rule they were chosen, with date and link and no commenter', () => {
    const one = { postId: 1, date: 1_772_000_000, text: 'Yes, please.', url: 'https://t.me/rockpool/1?comment=5' };
    const html = renderToStaticMarkup(<ExampleGroups examples={{ support: [one], oppose: [], mixed: [], hostile: [] }} />);
    expect(text(html)).toContain('surest');
    expect(text(html)).toContain('not typical');
    expect(html).toContain('href="https://t.me/rockpool/1?comment=5"');
    expect(html).toContain('dir="auto"');
    expect(text(html)).not.toContain('Commenter');
  });
});

describe('a post in the list of a selection', () => {
  const row = { channelTitle: 'Rock pool diary', url: 'https://t.me/rockpool/1', date: 1_772_000_000, text: 'Crab', views: 1, isForward: false, comments: 5, reactions: [] };
  it('links to its comments once they are read', () => {
    expect(renderToStaticMarkup(<PostRow post={row} commentsIn={{ postId: 7, setId: 'cms_9' }} />)).toContain('href="#/comments/cms_9?post=7"');
    expect(renderToStaticMarkup(<PostRow post={row} />)).not.toContain('#/comments/');
  });
});

describe('the texts of the app', () => {
  it('speak of public opinion only to warn against it', () => {
    const found = fs
      .readdirSync('src', { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile())
      .flatMap((f) => {
        const file = path.join(f.parentPath, f.name);
        return fs.readFileSync(file, 'utf8').split('\n').filter((line) => /public\s+opinion/i.test(line)).map((line) => `${file}: ${line}`);
      });
    expect(found.filter((line) => !/\b(never|not|no)\b/i.test(line))).toEqual([]);
  });
});
