import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { QuestionForm } from '../src/client/questions/QuestionForm.js';
import { AnalysisBody } from '../src/client/questions/AnalysisBody.js';
import { QuestionRows } from '../src/client/questions/QuestionList.js';
import { PromptList } from '../src/client/prompts/PromptList.js';
import { PromptDetail } from '../src/client/prompts/PromptDetail.js';
import { bodyOf, filledWith, sameAsked, startingState, stateOf, trialKey, withoutMissingPrompt } from '../src/client/questions/draft.js';
import type { QuestionFormData } from '../src/shared/questionForm.js';
import type { PromptEntry, PromptPage } from '../src/shared/prompts.js';
import type { AnalysisView } from '../src/shared/questions.js';

/** What the pages show about saved and supplied prompts (#111). */

const defaults: QuestionFormData['defaults'] = {
  instructions: { reader: 'Note what they say.', reconciler: 'Write the answer.' },
  fixed: { reader: 'JSON.', reconciler: { group: 'g', names: 'n', merge: 'm', check: 'c', write: 'w' } },
  models: { reader: 'test/reader', reconciler: 'test/reconciler' },
  partChars: 40000,
  projectLanguage: 'auto',
};

const entry = (patch: Partial<PromptEntry>): PromptEntry => ({
  id: 'positions',
  kind: 'supplied',
  name: 'Who holds which position',
  description: 'Who stands where.',
  wording: 1,
  changedAt: null,
  values: { question: 'Who holds which position?', columns: [{ name: 'who', description: 'Whose.', type: 'text', values: [] }], instructions: { reader: 'Positions.' } },
  copiedFrom: null,
  ...patch,
});
const saved = entry({ id: 'prm_1', kind: 'saved', name: 'Мои позиции', description: null, wording: null, changedAt: '2026-12-01T10:00:00.000Z' });
const data: QuestionFormData = { defaults, from: null, prompts: [entry({}), saved] };

describe('the choice at the top of the form', () => {
  const form = (initial = startingState(data)) =>
    renderToStaticMarkup(<QuestionForm selectionId="s" data={data} fromId={null} initial={initial} onAsk={async () => {}} />);

  it('offers the supplied prompts first, and the saved ones', () => {
    const page = form();
    const at = (t: string) => page.indexOf(t);
    expect(at('Start from')).toBeGreaterThan(-1);
    expect(at('Who holds which position')).toBeLessThan(at('Your question'));
    expect(page).toContain('Who stands where.');
    expect(page).toContain('Мои позиции');
    expect(page).not.toContain('changed:');
  });

  it('fills the form, and says when it was changed', () => {
    const state = stateOf(data.prompts![0]!.values, data, { prompt: 'positions' });
    expect(bodyOf(state, data)).toMatchObject({ question: 'Who holds which position?', instructions: { reader: 'Positions.' }, basedOn: { prompt: 'positions' } });
    // The prompt's own instructions aren't a change of the user's.
    expect(form(state)).not.toContain('changed:');
    expect(form(state)).not.toContain('Changed from');
    // The supplied question is English, so “auto” means the posts' language.
    expect(form(state)).toContain('The language most posts are written in');
    expect(form({ ...state, question: 'Mine?' })).toContain('Changed from “');
    expect(sameAsked(state, { ...state, basedOn: undefined }, data)).toBe(true);
    expect(sameAsked(state, { ...state, partChars: '1' }, data)).toBe(false);
  });
});

describe('a prompt and a trial (#110)', () => {
  it('keeps the trial of the question before, as one of an earlier question', () => {
    const typed = { ...startingState(data), question: 'Mine?', draw: '7' };
    const tried = { ...typed, trial: { id: 't', runId: 'r', asked: trialKey(typed) } };
    const next = filledWith(tried, stateOf(data.prompts![0]!.values, data, { prompt: 'positions' }));
    expect(next).toMatchObject({ question: 'Who holds which position?', draw: '7', trial: tried.trial, basedOn: { prompt: 'positions' } });
    expect(next.trial!.asked).not.toBe(trialKey(next));
  });

  it('asks for no number of a draw where a prompt is changed', () => {
    const page: PromptPage = { prompt: saved, differences: [], uses: [], defaults };
    expect(renderToStaticMarkup(<PromptDetail page={page} onChanged={() => {}} onDeleted={() => {}} />)).not.toContain('Number of the draw');
  });
});

describe('a prompt that isn’t there any more, or holds what the app no longer offers', () => {
  it('leaves everything typed in the form, as a question of its own', () => {
    const typed = { ...stateOf(saved.values, data, { prompt: 'prm_1' }), question: 'Mine?' };
    expect(withoutMissingPrompt(typed, data.prompts!)).toEqual(typed);
    expect(withoutMissingPrompt(typed, [entry({})])).toEqual({ ...typed, basedOn: undefined });
    const again = { ...typed, basedOn: { analysis: 'a' } };
    expect(withoutMissingPrompt(again, [])).toEqual(again);
  });

  it('goes by the project where its language is none of the list', () => {
    expect(stateOf({ ...saved.values, language: 'xx' }, data).language).toBe('');
    expect(stateOf({ ...saved.values, language: 'auto' }, data).language).toBe('auto');
  });
});

describe('the form opened from a result of a prompt', () => {
  it('doesn’t call the prompt’s own instructions a change', () => {
    const from: QuestionFormData = {
      ...data,
      from: {
        question: 'Who holds which position?',
        columns: [],
        language: null,
        languageName: 'English',
        instructions: { reader: 'Positions.', reconciler: 'Write the answer.' },
        models: defaults.models,
        partChars: defaults.partChars,
        prompt: { id: 'positions', name: 'Who holds which position', wording: 1, changedAt: null, changed: false },
      },
    };
    const page = renderToStaticMarkup(<QuestionForm selectionId="s" data={from} fromId="a" initial={{ ...startingState(from), basedOn: { analysis: 'a' } }} onAsk={async () => {}} />);
    expect(page).not.toContain('changed:');
    expect(page).toContain('This starts from a question asked from');
  });
});

describe('a result', () => {
  const analysis = {
    id: 'a', selectionId: 's', runId: null, createdAt: '2026-12-01T10:00:00.000Z', status: 'finished', question: 'Q?', posts: 1, postsRead: 1,
    findings: 0, unverified: 0, corrected: 0, postsWithFindings: 0, projectId: 'p', projectName: 'P', collectionId: 'c', selectionName: null,
    columns: [], language: 'English', reader: 'r', parts: [], reconciler: 'w', answer: null, costUsd: 0, reading: null,
    madeFrom: null, origins: undefined, excluded: 0, excludedSince: 0,
    prompt: { id: 'positions', name: 'Who holds which position', wording: 1, changedAt: null, changed: true },
  } as AnalysisView;

  it('names its prompt and wording on its page and in lists', () => {
    const page = renderToStaticMarkup(<AnalysisBody analysis={analysis} findings={[]} />);
    expect(page).toContain('Who holds which position</bdi>, wording 1 · changed before asking');
    expect(page).toContain('Save as a prompt');
    expect(renderToStaticMarkup(<QuestionRows questions={[analysis]} />)).toContain('Who holds which position');
  });
});

describe('the pages of prompts', () => {
  it('lists the saved ones and the supplied ones', () => {
    const list = renderToStaticMarkup(<PromptList prompts={[{ ...entry({}), uses: 0 }, { ...saved, uses: 2 }]} />);
    expect(list).toContain('used in 2 results');
    expect(list.indexOf('Мои позиции')).toBeLessThan(list.indexOf('Who holds which position'));
  });

  it('shows what a copy changed, that the original was improved, and offers the way back', () => {
    const page: PromptPage = {
      prompt: { ...saved, copiedFrom: { id: 'positions', name: 'Who holds which position', wording: 1, improved: true } },
      differences: [{ key: 'columns', original: [{ name: 'who', description: '', type: 'list', values: ['a', 'unclear'] }], yours: [] }],
      uses: [],
      defaults,
    };
    const html = renderToStaticMarkup(<PromptDetail page={page} onChanged={() => {}} onDeleted={() => {}} />);
    expect(html).toContain('was improved since you copied it');
    expect(html).toContain('who (a)');
    expect(html).toContain('Back to the original');
    expect(html).toContain('Save changes');
    // The question is still the supplied one, so “auto” is the posts' language here too.
    expect(html).toContain('<option value="auto">The language most posts are written in</option>');
  });

  it('only shows a supplied one, with a way to copy it', () => {
    const html = renderToStaticMarkup(<PromptDetail page={{ prompt: entry({}), differences: [], uses: [], defaults }} onChanged={() => {}} onDeleted={() => {}} />);
    expect(html).toContain('Make a copy to change');
    expect(html).not.toContain('Save changes');
    expect(html).not.toContain('>Delete<');
  });
});
