import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { reactionOf, type OwnTally } from '../src/shared/commentNumbers.js';
import { valuesOf, type SetQuestion } from '../src/shared/commentQuestions.js';
import { Comments } from '../src/client/comments/CommentList.js';
import { AddQuestionCard } from '../src/client/comments/AddQuestionCard.js';
import { notReady, typedQuestion } from '../src/client/comments/QuestionFields.js';
import { CommentFetchForm } from '../src/client/pages/CommentFetch.js';
import { CommentSetPage } from '../src/client/pages/Comments.js';
import type { CommentPostView, CommentSetView, CommentView } from '../src/shared/comments.js';

/** The pages with the user's own questions about comments (#122). */

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').replace(/ ([:,.])/g, '$1');

const question = (id: string, words: string, options?: string[]): SetQuestion => {
  const q = { id, words, kind: options ? ('choice' as const) : ('yesno' as const), options: options ?? [] };
  return { ...q, values: valuesOf(q) };
};
const violence = question('cq_a', 'calls <b>for</b> violence');
const blamed = question('cq_b', 'کیست مقصر؟', ['city', 'port']);

const tally = (id: string, counts: Record<string, number>, without = 0): OwnTally => ({
  id, answered: Object.values(counts).reduce((a, b) => a + b, 0), without, open: 0, counts,
});
const post = (own: OwnTally[]): CommentPostView => ({
  postId: 1, msgId: 1, channelId: '100', fewAccounts: null, channelTitle: 'Rock pool diary', username: 'rockpool', date: 1_772_000_000, excerpt: 'Crab', url: 'https://t.me/rockpool/1',
  state: 'read', why: null, read: 50, total: 50, whole: true, pool: null, hasText: true, waiting: 0, own,
  reaction: reactionOf([{ sender: 'commenter', text: true, stance: 'support', confidence: 0.9, hostile: 0.1 }], { postHasText: true, hostileFrom: 0.5, sureFrom: 0.6 }),
});
const set = (over: Partial<CommentSetView> = {}): CommentSetView => ({
  id: 'cms_1', runId: 'run_1', createdAt: '2026-01-02T10:00:00Z', status: 'finished', selectionId: 'sel_1', projectId: 'prj_1',
  settings: { version: 1, choose: 'newest', posts: 'all', most: null, marked: 0, perPost: 100, total: 5000, hostileFrom: 0.5, sureFrom: 0.6, yesFrom: 0.5 },
  fewAccounts: null, comments: 50, postsWithComments: 1, exist: 50, existOpen: false, extraRequests: 0, run: null, judgedBy: null, reliability: null, questions: [violence, blamed],
  posts: [post([tally('cq_a', { yes: 12, no: 36 }, 2), tally('cq_b', { o0: 3, o1: 0, none: 1 })])],
  ...over,
});
const drawn = (over: Partial<CommentSetView> = {}) => renderToStaticMarkup(<CommentSetPage set={set(over)} />);

describe('the numbers of the questions under a post', () => {
  it('give each question its shares from 20 answers on, with how many, and counts below that', () => {
    const shown = text(drawn());
    expect(shown).toContain('25% yes · 75% no, of 48');
    expect(shown).toContain('2 without an answer');
    expect(shown).toContain('3 city · 1 None of these');
    expect(shown).not.toContain('0 port');
  });

  it('shows the user’s words as typed, escaped and in their own direction', () => {
    const html = drawn();
    expect(html).toContain('calls &lt;b&gt;for&lt;/b&gt; violence');
    expect(html).not.toContain('<b>for');
    expect(html).toMatch(/<bdi[^>]*>کیست مقصر؟<\/bdi>/);
  });

  it('says once that these answers haven’t been measured, and nothing of it without questions', () => {
    expect(text(drawn()).match(/hasn’t been measured/g)).toHaveLength(1);
    expect(text(drawn({ questions: [], posts: [post([])] }))).not.toContain('hasn’t been measured');
  });

  it('offers to ask about comments that miss only an answer to a question of the user', () => {
    const shown = text(drawn({ posts: [{ ...post([tally('cq_a', { yes: 1, no: 2 }, 3)]), waiting: 3 }], questions: [violence] }));
    // They have a stance, so it isn't said that they have no answer.
    expect(shown).toContain('3 comments lack an answer');
    expect(shown).toContain('Ask Jev for what is missing');
    expect(shown).not.toContain('Not asked yet');
  });

  it('says before the user’s questions how many have no answer to the built-in ones', () => {
    const p = post([tally('cq_a', { yes: 12, no: 36 }, 2)]);
    const shown = text(drawn({ questions: [violence], posts: [{ ...p, reaction: { ...p.reaction, without: 7 } }] }));
    expect(shown.indexOf('7 without an answer')).toBeGreaterThan(0);
    expect(shown.indexOf('7 without an answer')).toBeLessThan(shown.indexOf('violence: 25% yes'));
  });

  it('names a question that was stored and not asked, as nothing under the posts does', () => {
    const open = { ...tally('cq_b', { o0: 0, o1: 0, none: 0 }), open: 50 };
    const html = drawn({ posts: [{ ...post([tally('cq_a', { yes: 12, no: 36 }), open]), waiting: 50 }] });
    expect(text(html)).toContain('Not asked yet: “ کیست مقصر؟ ”');
    expect(html.match(/کیست مقصر؟/g)).toHaveLength(1);
  });
});

describe('a comment with answers to the questions', () => {
  const view: CommentView = {
    msgId: 1, date: 1_772_000_000, text: 'Go', reactions: 0, who: { kind: 'commenter', number: 1 }, replyTo: null, replies: 0, place: 1, url: 'https://t.me/rockpool/1?comment=1',
    standing: 'judged', stance: 'oppose', leaned: null, hostile: false, probabilities: {}, own: [{ id: 'cq_a', answer: 'yes' }, { id: 'cq_b', answer: null }],
  };
  const drawnComment = (own: CommentView['own']) => renderToStaticMarkup(<Comments postId={1} comments={[{ ...view, own }]} questions={[violence, blamed]} />);
  /** What shows without opening the judgement. */
  const atSight = (html: string) => text(html.match(/<summary[^>]*>((?:(?!<\/summary>).)*)<\/summary>/)![1]!);

  it('marks what was found and what has no answer, and keeps the questions’ words off the rest', () => {
    expect(atSight(drawnComment(view.own))).toContain('calls &lt;b&gt;for&lt;/b&gt; violence');
    expect(atSight(drawnComment(view.own))).toContain('No answer to کیست مقصر؟');
    const nothingFound = drawnComment([{ id: 'cq_a', answer: 'no' }, { id: 'cq_b', answer: 'none' }]);
    expect(atSight(nothingFound)).not.toContain('violence');
    expect(atSight(drawnComment([{ id: 'cq_b', answer: 'o1' }]))).toContain('port');
  });

  it('says every answer when the judgement is opened', () => {
    const shown = text(drawnComment([{ id: 'cq_a', answer: 'no' }, { id: 'cq_b', answer: 'none' }]));
    expect(shown).toContain('calls &lt;b&gt;for&lt;/b&gt; violence: no');
    expect(shown).toContain('کیست مقصر؟ None of these');
    expect(shown).not.toContain('؟:');
  });
});

describe('the form', () => {
  const form = (questions: SetQuestion[] = []) =>
    renderToStaticMarkup(<CommentFetchForm selectionId="sel_1" posts={[{ postId: 1, channelTitle: 'Harbour', date: 1_760_000_000, excerpt: 'The ferry runs again.', comments: 3 }]} defaults={{ perPost: 100, total: 5000 }} questions={questions} />);

  it('stays one line without questions, with two examples', () => {
    const shown = text(form());
    expect(shown).toContain('Add a question of your own');
    expect(shown).toContain('“calls for violence” or “mentions personal experience”');
    expect(shown).not.toContain('Kind of answer');
  });

  it('has the remembered ones filled in, with a way to empty them', () => {
    const shown = form([violence, blamed]);
    expect(shown).toContain('value="calls &lt;b&gt;for&lt;/b&gt; violence"');
    expect(shown).toContain('city\nport');
    expect(text(shown)).toContain('Remove all');
    expect(text(shown)).toContain('hasn’t been measured');
  });

  it('says in its introduction that the questions are answered too', () => {
    expect(text(form())).toContain('and what else you ask below');
  });

  it('offers no question to a set without a comment that Jev can be asked about', () => {
    const none = reactionOf([{ sender: 'commenter', text: false }, { sender: 'bot', text: true }], { postHasText: true, hostileFrom: 0.5, sureFrom: 0.6 });
    expect(renderToStaticMarkup(<AddQuestionCard set={set({ comments: 2, posts: [{ ...post([]), reaction: none }] })} onAsked={() => {}} />)).toBe('');
  });

  it('names the question that can’t be sent by its number in the form, also behind an empty one', () => {
    const typed = [typedQuestion(), typedQuestion({ words: 'Loud?' }), typedQuestion({ kind: 'choice', words: 'Who?', options: ['a'] })];
    expect(notReady(typed)).toBe('Question 3 can’t be asked yet. See at the question what it needs.');
    expect(notReady(typed.slice(0, 2))).toBeNull();
  });

  it('offers a finished set one line to add a question', () => {
    expect(text(renderToStaticMarkup(<AddQuestionCard set={set()} onAsked={() => {}} />))).toContain('Add a question');
    expect(renderToStaticMarkup(<AddQuestionCard set={set({ questions: Array.from({ length: 10 }, (_, i) => question(`cq_${i}`, `q${i}`)) })} onAsked={() => {}} />)).toBe('');
  });
});
