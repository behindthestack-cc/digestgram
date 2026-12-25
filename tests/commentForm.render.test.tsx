import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { QuestionForm } from '../src/client/questions/QuestionForm.js';
import { EstimateStart } from '../src/client/questions/EstimateStart.js';
import { CommentsChoice } from '../src/client/questions/CommentsChoice.js';
import { QuestionRows } from '../src/client/questions/QuestionList.js';
import { countSentence, onlyPostsWords } from '../src/shared/analysisWords.js';
import type { AnalysisView } from '../src/shared/questions.js';
import { bodyOf, filledWith, onlyPostsOf, sameAsked, startingState, stateOf, trialKey } from '../src/client/questions/draft.js';
import type { QuestionEstimate, QuestionFormData } from '../src/shared/questionForm.js';

/** Asking with the comments (#125): the form and its estimate. */

// The section shows nothing before the server has answered; here it shows what the form tells it.
vi.mock('../src/client/scopeCheck/ScopeCheckSection.js', () => ({
  ScopeCheckSection: ({ onlyCommented }: { onlyCommented?: boolean }) => <i data-only-commented={String(onlyCommented)} />,
}));

const data = (patch: Partial<QuestionFormData> = {}): QuestionFormData => ({
  defaults: {
    instructions: { reader: 'Note what they say.', reconciler: 'Write the answer.' },
    fixed: { reader: 'JSON only.', reconciler: { group: 'g', names: 'n', merge: 'm', check: 'c', write: 'w' } },
    models: { reader: 'test/reader', reconciler: 'test/reconciler' },
    partChars: 40000,
    projectLanguage: 'ru',
  },
  from: null,
  ...patch,
});

const sets = [
  { id: 'cms_2', createdAt: '2026-01-03T10:00:00.000Z', way: 'newest' as const, comments: 40, posts: 4 },
  { id: 'cms_1', createdAt: '2026-01-02T10:00:00.000Z', way: 'spread' as const, comments: 240, posts: 18 },
];
const words = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/&#x27;/g, '’').replace(/\s+/g, ' ');
const form = (d: QuestionFormData, patch: object = {}) =>
  renderToStaticMarkup(<QuestionForm selectionId="sel_1" data={d} fromId={null} initial={{ ...startingState(d), ...patch }} onAsk={async () => {}} />);

const reaction = { id: 'reaction', kind: 'supplied' as const, name: 'Reaction in the comments', description: 'd.', wording: 1, needsComments: true as const, changedAt: null, copiedFrom: null, values: { question: 'How do they react?', columns: [] } };

describe('the form of a question and comments', () => {
  it('doesn’t read them unless chosen, and says where their texts go', () => {
    const d = data({ commentSets: sets });
    const text = words(form(d));
    expect(text).toContain('Read the comments too');
    expect(text).toContain('The comments’ texts are sent to the reader’s model.');
    expect(text).not.toContain('newest ones');
    expect(bodyOf(startingState(d), d).comments).toBeUndefined();
  });

  it('offers the sets of the selection once chosen, the latest first', () => {
    const d = data({ commentSets: sets });
    const html = form(d, { comments: 'cms_2' });
    expect(words(html)).toContain('40 comments under 4 posts, the newest ones');
    expect(words(html).indexOf('40 comments under')).toBeLessThan(words(html).indexOf('240 comments under'));
    expect(bodyOf({ ...startingState(d), comments: 'cms_1' }, d).comments).toEqual({ set: 'cms_1' });
    // A set that is gone isn't asked for.
    expect(bodyOf({ ...startingState(d), comments: 'cms_gone' }, d).comments).toBeUndefined();
  });

  it('leads to the fetch where there is none', () => {
    const html = form(data());
    expect(words(html)).not.toContain('Read the comments too');
    expect(html).toContain('href="#/selection/sel_1/comments"');
    expect(words(html)).toContain('No comments have been fetched for this selection.');
  });

  it('keeps the choice when a prompt fills the form, and tries what would be asked', () => {
    const d = data({ commentSets: sets });
    const chosen = { ...startingState(d), comments: 'cms_1' };
    const prompt = stateOf({ question: 'Q', columns: [] }, d);
    expect(filledWith(chosen, prompt).comments).toBe('cms_1');
    expect(sameAsked(chosen, startingState(d), d)).toBe(true);
    expect(trialKey(chosen)).not.toBe(trialKey(startingState(d)));
  });

  it('starts from an analysis with the set it read, and says when that is gone', () => {
    const from = { question: 'Old?', columns: [], language: null, languageName: 'English', instructions: { reader: 'r', reconciler: 'w' }, models: { reader: 'a', reconciler: 'b' }, partChars: 40000, commentSet: 'cms_1' };
    expect(startingState(data({ commentSets: sets, from })).comments).toBe('cms_1');
    const gone = data({ from });
    expect(startingState(gone).comments).toBeUndefined();
    expect(words(form(gone))).toContain('The earlier question read comments that have been deleted.');
  });

  it('says that the side will be missing for a set without judgements, and links to where Jev is asked', () => {
    const judged = [{ ...sets[0]!, judgeable: 40, unjudged: 4 }];
    expect(words(form(data({ commentSets: judged }), { comments: 'cms_2' }))).not.toContain('Jev hasn’t judged');
    const without = [{ ...sets[0]!, judgeable: 40, unjudged: 5 }];
    const html = form(data({ commentSets: without }), { comments: 'cms_2' });
    expect(words(html)).toContain('Jev hasn’t judged whether 5 of 40 comments are for or against their posts, so that will be missing.');
    expect(html).toContain('href="#/comments/cms_2"');
    // Not chosen, nothing is said of it.
    expect(words(form(data({ commentSets: without })))).not.toContain('Jev hasn’t judged');
  });

  it('says it too under a copy of the prompt about comments, which counts as one about comments', () => {
    const copy = { ...reaction, id: 'prm_1', kind: 'saved' as const, name: 'My reaction', copiedFrom: { id: 'reaction', name: reaction.name, wording: 1, improved: false } };
    const d = data({ prompts: [reaction, copy], commentSets: [{ ...sets[0]!, judgeable: 40, unjudged: 40 }] });
    const chosen = { ...stateOf(copy.values, d, { prompt: 'prm_1' }), comments: 'cms_2' };
    const text = words(renderToStaticMarkup(<QuestionForm selectionId="sel_1" data={d} fromId={null} kept={1015} initial={chosen} onAsk={async () => {}} />));
    // First what is read, then what will be missing of it.
    expect(text).toMatch(/Only the posts with these comments \(\d+ of 1,015\) Jev hasn’t judged whether 40 of 40 comments are for or against their posts/);
    expect(bodyOf(chosen, d).comments).toEqual({ set: 'cms_2', onlyPosts: true });
  });

  it('says what a prompt about comments is missing, without forbidding it', () => {
    const prompted = (d: QuestionFormData, patch: object = {}) => words(form(d, { ...stateOf(reaction.values, d, { prompt: 'reaction' }), ...patch }));
    const withSets = data({ prompts: [reaction], commentSets: sets });
    expect(prompted(withSets)).toContain('This prompt is about the comments. Without them, only the posts are read. Read them too');
    expect(prompted(withSets, { comments: 'cms_1' })).not.toContain('This prompt is about the comments.');
    expect(prompted(data({ prompts: [reaction] }))).toContain('This prompt is about the comments. Fetch them first, or only the posts are read.');
  });
});

describe('the estimate with comments', () => {
  const estimate: QuestionEstimate = {
    posts: 20,
    parts: 3,
    costUsd: 0.05,
    costHighUsd: 0.09,
    unpriced: [],
    assumedFindings: 60,
    assumedFindingsHigh: 240,
    fromTrial: false,
    seconds: 40,
    comments: { read: 240, posts: 18 },
    without: { costUsd: 0.01, costHighUsd: 0.02 },
  };

  it('counts them, and says what it would cost without them', () => {
    const text = words(renderToStaticMarkup(<EstimateStart shown={{ estimate, current: true, failed: null }} busy={false} onStart={() => {}} />));
    expect(text).toContain('20 posts with 240 comments under 18 of them, in 3 parts');
    expect(text).toContain('Without the comments: $0.01 to $0.02.');
    // Where every post has some, their number isn't said twice.
    expect(words(renderToStaticMarkup(<EstimateStart shown={{ estimate: { ...estimate, posts: 18 }, current: true, failed: null }} busy={false} onStart={() => {}} />))).toContain('18 posts with 240 comments, in');
  });
});

describe('the choice of only the posts with these comments', () => {
  const estimate = (posts: number, of: number): QuestionEstimate => ({
    posts, parts: 1, costUsd: 0.01, costHighUsd: 0.02, unpriced: [], assumedFindings: 1, assumedFindingsHigh: 2, fromTrial: false, seconds: 30,
    comments: { read: 74, posts }, commented: { posts, of },
  });
  const choice = (patch: Partial<Parameters<typeof CommentsChoice>[0]> = {}) =>
    renderToStaticMarkup(
      <CommentsChoice selectionId="sel_1" sets={sets} chosen="cms_2" gone={false} needed={false} onChange={() => {}} commented={{ posts: 3, of: 1015 }} only={false} onOnly={() => {}} {...patch} />,
    );

  it('stands under the chosen set only where it changes what is read', () => {
    expect(words(choice())).toContain('Only the posts with these comments (3 of 1,015)');
    expect(words(choice({ commented: { posts: 8, of: 8 } }))).not.toContain('Only the posts');
    expect(words(choice({ commented: undefined }))).not.toContain('Only the posts');
    expect(words(choice({ chosen: undefined }))).not.toContain('Only the posts');
    expect(choice({ only: true })).toMatch(/checked=""\/>\s*<span>Only the posts/);
  });

  it('says when nothing would be read', () => {
    expect(words(choice({ commented: { posts: 0, of: 12 }, only: true }))).toContain('None of these posts has comments in this set');
  });

  const d = data({ commentSets: sets, prompts: [reaction] });
  const withPrompt = (patch: object = {}) => ({ ...stateOf(reaction.values, d, { prompt: 'reaction' }), comments: 'cms_2', ...patch });

  it('is ticked by itself for a prompt about comments, and otherwise not', () => {
    expect(bodyOf(withPrompt(), d).comments).toEqual({ set: 'cms_2', onlyPosts: true });
    expect(bodyOf({ ...startingState(d), comments: 'cms_2' }, d).comments).toEqual({ set: 'cms_2' });
  });

  it('keeps the user’s own click when the prompt or the set changes', () => {
    expect(bodyOf(withPrompt({ onlyPosts: false }), d).comments).toEqual({ set: 'cms_2' });
    const clicked = { ...startingState(d), comments: 'cms_2', onlyPosts: true };
    expect(filledWith(clicked, stateOf({ question: 'Q', columns: [] }, d)).onlyPosts).toBe(true);
    expect(bodyOf({ ...clicked, comments: 'cms_1' }, d).comments).toEqual({ set: 'cms_1', onlyPosts: true });
    expect(sameAsked(clicked, { ...clicked, onlyPosts: false }, d)).toBe(true);
    expect(trialKey(clicked)).not.toBe(trialKey({ ...clicked, onlyPosts: false }));
  });

  it('stands there before the first estimate, with what will be sent', () => {
    const shown = (patch: object, kept: number) =>
      renderToStaticMarkup(<QuestionForm selectionId="sel_1" data={d} fromId={null} kept={kept} initial={withPrompt(patch)} onAsk={async () => {}} />);
    expect(shown({}, 1015)).toMatch(/checked=""\/>\s*<span>Only the posts with these comments \(4 of 1,015\)/);
    expect(words(shown({ comments: 'cms_1' }, 1015))).toContain('Only the posts with these comments (18 of 1,015)');
    expect(words(shown({}, 4))).not.toContain('Only the posts with these comments');
  });

  it('takes a tick that came by itself and the same one clicked for the same question', () => {
    const asked = (patch: object) => trialKey({ ...withPrompt(patch), onlyPosts: onlyPostsOf(withPrompt(patch), d) });
    expect(asked({ onlyPosts: true })).toBe(asked({}));
    expect(asked({ onlyPosts: false })).not.toBe(asked({}));
  });

  it('is ticked by itself for a question asked again from such a prompt, unless it was unticked then', () => {
    const from = { question: 'Old?', columns: [], language: null, languageName: 'English', instructions: { reader: 'r', reconciler: 'w' }, models: { reader: 'a', reconciler: 'b' }, partChars: 40000, commentSet: 'cms_2' };
    const prompt = { id: 'reaction', name: reaction.name, wording: 1, changedAt: null, changed: false };
    const again = (patch: object) => {
      const of = data({ commentSets: sets, prompts: [reaction], from: { ...from, ...patch } });
      return bodyOf({ ...startingState(of), basedOn: { analysis: 'ana_1' } }, of).comments;
    };
    // The earlier set covered every post, so nobody chose: another set can cover fewer.
    expect(again({ prompt })).toEqual({ set: 'cms_2', onlyPosts: true });
    expect(again({ prompt, onlyCommented: false })).toEqual({ set: 'cms_2' });
    expect(again({ prompt, onlyCommented: true })).toEqual({ set: 'cms_2', onlyPosts: true });
    expect(again({ onlyCommented: false })).toEqual({ set: 'cms_2' });
  });

  it('follows the prompt that is chosen after a question that read all posts without a click', () => {
    const from = { question: 'Old?', columns: [], language: null, languageName: 'English', instructions: { reader: 'r', reconciler: 'w' }, models: { reader: 'a', reconciler: 'b' }, partChars: 40000, commentSet: 'cms_2', onlyCommented: false };
    const of = data({ commentSets: sets, prompts: [reaction], from });
    const chosen = filledWith(startingState(of), stateOf(reaction.values, of, { prompt: 'reaction' }));
    expect(bodyOf(chosen, of).comments).toEqual({ set: 'cms_2', onlyPosts: true });
  });

  it('is taken along when asking again, and says so when the set is gone', () => {
    const from = { question: 'Old?', columns: [], language: null, languageName: 'English', instructions: { reader: 'r', reconciler: 'w' }, models: { reader: 'a', reconciler: 'b' }, partChars: 40000, commentSet: 'cms_1', onlyCommented: true };
    expect(bodyOf(startingState(data({ commentSets: sets, from })), data({ commentSets: sets })).comments).toEqual({ set: 'cms_1', onlyPosts: true });
    expect(words(form(data({ from })))).toContain('The earlier question read comments that have been deleted, and only the posts that had them.');
    expect(words(form(data({ from: { ...from, onlyCommented: false } })))).not.toContain('only the posts that had them');
  });

  it('says of a selection made for an earlier question that its comments are of the other selection, not that they are deleted (#149)', () => {
    const from = { question: 'Old?', columns: [], language: null, languageName: 'English', instructions: { reader: 'r', reconciler: 'w' }, models: { reader: 'a', reconciler: 'b' }, partChars: 40000, analysis: 'ana_1', commentSet: 'cms_other', onlyCommented: true };
    const text = words(form(data({ from })));
    expect(text).toContain('The earlier question also read comments, and only the posts that had them. They were fetched for the other selection.');
    expect(text).toContain('No comments have been fetched for this selection.');
    expect(text).not.toContain('deleted');
  });

  it('tells the scope check only where that leaves posts out (#68)', () => {
    const told = (patch: object, kept?: number) =>
      renderToStaticMarkup(<QuestionForm selectionId="sel_1" data={d} fromId={null} kept={kept} initial={withPrompt(patch)} onAsk={async () => {}} />).includes('data-only-commented="true"');
    expect(told({}, 1015)).toBe(true);
    expect(told({ onlyPosts: false }, 1015)).toBe(false);
    expect(told({ comments: undefined }, 1015)).toBe(false);
    // Every post has comments: all are read.
    expect(told({}, 4)).toBe(false);
  });
});

describe('what an analysis says of how many posts were read, where only those with comments were', () => {
  const comments = { setId: 'cms_1', fetchedAt: '2026-01-02T10:00:00.000Z', way: 'newest' as const, share: null, posts: 'all' as const, perPost: 100, total: 5000, chosen: 74, read: 74, postsWithComments: 3, withoutWords: 0, exist: 74, existOpen: false, deleted: false, onlyOf: 1015 };
  const a = (patch: object = {}) =>
    ({ posts: 3, postsRead: 3, findings: 2, postsWithFindings: 2, status: 'finished', answer: null, comments, ...patch }) as unknown as AnalysisView;

  it('never calls them all the posts of the selection', () => {
    expect(countSentence(a())).toContain('All 3 posts with fetched comments were read, of 1,015 the selection kept.');
    const one = a({ posts: 1, postsRead: 1, postsWithFindings: 1 });
    expect(countSentence(one)).toContain('The 1 post with fetched comments was read, of 1,015 the selection kept. It gave findings,');
    expect(countSentence(a({ comments: { ...comments, onlyOf: undefined } }))).toContain('All 3 posts the selection kept were read.');
    // With the cited posts only, the line above says which they are chosen from.
    const only = { kind: 'analysis', id: 'ana_0', name: 'Q', posts: 8, deleted: false };
    expect(countSentence(a({ only }))).toContain('All 3 cited posts with fetched comments were read.');
  });

  it('says it too while not all are read', () => {
    const text = countSentence(a({ postsRead: 1, status: 'incomplete', findings: 0, postsWithFindings: 0 }));
    expect(text).toContain('1 post that was read');
    expect(text).toContain('Asked of only the 3 posts with fetched comments, of 1,015 the selection kept.');
    // Under the line about the cited posts it would be said twice, and not of the selection.
    const only = { kind: 'analysis', id: 'ana_0', name: 'Q', posts: 8, deleted: false };
    expect(countSentence(a({ only, postsRead: 1, status: 'incomplete' }))).not.toContain('Asked of');
  });

  // A post whose comments were read in part has findings and doesn't count as read.
  it('never sets the posts that gave findings against those read in full', () => {
    const cut = (patch: object) => countSentence(a({ status: 'incomplete', ...patch }));
    expect(cut({ postsRead: 0, postsWithFindings: 1 })).toContain('1 of the 3 posts gave findings, in their own text or in a comment (2 findings); none was read in full.');
    expect(cut({ postsRead: 1, postsWithFindings: 2 })).toContain('2 of the 3 posts gave findings, in their own text or in a comment (2 findings); 1 was read in full.');
    expect(cut({ posts: 1, postsRead: 0, postsWithFindings: 1 })).toContain('The 1 post gave findings, in its own text or in a comment (2 findings); it wasn’t read in full.');
  });

  it('says in the line above the cited posts that only some of them were asked', () => {
    expect(onlyPostsWords(8, 8)).toBe('Asked of only those with fetched comments among the 8 posts ');
    expect(onlyPostsWords(8)).toBe('Asked of only 8 posts, those ');
  });

  it('says it in the list of questions', () => {
    const row = (patch: object) =>
      words(renderToStaticMarkup(<QuestionRows questions={[{ ...a(), id: 'ana_1', question: 'Q', createdAt: '2026-01-02T10:00:00.000Z', madeFrom: null, ...patch } as never]} />));
    expect(row({ onlyCommented: 1015 })).toContain('Only posts with fetched comments, of 1,015');
    expect(row({})).not.toContain('Only the posts');
    expect(row({ onlyCommented: 8, only: { kind: 'analysis', id: 'ana_0', name: 'Earlier', posts: 8, deleted: false } })).toContain('Only posts with fetched comments among those cited by');
  });
});
