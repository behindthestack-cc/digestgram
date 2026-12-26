import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AnalysisBody } from '../src/client/questions/AnalysisBody.js';
import { AnswerCard } from '../src/client/questions/Answer.js';
import { Counts } from '../src/client/questions/Counts.js';
import { Findings } from '../src/client/questions/Findings.js';
import { PostBody } from '../src/client/questions/PostDialog.js';
import { facetsOf, filterFindings, filterToParams, NO_FILTER, NO_SORT, paramsToFilter } from '../src/shared/findingFilter.js';
import { sidesSentence } from '../src/shared/analysisWords.js';
import { filterWords } from '../src/shared/findingChoice.js';
import type { AnalysisComments, AnalysisView, Column, FindingPost, FindingView } from '../src/shared/questions.js';

/** What the page of a question that read comments too shows (#125). Invented data. */

const columns: Column[] = [{ name: 'Side', description: '', type: 'list', values: ['for', 'against', 'unclear'] }];

const finding = (number: number, patch: Partial<FindingView> = {}): FindingView => ({
  id: number,
  number,
  part: 1,
  excluded: false,
  excludedReason: null,
  channelId: '-100',
  postId: 1,
  quote: 'the wall is too high',
  readerQuote: null,
  quoteStart: 0,
  quoteEnd: 4,
  translation: 'the wall is too high',
  verified: true,
  reason: null,
  values: [{ value: 'against' }],
  dayMarks: undefined,
  origins: undefined,
  channel: 'Harbour News',
  date: 1_760_000_000,
  url: 'https://t.me/harbour/1',
  ...patch,
});
const ofComment = (number: number, msgId: number, patch: Partial<FindingView> = {}): FindingView =>
  finding(number, { url: `https://t.me/harbour/1?comment=${msgId}`, comment: { msgId, by: 'commenter' }, ...patch });

/** One finding of a post, three of two comments: two findings of one under post 1, one of another under post 2. */
const mixed = [finding(1), ofComment(2, 11), ofComment(3, 11), ofComment(4, 12, { postId: 2, values: [{ value: 'for' }] })];

const comments: AnalysisComments = {
  setId: 'cms_1',
  fetchedAt: '2026-01-02T09:00:00.000Z',
  way: 'spread',
  share: null,
  posts: 'all',
  perPost: 20,
  total: 500,
  chosen: 240,
  read: 240,
  withoutWords: 3,
  exist: 310,
  existOpen: false,
  postsWithComments: 18,
  deleted: false,
};

const analysis = (patch: Partial<AnalysisView> = {}): AnalysisView => ({
  id: 'ana_1',
  selectionId: 'sel_1',
  runId: 'run_1',
  createdAt: '2026-01-02T10:00:00.000Z',
  status: 'finished',
  question: 'What do they say about the wall?',
  posts: 20,
  postsRead: 20,
  findings: 4,
  unverified: 0,
  corrected: 0,
  postsWithFindings: 2,
  madeFrom: null,
  origins: undefined,
  excluded: 0,
  excludedSince: 0,
  projectId: 'pro_1',
  projectName: 'Harbour',
  collectionId: 'col_1',
  selectionName: null,
  columns,
  language: 'English',
  reader: 'test/reader',
  parts: [{ number: 1, posts: 20, state: 'read', error: null }],
  reconciler: 'test/reconciler',
  answer: null,
  costUsd: 0.012,
  reading: { status: 'done', error: null },
  comments,
  ...patch,
});

/** The words of a page, without its tags. */
const words = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/&#x27;|&rsquo;/g, '’').replace(/\s+/g, ' ');

describe('which comments were read, on the page of a question', () => {
  const page = (patch: Partial<AnalysisComments> = {}) =>
    words(renderToStaticMarkup(<AnalysisBody analysis={analysis({ comments: { ...comments, ...patch } })} findings={mixed} />));

  it('says how many comments under how many posts, of how many, and how they were chosen', () => {
    const text = page();
    expect(text).toContain('Comments read too: 240 under 18 posts, of 310 that these posts have: spread from the first to the last under each post, at most 20 a post and 500 in all.');
    expect(text).toContain('3 more have no words and weren’t asked about.');
  });

  it('says that there are more where nobody was asked how many there are', () => {
    expect(page({ existOpen: true })).toContain('of at least 310 that these posts have');
  });

  it('says how many chosen ones weren’t read, and of which posts any were fetched', () => {
    expect(page()).not.toContain('chosen');
    expect(page({ read: 200 })).toContain('200 under 18 posts');
    expect(page({ read: 200 })).toContain('40 more were chosen and not read.');
    expect(page({ posts: 'most' })).toContain('only from the posts with the most comments, spread');
  });

  it('says that none was read without counting nothing', () => {
    const text = page({ read: 0, postsWithComments: 0 });
    expect(text).toContain('Comments read too: none, of 310 that these posts have:');
    expect(text).toContain('240 were chosen and not read.');
    expect(text).not.toContain('0 under 0');
  });

  it('says that all were read where none was left out', () => {
    expect(page({ exist: 240, withoutWords: 0 })).toContain('Comments read too: 240 under 18 posts, all that these posts have.');
    expect(page({ exist: 243 })).toContain('240 under 18 posts, all that these posts have but for 3 without words.');
  });

  it('says that posts or their comments gave findings, and where none did', () => {
    expect(page()).toContain('2 of them gave findings, in their own text or in a comment (4 findings).');
    const of = (findings: FindingView[]) => words(renderToStaticMarkup(<Counts columns={columns} findings={findings} withComments />));
    expect(of([finding(1)])).toContain('In comments: no verified finding');
    expect(of([ofComment(1, 11)])).toContain('In posts: no verified finding');
  });

  it('says that the comments were deleted', () => {
    expect(page({ deleted: true })).toContain('The comments were deleted. The quotes stay; what stood around them is gone.');
  });
});

describe('the page of a question whose comment set was deleted', () => {
  const gone = { ...comments, deleted: true };
  const drawn = (patch: Partial<AnalysisView>) => words(renderToStaticMarkup(<AnalysisBody analysis={analysis({ comments: gone, ...patch })} findings={mixed} />));
  const missing: Partial<AnalysisView> = {
    status: 'incomplete',
    postsRead: 10,
    parts: [
      { number: 1, posts: 10, state: 'read', error: null },
      { number: 2, posts: 10, state: 'failed', error: 'No answer came.' },
    ],
  };

  it('says why the missing parts can’t be read, and doesn’t offer it', () => {
    const text = drawn(missing);
    expect(text).toContain('10 of 20 posts weren’t read');
    expect(text).not.toContain('Read the missing parts');
    expect(text).toContain('its missing parts can’t be read. Ask the question again.');
  });

  it('says why the answer can’t be written, and doesn’t offer it', () => {
    const text = drawn({ answer: null, status: 'incomplete' });
    expect(text).not.toContain('Write the answer');
    expect(text).toContain('those who wrote them can’t be counted and the answer can’t be written anew.');
    const again = drawn({ excludedSince: 1, answer: { sections: [], groups: [], names: [], model: 'test/reconciler' } as unknown as AnalysisView['answer'] });
    expect(again).not.toContain('Write the answer');
  });

  it('keeps the offer for findings that are of posts alone, which need no comment to be counted', () => {
    const text = words(renderToStaticMarkup(<AnalysisBody analysis={analysis({ comments: gone, answer: null, status: 'incomplete' })} findings={[finding(1)]} />));
    expect(text).toContain('Write the answer');
  });
});

describe('a finding of a comment in the table', () => {
  const table = (findings: FindingView[]) => words(renderToStaticMarkup(<Findings columns={columns} findings={findings} onOpen={() => {}} />));

  it('says what kind of author wrote the comment, never a number', () => {
    const text = table([ofComment(1, 11)]);
    expect(text).toContain('Comment under a post of Harbour News');
    expect(text).not.toMatch(/Commenter \d/);
    expect(table([ofComment(1, 11, { comment: { msgId: 11, by: 'channel' } })])).toContain('Comment by the channel under a post of');
  });

  it('says of a finding of a post that it is one, beside findings of comments', () => {
    expect(table(mixed)).toContain('Post of Harbour News');
    expect(table([finding(1)])).not.toContain('Post of Harbour News');
  });

  it('says of a comment that wasn’t given that nobody knows which it is', () => {
    expect(table([ofComment(1, 11), finding(2, { verified: false, reason: 'no_such_comment' })])).toContain('Unknown comment under a post of Harbour News');
  });

  it('says that a verified quote is what the post or the comment says', () => {
    expect(table([ofComment(1, 11, { translation: 'too high' , quote: 'zu hoch' })])).toContain('a verified quote is what the post or comment says');
    expect(table([finding(1, { quote: 'zu hoch' })])).toContain('a verified quote is what the post says');
  });

  it('says that a comment was deleted', () => {
    const gone = ofComment(1, 11, { comment: { msgId: 11, by: null }, date: null });
    expect(table([gone])).toContain('A deleted comment under a post of Harbour News');
  });
});

describe('posts and comments in the filter', () => {
  const numbers = (kind?: 'post' | 'comment') => filterFindings(mixed, { ...NO_FILTER, kind }, columns).map((f) => f.number);

  it('shows the findings of posts or those of comments', () => {
    expect(numbers('post')).toEqual([1]);
    expect(numbers('comment')).toEqual([2, 3, 4]);
    expect(numbers()).toEqual([1, 2, 3, 4]);
  });

  it('counts both, and offers nothing where no finding is of a comment', () => {
    expect(facetsOf(mixed, NO_FILTER, columns).kinds).toEqual({ post: 1, comment: 3 });
    expect(facetsOf([finding(1)], NO_FILTER, columns).kinds).toBeUndefined();
  });

  it('is kept in the address and said by a selection made from it', () => {
    const params = filterToParams({ ...NO_FILTER, kind: 'comment' }, NO_SORT);
    expect(params.get('in')).toBe('comment');
    expect(paramsToFilter(params).filter.kind).toBe('comment');
    expect(filterWords({ ...NO_FILTER, kind: 'comment' }, columns, mixed)).toBe('comments only');
  });

  it('can’t be searched by who wrote a comment', () => {
    for (const q of ['17', 'Commenter 17', 'commenter']) expect(filterFindings(mixed, { ...NO_FILTER, q }, columns)).toEqual([]);
  });
});

describe('the counts', () => {
  const text = words(renderToStaticMarkup(<Counts columns={columns} findings={mixed} />));

  it('counts posts and comments apart, comments by comment and post', () => {
    expect(text).toContain('In posts');
    expect(text).toContain('In comments: 2 comments under 2 posts with a verified finding');
    expect(text).toContain('against 1 comment · 1 post');
    expect(text).toContain('for 1 comment · 1 post');
  });

  it('names no channel as the one that said what commenters said', () => {
    const only = words(renderToStaticMarkup(<Counts columns={columns} findings={mixed.slice(1)} />));
    expect(only).not.toContain('Harbour News');
    expect(only).not.toContain('In posts');
    expect(only).not.toContain('channel');
  });
});

describe('how the comments stand to their posts', () => {
  const none = { support: 0, oppose: 0, mixed: 0, unrelated: 0, unsure: 0, none: 0 };

  it('says a few of many as the page of the set does, and one comment as one', () => {
    expect(sidesSentence({ ...none, support: 1, unrelated: 299, none: 4 }, 304)).toBe(
      'How the 304 comments that were read stand to their posts, as Jev had judged when the question was asked: 1 for (under 1%), 0 against, 299 no side (100%), 0 unsure and 4 not judged. Percentages are of the 300 judged.',
    );
    expect(sidesSentence({ ...none, oppose: 1 }, 1)).toContain('How the 1 comment that was read stands to its post');
  });

  it('says that none was read where none was', () => {
    expect(sidesSentence(none, 0)).toBe('No comment was read, so nothing says how many are for or against their posts.');
  });
});

describe('the line beneath a statement in a script from the right', () => {
  it.each([
    ['3 comments by 2 commenters', { comments: 3, posts: 1, commenters: 2 }],
    ['3 comments, all by one commenter', { comments: 3, posts: 1, commenters: 1 }],
  ])('keeps its own direction, or its first number would stand at the end: %s', (line, comments) => {
    const sections = [{ title: '', statements: [{ text: 'اسکله بسته است.', findings: [2], takenOut: 0, said: { comments } }] }];
    const answer = { sections, groups: [], names: [], model: 'test/reconciler', writtenAt: '2026-01-02T11:00:00.000Z', costUsd: 0.001 };
    expect(renderToStaticMarkup(<AnswerCard analysis={analysis({ answer })} />)).toContain(`<bdi dir="ltr">${line}</bdi>`);
  });
});

describe('a group of comments in the answer', () => {
  const card = (group: object) =>
    words(
      renderToStaticMarkup(
        <AnswerCard
          analysis={analysis({
            answer: {
              sections: [],
              groups: [{ text: 'Too high.', findings: [2, 3], channels: 0, copying: 0, texts: 0, forwards: 0, ...group }],
              names: [],
              model: 'test/reconciler',
              writtenAt: '2026-01-02T11:00:00.000Z',
              costUsd: 0.001,
            },
          })}
        />,
      ),
    );

  it('is said in comments and posts, and in commenters only under one post', () => {
    expect(card({ by: 'commenter', comments: 12, posts: 5 })).toContain('12 comments under 5 posts ·');
    expect(card({ by: 'commenter', comments: 4, posts: 1, commenters: 3 })).toContain('4 comments by 3 commenters ·');
    expect(card({ by: 'channel', comments: 2, posts: 2 })).toContain('2 comments by the channel itself under 2 posts');
    // Two admins or bots can't be told apart, so neither one nor two are claimed.
    expect(card({ by: 'admin', comments: 3, posts: 2 })).toContain('3 comments by admins under 2 posts');
    expect(card({ by: 'bot', comments: 1, posts: 1 })).toContain('1 comment by a bot under 1 post');
    expect(card({ by: 'commenter', comments: 12, posts: 5 })).not.toContain('0 channels');
  });
});

describe('the dialog of a finding of a comment', () => {
  const post = (comment: FindingPost['comment']): FindingPost => ({
    channel: 'Harbour News',
    date: 1_760_000_000,
    capturedAt: '2026-01-02T08:00:00.000Z',
    views: 10,
    url: 'https://t.me/harbour/1',
    text: 'The wall goes up.',
    comment,
  });
  const dialog = (comment: FindingPost['comment'], patch: Partial<FindingView> = {}) =>
    renderToStaticMarkup(
      <PostBody analysis={analysis()} finding={ofComment(1, 11, { quote: 'too high', quoteStart: 4, quoteEnd: 12, ...patch })} post={post(comment)} onGo={() => {}} />,
    );
  const shown: FindingPost['comment'] = {
    by: 'commenter',
    commenter: 2,
    date: 1_760_000_100,
    url: 'https://t.me/harbour/1?comment=11',
    text: 'No, too high.',
    answers: { by: 'commenter', commenter: 1, text: 'Is it high enough?' },
  };

  it('shows it under its post and the comment it answers, with the quote marked in it', () => {
    const html = dialog(shown);
    const text = words(html);
    const at = (part: string) => text.indexOf(part);
    expect(at('The wall goes up.')).toBeGreaterThan(-1);
    expect(at('The wall goes up.')).toBeLessThan(at('Commenter 1'));
    expect(at('Commenter 1')).toBeLessThan(at('Is it high enough?'));
    expect(at('Is it high enough?')).toBeLessThan(at('Commenter 2'));
    expect(html).toContain('No, <mark>too high</mark>.');
    expect(html).toContain('href="https://t.me/harbour/1?comment=11"');
  });

  it('shows the words of an unverified finding, which the comment doesn’t hold', () => {
    const none = { verified: false, quote: 'never said', quoteStart: null, quoteEnd: null };
    expect(words(dialog(shown, { ...none, reason: 'not_in_comment' }))).toMatch(/The quote isn’t in this comment: “ ?never said ?”/);
    expect(words(dialog(undefined, { ...none, reason: 'no_such_comment' }))).toMatch(/not from one it was given: “ ?never said ?”/);
  });

  it('says what it can’t show', () => {
    expect(words(dialog({ ...shown, answers: 'not_read' }))).toContain('It answers a comment that wasn’t read.');
    expect(words(dialog({ ...shown, answers: 'no_words' }))).toContain('It answers a comment without words.');
    const gone = words(dialog({ deleted: true }));
    expect(gone).toContain('The comments were deleted.');
    // The table has the side, so the dialog says it too.
    expect(words(dialog({ deleted: true }, { commentSide: 'oppose' }))).toContain('The comment: against the post.');
    expect(gone).toMatch(/The quote: “ ?too high ?”/);
    expect(gone).not.toContain('isn’t in this text');
  });
});
