import { afterEach, describe, expect, it, vi } from 'vitest';
import { askedDraft, formOfTrial, saveDraft, startingState, MADE } from '../src/client/questions/draft.js';
import { criteriaWith } from '../src/client/scopeCheck/suggested.js';
import { codeCriteria } from '../src/server/scopeCheck/criteria.js';
import { narrowerSaves } from '../src/shared/wayOut.js';
import type { QuestionFormData } from '../src/shared/questionForm.js';

/** What the forms opened from a way out hold (#149): the drafts of the browser, and criteria made without a model. */

const data: QuestionFormData = {
  defaults: {
    instructions: { reader: 'Read.', reconciler: 'Write.' },
    fixed: { reader: 'JSON.', reconciler: { group: 'g', names: 'n', merge: 'm', check: 'c', write: 'w' } },
    models: { reader: 'test/reader', reconciler: 'test/reconciler' },
    partChars: 40000,
    projectLanguage: 'en',
  },
  from: null,
};

function storage() {
  const store = new Map<string, string>();
  vi.stubGlobal('window', {
    sessionStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      key: (i: number) => [...store.keys()][i] ?? null,
      get length() {
        return store.size;
      },
    },
  });
}
afterEach(() => vi.unstubAllGlobals());

describe('the language and models a new selection remembers', () => {
  const form = (question: string, language: string) => ({ ...startingState(data), question, language, models: { reader: 'test/other', reconciler: 'test/reconciler' } });

  it('are those of the form that holds the check’s question', () => {
    storage();
    saveDraft('sel_1', null, form('Who speaks? ', 'de'), data);
    expect(askedDraft('sel_1', 'Who speaks?')).toEqual({ language: 'de', models: { reader: 'test/other' } });
    expect(askedDraft('sel_2', 'Who speaks?')).toEqual({});
  });

  it('are those of a form opened from an earlier analysis, and never those of another question', () => {
    storage();
    saveDraft('sel_1', null, form('What does it cost?', 'fr'), data);
    expect(askedDraft('sel_1', 'Who speaks?')).toEqual({});
    saveDraft('sel_1', 'ana_1', form('Who speaks?', 'de'), data);
    expect(askedDraft('sel_1', 'Who speaks?')).toEqual({ language: 'de', models: { reader: 'test/other' } });
  });
});

it('a trial of the same question leads back to the form it was made in', () => {
  storage();
  saveDraft('sel_2', MADE, { ...startingState(data), question: 'Who?', trial: { id: 'tri_1', runId: 'run_1', asked: '' } }, data);
  expect(formOfTrial('sel_2', 'run_1')).toBe('#/selection/sel_2/ask?made=1');
});

describe('the criteria a model suggests', () => {
  const filled = { topicStatement: 'harbour life', coverage: ['walls', 'Who speaks?'], filterRules: [] };
  const suggestion = { criteria: { topicStatement: 'harbour life', coverage: ['walls', 'who speaks about the wall'], filterRules: [] }, added: ['who speaks about the wall'] };

  it('take the place of those the form was filled with', () => {
    expect(criteriaWith(filled, filled, suggestion)).toEqual(suggestion.criteria);
  });
  it('are added to those the user has changed meanwhile, without losing a line', () => {
    const mine = { ...filled, topicStatement: 'the harbour in winter', coverage: ['walls', 'ferries'] };
    expect(criteriaWith(mine, filled, suggestion)).toEqual({ ...mine, coverage: ['walls', 'ferries', 'who speaks about the wall'] });
    const has = { ...mine, coverage: ['who speaks about the wall'] };
    expect(criteriaWith(has, filled, suggestion).coverage).toEqual(['who speaks about the wall']);
  });
});

describe('criteria made without a model', () => {
  const old = { topicStatement: 'harbour life', coverage: ['walls'], filterRules: ['Drop posts that sell something.'] };
  it('are the old ones and the question as one more line', () => {
    expect(codeCriteria('wider', old, ' Who speaks? ')).toEqual({ criteria: { ...old, coverage: ['walls', 'Who speaks?'] }, added: ['Who speaks?'] });
  });
  it('have the question as their topic where the old ones have none, because the form needs one', () => {
    expect(codeCriteria('wider', { topicStatement: ' ', coverage: [], filterRules: [] }, 'Who speaks?').criteria).toEqual({ topicStatement: 'Who speaks?', coverage: [], filterRules: [] });
  });
  it('hold the question also where no line is free, however long the topic is', () => {
    const full = { ...old, topicStatement: 'x'.repeat(4000), coverage: Array.from({ length: 50 }, (_, i) => `line ${i}`) };
    const { criteria } = codeCriteria('wider', full, 'Who speaks?');
    expect(criteria.coverage).toEqual(full.coverage);
    expect(criteria.topicStatement).toHaveLength(4000);
    expect(criteria.topicStatement.endsWith('Also: Who speaks?')).toBe(true);
  });
});

it('a narrower selection costs less only when its own posts, which are read too, are counted', () => {
  // 1.00 for the whole selection; up to 9 % of it is read either way.
  expect(narrowerSaves({ analysisUsd: 1, jevUsd: 0.9, posts: 1000, high: 90 })).toBe(true);
  expect(narrowerSaves({ analysisUsd: 1, jevUsd: 0.92, posts: 1000, high: 90 })).toBe(false);
  expect(narrowerSaves({ analysisUsd: null, jevUsd: 0.1, posts: 1000, high: 90 })).toBe(false);
  expect(narrowerSaves({ analysisUsd: 1, jevUsd: null, posts: 1000, high: 90 })).toBe(false);
});
