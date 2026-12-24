import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { QuestionForm } from '../src/client/questions/QuestionForm.js';
import { EstimateStart } from '../src/client/questions/EstimateStart.js';
import { bodyOf, filledWith, sameAsked, startingState, stateOf, trialKey } from '../src/client/questions/draft.js';
import type { QuestionEstimate, QuestionFormData } from '../src/shared/questionForm.js';

/** Asking with the comments (#125): the form and its estimate. */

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

  const reaction = { id: 'reaction', kind: 'supplied' as const, name: 'Reaction in the comments', description: 'd.', wording: 1, needsComments: true as const, changedAt: null, copiedFrom: null, values: { question: 'How do they react?', columns: [] } };

  it('says that the side will be missing for a set without judgements, and links to where Jev is asked', () => {
    const judged = [{ ...sets[0]!, judgeable: 40, unjudged: 4 }];
    expect(words(form(data({ commentSets: judged }), { comments: 'cms_2' }))).not.toContain('side will be missing');
    const without = [{ ...sets[0]!, judgeable: 40, unjudged: 5 }];
    const html = form(data({ commentSets: without }), { comments: 'cms_2' });
    expect(words(html)).toContain('Jev hasn’t judged 5 of 40 comments against their posts, so their side will be missing.');
    expect(html).toContain('href="#/comments/cms_2"');
    // Not chosen, nothing is said of it.
    expect(words(form(data({ commentSets: without })))).not.toContain('side will be missing');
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
  });
});
