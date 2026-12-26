import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { QuestionForm } from '../src/client/questions/QuestionForm.js';
import { TrialButtons, TrialResult } from '../src/client/questions/Trial.js';
import { bodyOf, drawProblem, formOfTrial, loadDraft, saveDraft, startingState, trialKey } from '../src/client/questions/draft.js';
import type { QuestionFormData } from '../src/shared/questionForm.js';
import type { TrialView } from '../src/shared/trials.js';

/** The trial of a question on the page (#110). */

const data: QuestionFormData = {
  defaults: {
    instructions: { reader: 'Note what they say.', reconciler: 'Write the answer.' },
    fixed: { reader: 'JSON.', reconciler: { group: 'g', names: 'n', merge: 'm', check: 'c', write: 'w' } },
    models: { reader: 'test/reader', reconciler: 'test/reconciler' },
    partChars: 40000,
    projectLanguage: 'en',
  },
  from: null,
};

const trial = (patch: Partial<TrialView> = {}): TrialView => ({
  id: 'try_1',
  runId: 'run_1',
  status: 'done',
  error: null,
  draw: 5,
  others: 6,
  selectionPosts: 70,
  posts: 20,
  postsRead: 20,
  postsWithFindings: 19,
  columns: [],
  findings: [
    {
      id: 1,
      number: 1,
      part: 1,
      excluded: false,
    excludedReason: null,
      channelId: '1',
      postId: 3,
      quote: 'دیوار بندر',
      readerQuote: null,
      quoteStart: 0,
      quoteEnd: 10,
      translation: 'the harbour wall',
      verified: true,
      reason: null,
      values: [],
      dayMarks: undefined,
      origins: undefined,
      channel: 'بندر',
      date: 1_700_000_000,
      url: 'https://t.me/x/1',
    },
  ],
  silent: [{ postId: 4, channelId: '2', channel: 'Гавань', date: 1_700_000_000, text: `Ничего про стену. ${'длинный '.repeat(80)}`, url: null }],
  unread: [],
  costUsd: 0.0012,
  ...patch,
});

const result = (t: TrialView, stale = false) => renderToStaticMarkup(<TrialResult trial={t} stale={stale} onCancel={() => {}} cancelling={false} />);
const buttons = (props: Partial<Parameters<typeof TrialButtons>[0]>) =>
  renderToStaticMarkup(
    <TrialButtons cost="about $0.002" posts={20} all={false} trial={null} draw="5" busy={false} onTry={() => {}} onOthers={() => {}} {...props} />,
  );

describe('the result of a trial', () => {
  it('shows the count, the rows and then the posts that gave nothing, with long ones folded', () => {
    const page = result(trial());
    const at = (text: string) => {
      const i = page.indexOf(text);
      expect(i, text).toBeGreaterThan(-1);
      return i;
    };
    const places = ['19 of the 20 posts read gave a finding', 'دیوار بندر', 'Posts that gave no finding', 'Ничего про стену'].map(at);
    expect(places).toEqual([...places].sort((a, b) => a - b));
    expect(page).toContain('<details');
    expect(page).toContain('Гавань');
    expect(page).not.toContain('earlier question');
  });

  it('says first which posts weren’t read, and doesn’t call them silent', () => {
    const page = result(trial({ postsRead: 12, postsWithFindings: 3, unread: [{ posts: 8, why: 'The model said no.' }] }));
    expect(page.indexOf('8 of 20 posts weren’t read')).toBeGreaterThan(-1);
    expect(page.indexOf('8 of 20 posts weren’t read')).toBeLessThan(page.indexOf('دیوار'));
    expect(page).toContain('3 of the 12 posts read gave findings');
  });

  it('says where the posts of a combined selection come from, with a finding or without (#162)', () => {
    const [finding] = trial().findings;
    const [silent] = trial().silent;
    const page = result(trial({ origins: ['Harbour <b>', 'بندر'], findings: [{ ...finding!, origins: [0, 1] }], silent: [{ ...silent!, origins: ['بندر'] }] }));
    expect(page).toContain('<bdi>Harbour &lt;b&gt;</bdi>, <bdi>بندر</bdi>');
    expect(page).toContain(' · from <bdi>بندر</bdi>');
    expect(result(trial())).not.toContain(' · from ');
  });

  it('marks a result of an earlier question', () => {
    expect(result(trial(), true)).toContain('earlier question');
  });

  it('says how far it got while it reads, and that it was cancelled', () => {
    expect(result(trial({ status: 'running', postsRead: 5, postsWithFindings: 2 }))).toContain('5 of 20 posts read so far');
    const cancelled = result(trial({ status: 'cancelled', postsRead: 5, postsWithFindings: 2, unread: [{ posts: 15, why: 'Cancelled.' }] }));
    expect(cancelled).toContain('2 of the 5 posts read gave findings');
  });
});

describe('the buttons of a trial', () => {
  it('offers a first trial with its cost and says that there is no written answer', () => {
    const page = buttons({});
    expect(page).toContain('Try it on 20 posts · about $0.002');
    expect(page).toContain('no written answer');
    // Said before the first trial; after it, the result speaks for itself.
    expect(buttons({ trial: trial() })).not.toContain('written answer');
  });

  it('offers the same posts and 20 others after one', () => {
    const page = buttons({ trial: trial() });
    expect(page).toContain('Try again on the same posts · about $0.002');
    expect(page).toContain('Try on 20 others');
    // Another number than the one of the result draws other posts, so it isn't “the same”.
    expect(buttons({ trial: trial(), draw: '9' })).not.toContain('same posts');
  });

  it('reads all of a small selection and says so once', () => {
    const page = buttons({ posts: 12, all: true });
    expect(page).toContain('Try it on all 12 posts');
    expect(page.match(/all 12 posts/g)).toHaveLength(1);
    expect(page).toContain('before you pay for the written answer');
    expect(buttons({ posts: 12, all: true, trial: trial({ selectionPosts: 12, posts: 12 }) })).not.toContain('others');
  });
});

describe('the number of the draw and the draft', () => {
  it('has a first number that is stored with the draft, and can be typed', () => {
    const state = startingState(data);
    expect(drawProblem(state.draw)).toBeNull();
    expect(drawProblem('x')).toContain('whole number');
    expect(bodyOf(state, data)).not.toHaveProperty('draw');
    const store = new Map<string, string>();
    vi.stubGlobal('window', { sessionStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) } });
    saveDraft('sel', null, { ...state, draw: '77', trial: { id: 'try_1', runId: 'run_1', asked: trialKey(state) } }, data);
    expect(loadDraft('sel', null, data)).toMatchObject({ draw: '77', trial: { id: 'try_1' } });
    vi.unstubAllGlobals();
  });

  it('finds the form that holds a trial from its run, also one started from an analysis', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('window', {
      sessionStorage: {
        get length() {
          return store.size;
        },
        key: (i: number) => [...store.keys()][i] ?? null,
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
      },
    });
    const state = startingState(data);
    saveDraft('sel', null, state, data);
    saveDraft('sel', 'ana_1', { ...state, trial: { id: 'try_1', runId: 'run_1', asked: '' } }, data);
    expect(formOfTrial('sel', 'run_1')).toBe('#/selection/sel/ask?from=ana_1');
    // Another trial has taken its place, or the form was sent: there is nothing to go back to.
    expect(formOfTrial('sel', 'run_0')).toBeNull();
    vi.unstubAllGlobals();
  });

  it('counts a result as earlier only when question, columns or readers’ instructions change', () => {
    const state = { ...startingState(data), question: 'Q?' };
    expect(trialKey({ ...state, question: 'Q? ', language: 'ru', draw: '1' })).toBe(trialKey(state));
    expect(trialKey({ ...state, question: 'Other?' })).not.toBe(trialKey(state));
    expect(trialKey({ ...state, instructions: { ...state.instructions, reader: 'Mine.' } })).not.toBe(trialKey(state));
  });

  it('puts the trial between the language and the start of the full run, and the number under “More”', () => {
    const page = renderToStaticMarkup(<QuestionForm selectionId="sel_1" data={data} fromId={null} onAsk={async () => {}} />);
    const at = (t: string) => page.indexOf(t);
    expect(at('Language of the answer')).toBeLessThan(at('Try it on'));
    expect(at('Try it on')).toBeLessThan(at('Ask · '));
    expect(at('Number of the draw')).toBeGreaterThan(at('More:'));
  });
});

describe('the warnings of a trial', () => {
  it('says that nothing was found, and what to try, without saying it twice', () => {
    const page = result(trial({ postsWithFindings: 0, findings: [] }));
    expect(page).toContain('The trial found nothing');
    expect(page.split('gave a finding').length - 1).toBe(1);
  });

  it('says that almost every post gave a finding', () => {
    const page = result(trial());
    expect(page).toContain('Almost every post gives a finding');
    expect(page).not.toContain('19 of the 20 posts gave findings');
  });

  it('says that many findings are unverified', () => {
    const one = trial().findings[0]!;
    const page = result(trial({ postsWithFindings: 5, findings: Array.from({ length: 10 }, (_, i) => ({ ...one, id: i + 1, number: i + 1, verified: i >= 6, reason: i < 6 ? ('not_in_post' as const) : null })) }));
    expect(page).toContain('Many findings are unverified');
  });
});
