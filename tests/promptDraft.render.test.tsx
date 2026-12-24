import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { PromptEditor } from '../src/client/prompts/PromptEditor.js';
import { forgetPromptDraft, loadPromptDraft, savePromptDraft } from '../src/client/prompts/promptDraft.js';
import { QuestionForm } from '../src/client/questions/QuestionForm.js';
import { startingState, stateOf } from '../src/client/questions/draft.js';
import type { PromptEntry, PromptPage } from '../src/shared/prompts.js';
import type { QuestionFormData } from '../src/shared/questionForm.js';

/** A prompt's unsaved changes, and the columns of a supplied prompt (#116). */

const defaults: PromptPage['defaults'] = {
  instructions: { reader: 'Read.', reconciler: 'Write.' },
  fixed: { reader: 'JSON.', reconciler: { answer: 'a', group: 'g', names: 'n', merge: 'm', check: 'c', write: 'w' } },
  models: { reader: 'test/reader', reconciler: 'test/reconciler' },
  partChars: 40000,
  projectLanguage: 'en',
};
const prompt = (patch: Partial<PromptEntry>): PromptEntry => ({
  id: 'prm_1', kind: 'saved', name: 'Mine', description: null, wording: null, changedAt: '2026-12-01T10:00:00.000Z',
  values: { question: 'Who is for it?', columns: [{ name: 'side', description: 'Which.', type: 'text', values: [] }] }, copiedFrom: null, ...patch,
});
const page: PromptPage = { prompt: prompt({}), differences: [], uses: [], defaults };
const data: QuestionFormData = { defaults, from: null };

function storage() {
  const store = new Map<string, string>();
  vi.stubGlobal('window', { sessionStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) } });
  return store;
}

describe('a prompt’s unsaved changes', () => {
  it('are kept for the tab, until they are dropped or the prompt changes elsewhere', () => {
    storage();
    const state = { ...stateOf(page.prompt.values, data), question: 'Who is against it?' };
    savePromptDraft(page.prompt, { name: 'Mine 2', state }, data);
    expect(loadPromptDraft(page.prompt, data)).toMatchObject({ name: 'Mine 2', state: { question: 'Who is against it?' } });
    expect(loadPromptDraft(prompt({ changedAt: '2026-12-02T10:00:00.000Z' }), data)).toBeNull();
    forgetPromptDraft(page.prompt.id);
    expect(loadPromptDraft(page.prompt, data)).toBeNull();
    vi.unstubAllGlobals();
  });

  it('are kept only where something differs from what is saved', () => {
    const store = storage();
    savePromptDraft(page.prompt, { name: page.prompt.name, state: stateOf(page.prompt.values, data) }, data);
    expect(store.size).toBe(0);
    vi.unstubAllGlobals();
  });

  it('are said on the page, with a way to drop them', () => {
    const editor = (initial?: Parameters<typeof PromptEditor>[0]['initial']) => renderToStaticMarkup(<PromptEditor page={page} onSaved={() => {}} initial={initial} />);
    expect(editor()).not.toContain('not saved yet');
    const changed = editor({ name: 'Mine', state: { ...stateOf(page.prompt.values, data), question: 'Other?' } });
    expect(changed).toContain('Your changes are not saved yet');
    expect(changed).toContain('Drop them');
    expect(changed).toContain('Other?');
  });
});

describe('the columns of a supplied prompt in the form', () => {
  const supplied = prompt({ id: 'positions', kind: 'supplied', name: 'Positions', wording: 1, changedAt: null });
  const form = (initial = stateOf(supplied.values, data, { prompt: 'positions' })) =>
    renderToStaticMarkup(<QuestionForm selectionId="s" data={{ ...data, prompts: [supplied] }} fromId={null} initial={initial} onAsk={async () => {}} />);

  it('are folded, with their names, until somebody wants to change them', () => {
    const page = form();
    expect(page).toMatch(/<details[^>]*data-columns[^>]*>/);
    expect(page).not.toMatch(/<details[^>]*data-columns[^>]*open/);
    expect(page).toContain('1 column: side');
  });

  it('are open once they differ from the prompt’s', () => {
    const state = stateOf(supplied.values, data, { prompt: 'positions' });
    state.columns[0]!.name = 'camp';
    expect(form(state)).toMatch(/<details[^>]*data-columns[^>]*open/);
  });

  it('are not folded without a supplied prompt', () => {
    expect(form(startingState(data))).not.toContain('data-columns');
  });
});

describe('what is said beside the columns', () => {
  const form = (columns: { name: string; description: string; type: 'text' | 'list'; values: string[] }[]) =>
    renderToStaticMarkup(
      <QuestionForm selectionId="s" data={data} fromId={null} initial={stateOf({ question: 'Q?', columns }, data)} onAsk={async () => {}} />,
    );
  const list = { name: 'side', description: '', type: 'list' as const, values: ['for', 'unclear'] };

  it('says once that the values of a list stay as typed in every language of the answer', () => {
    const page = form([list, { ...list, name: 'other' }]);
    expect(page.split('whatever the language of the answer').length - 1).toBe(1);
    expect(form([{ ...list, type: 'text', values: [] }])).not.toContain('whatever the language of the answer');
  });

  it('says of a free text column that asks for “unclear” that it shows as empty', () => {
    const text = { name: 'who', description: 'Who, or unclear if the post does not say.', type: 'text' as const, values: [] };
    expect(form([text])).toContain('shows “unclear” as empty');
    expect(form([{ ...text, description: 'Who says it.' }])).not.toContain('as empty');
  });
});
