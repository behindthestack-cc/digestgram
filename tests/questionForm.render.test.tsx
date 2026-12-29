import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppContext } from '../src/client/appState.js';
import { claudeModels } from './helpers/claudeModels.js';
import { QuestionForm } from '../src/client/questions/QuestionForm.js';
import { EstimateStart, costLabel, costWords, trialShown, type EstimateShown } from '../src/client/questions/EstimateStart.js';
import { bodyOf, estimateBodyOf, forgetDraft, loadDraft, partCharsProblem, saveDraft, startingState } from '../src/client/questions/draft.js';
import { SuggestColumns, withSuggested } from '../src/client/questions/SuggestColumns.js';
import { newColumn } from '../src/client/questions/ColumnEditor.js';
import type { QuestionFormData } from '../src/shared/questionForm.js';

/** What the form of a question shows and sends (#107). */

const data = (patch: Partial<QuestionFormData> = {}): QuestionFormData => ({
  defaults: {
    instructions: { reader: 'Note what they say.', reconciler: 'Write the answer.' },
    fixed: {
      reader: 'Answer with JSON only.',
      reconciler: { group: 'Group them.', names: 'Put spellings together.', merge: 'Compare the groups.', check: 'Check the groups.', write: 'Write from groups.' },
    },
    models: { reader: 'test/reader', reconciler: 'test/reconciler' },
    partChars: 40000,
    projectLanguage: 'ru',
  },
  from: null,
  ...patch,
});

const form = (d: QuestionFormData, initial = startingState(d)) =>
  renderToStaticMarkup(<QuestionForm selectionId="sel_1" data={d} fromId={null} initial={initial} onAsk={async () => {}} />);

describe('the form of a question', () => {
  it('shows everything on one page, in order, with the fixed part under the instructions', () => {
    const page = form(data());
    const at = (text: string) => {
      const i = page.indexOf(text);
      expect(i, text).toBeGreaterThan(-1);
      return i;
    };
    const order = ['Your question', 'Suggest columns', 'Columns (optional)', 'Language of the answer and the translations', 'Ask · working out the cost…', 'More: instructions, models, part size'];
    const places = order.map(at);
    expect(places).toEqual([...places].sort((a, b) => a - b));
    expect(at('Note what they say.')).toBeLessThan(at('Answer with JSON only.'));
    const fixed = ['Write the answer.', 'Group them.', 'Put spellings together.', 'Compare the groups.', 'Check the groups.', 'Write from groups.'].map(at);
    expect(fixed).toEqual([...fixed].sort((a, b) => a - b));
    expect(page).toContain('Russian (the project’s)');
    expect(page).not.toContain('changed:');
  });

  it('names a changed value while “More” is closed', () => {
    const d = data();
    const state = startingState(d);
    const page = form(d, { ...state, instructions: { ...state.instructions, reader: 'Mine.' }, models: { ...state.models, reconciler: 'test/mine' }, partChars: '100' });
    expect(page).toContain('changed: readers’ instructions, reconciler’s model, part size');
    expect(bodyOf({ ...state, instructions: { ...state.instructions, reconciler: 'Mine.' } }, d)).toMatchObject({ instructions: { reconciler: 'Mine.' } });
    expect(page).toContain('Back to the original');
  });

  it('starts from an analysis with all its values, and says when a language is gone', () => {
    const d = data({
      from: {
        question: 'Old question?',
        columns: [{ name: 'Side', description: '', type: 'list', values: ['for', 'unclear'] }],
        language: null,
        languageName: 'Klingon',
        instructions: { reader: 'Note what they say.', reconciler: 'Write the answer.' },
        models: { reader: 'test/gone', reconciler: 'test/reconciler' },
        partChars: 500,
      },
    });
    const state = startingState(d);
    expect(state.columns.map((c) => [c.name, c.values])).toEqual([['Side', 'for']]);
    const page = form(d, state);
    expect(page).toContain('Old question?');
    expect(page).toContain('Klingon');
    expect(page).toContain('changed: readers’ model, part size');
    expect(bodyOf(state, d)).toMatchObject({ models: { reader: 'test/gone' }, partChars: 500 });
  });

  it('sends only what differs from the defaults', () => {
    const d = data();
    expect(bodyOf({ ...startingState(d), question: 'Q?' }, d)).toEqual({ question: 'Q?', columns: [] });
  });

  it('still estimates while a column or the part size is half typed', () => {
    const d = data();
    const state = { ...startingState(d), columns: [newColumn(), newColumn({ name: 'Side' })], partChars: 'x' };
    expect(estimateBodyOf(state, d)).toEqual({ question: '', columns: [{ name: 'Side', description: '', type: 'text', values: [] }] });
    expect(partCharsProblem('0')).toContain('whole number');
    expect(partCharsProblem('1')).toBeNull();
  });

  it('says at the column what is wrong with it', () => {
    const d = data();
    const page = form(d, { ...startingState(d), columns: [newColumn({ name: 'Side' }), newColumn({ name: 'side' })] });
    expect(page).toContain('Two columns have the same name.');
  });

  it('adds suggested columns without doubling names', () => {
    const mine = [newColumn({ name: 'Side' })];
    const added = withSuggested(mine, [
      { name: 'side', description: '', type: 'text', values: [] },
      { name: 'Actor', description: '', type: 'text', values: [] },
    ]);
    expect(added.map((c) => c.name)).toEqual(['Side', 'Actor']);
  });
});

describe('the models of a question while the chat models are on the Claude subscription', () => {
  const d = data();
  const chosen = { ...startingState(d), models: { reader: 'test/mine', reconciler: 'test/reconciler' } };
  const shown = (on: boolean) =>
    renderToStaticMarkup(
      <AppContext.Provider value={{ status: null, loading: false, refresh: async () => {}, setStatus: () => {}, claude: claudeModels(on) }}>
        <QuestionForm selectionId="sel_1" data={d} fromId={null} initial={chosen} onAsk={async () => {}} />
      </AppContext.Provider>,
    );
  const locked = (page: string) => page.match(/<select[^>]*disabled=""/g)?.length ?? 0;

  it('keeps the saved names, can’t be changed, and says which Claude model is asked instead', () => {
    const page = shown(true);
    expect(page).toContain('Claude Haiku 4.5 is asked instead');
    expect(page).toContain('Claude Sonnet 5.5 is asked instead');
    expect(page).toContain('<option value="test/mine" selected="">');
    expect(locked(page)).toBe(2);
    expect(page).not.toContain('claude-subscription');
  });

  it('says nothing of it on OpenRouter', () => {
    const page = shown(false);
    expect(page).not.toContain('asked instead');
    expect(locked(page)).toBe(0);
  });
});

describe('the draft', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('comes back as it was, apart from defaults that changed meanwhile', () => {
    const kept = new Map<string, string>();
    vi.stubGlobal('window', {
      sessionStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) },
    });
    const d = data();
    const state = { ...startingState(d), question: 'Q?', columns: [newColumn({ name: 'Side' })], partChars: '12x' };
    state.instructions.reader = 'Mine.';
    saveDraft('sel_1', null, state, d);
    const later = data({ defaults: { ...d.defaults, models: { reader: 'test/new', reconciler: 'test/reconciler' } } });
    expect(loadDraft('sel_1', null, later)).toMatchObject({
      question: 'Q?',
      columns: [{ name: 'Side' }],
      instructions: { reader: 'Mine.', reconciler: 'Write the answer.' },
      models: { reader: 'test/new', reconciler: 'test/reconciler' },
      partChars: '12x',
    });
    // Another selection, or a form started from an analysis, has a draft of its own.
    expect(loadDraft('sel_2', null, d)).toBeNull();
    expect(loadDraft('sel_1', 'ana_1', d)).toBeNull();
    forgetDraft('sel_1', null);
    expect(loadDraft('sel_1', null, d)).toBeNull();
  });
});

describe('the estimate and the start', () => {
  const estimate = { posts: 1015, parts: 20, costUsd: 0.06, costHighUsd: 0.06, seconds: 120, unpriced: [], assumedFindings: 508, assumedFindingsHigh: 508, fromTrial: false };
  const show = (shown: EstimateShown) => renderToStaticMarkup(<EstimateStart shown={shown} busy={false} onStart={() => {}} />);

  it('says posts, parts, time and on the button the cost', () => {
    const page = show({ estimate, current: true, failed: null });
    expect(page).toContain('1,015 posts in 20 parts, then the written answer, about 2 minutes. The cost assumes about 508 findings.');
    expect(page).toContain('Ask · about $0.06');
  });

  it('says a range, the findings it assumes and that a trial made it closer', () => {
    const range = { ...estimate, costUsd: 0.05, costHighUsd: 0.18, assumedFindings: 710, assumedFindingsHigh: 3553 };
    const page = show({ estimate: range, current: true, failed: null });
    expect(page).toContain('The cost assumes 710 to 3,553 findings.');
    expect(page).toContain('Ask · $0.05 to $0.18');
    expect(page).not.toContain('trial');
    expect(show({ estimate: { ...range, fromTrial: true }, current: true, failed: null })).toContain('Your trial of this question made it closer.');
  });

  it('never shows the cost of an older input as the present one', () => {
    const page = show({ estimate, current: false, failed: null });
    expect(page).toContain('Ask · working out the cost…');
    expect(page).not.toContain('$0.06');
  });

  it('says that a price isn’t known, never nothing', () => {
    const page = show({ estimate: { ...estimate, costUsd: null, costHighUsd: null, unpriced: ['test/reader'] }, current: true, failed: null });
    expect(page).toContain('The price of test/reader isn’t known.');
    expect(page).toContain('Ask · price unknown');
    expect(page).not.toContain('$0');
  });

  it('says on the Claude subscription the tokens, and no price as unknown; a trial names its own', () => {
    const onClaude = { ...estimate, costUsd: 0, costHighUsd: 0, tokens: 151_234, tokensHigh: 151_234, trial: { posts: 20, costUsd: 0, costHighUsd: 0, tokens: 9_000, tokensHigh: 21_000 } };
    const shown = { estimate: onClaude, current: true, failed: null };
    const page = show(shown);
    expect(page).toContain('Ask · about 150,000 tokens on your Claude subscription');
    expect(page).not.toContain('isn’t known');
    expect(page).not.toContain('$');
    expect(costLabel(trialShown(shown))).toBe('about 9,000 to 21,000 tokens on your Claude subscription');
    expect(show({ ...shown, estimate: { ...onClaude, costUsd: 0.004, costHighUsd: 0.004 } })).toContain('Ask · under $0.01 · about 150,000 tokens on your Claude subscription');
    // Where one of the models is OpenRouter's and has no price, such as in a digest that is continued.
    expect(costWords(null, null, onClaude)).toBe('price unknown · about 150,000 tokens on your Claude subscription');
  });

  it('names no cent for suggested columns where they are asked on the Claude subscription', () => {
    const page = (subscription: boolean) => renderToStaticMarkup(<SuggestColumns selectionId="sel_1" question="Who?" subscription={subscription} columns={[]} onChange={() => {}} />);
    expect(page(false)).toContain('Usually for less than a cent. It sends your question and the selection’s criteria, no posts.');
    expect(page(true)).toContain('It uses your Claude subscription. It sends your question');
    expect(page(true)).not.toContain('cent.');
  });

  it('can still be started when the estimate failed', () => {
    const page = show({ estimate: null, current: false, failed: 'no answer' });
    expect(page).toContain('Ask · cost unknown');
    expect(page).not.toContain('disabled=""');
  });
});
