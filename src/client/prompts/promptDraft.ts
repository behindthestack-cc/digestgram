// What was typed into a saved prompt's form and not saved, kept for the tab: leaving the page or
// copying the prompt doesn't lose it.

import { newColumn } from '../questions/ColumnEditor';
import { sameAsked, stateOf, type FormState } from '../questions/draft';
import type { PromptEntry } from '../../shared/prompts';
import type { QuestionFormData } from '../../shared/questionForm';

export interface PromptDraft {
  name: string;
  state: FormState;
}

const keyOf = (id: string) => `prompt-draft:${id}`;

/** Whether what is typed differs from what is saved. */
export const differsFromSaved = (prompt: PromptEntry, { name, state }: PromptDraft, data: QuestionFormData): boolean =>
  name !== prompt.name || !sameAsked(state, stateOf(prompt.values, data), data);

/** Storage can be refused or full: the form works without it. */
export function loadPromptDraft(prompt: PromptEntry, data: QuestionFormData): PromptDraft | null {
  try {
    const stored = JSON.parse(window.sessionStorage.getItem(keyOf(prompt.id)) ?? 'null') as (PromptDraft & { changedAt: string | null }) | null;
    // One saved or changed elsewhere since then isn't the one that was being edited.
    if (!stored || stored.changedAt !== prompt.changedAt || typeof stored.name !== 'string' || !Array.isArray(stored.state?.columns)) return null;
    return { name: stored.name, state: { ...stateOf(prompt.values, data), ...stored.state, columns: stored.state.columns.map((c) => newColumn(c)) } };
  } catch {
    return null;
  }
}

/** Keeps it while it differs from what is saved, and forgets it once it doesn't. */
export function savePromptDraft(prompt: PromptEntry, draft: PromptDraft, data: QuestionFormData): void {
  if (!differsFromSaved(prompt, draft, data)) return forgetPromptDraft(prompt.id);
  try {
    window.sessionStorage.setItem(keyOf(prompt.id), JSON.stringify({ ...draft, changedAt: prompt.changedAt }));
  } catch {
    /* no draft then */
  }
}

export function forgetPromptDraft(id: string): void {
  try {
    window.sessionStorage.removeItem(keyOf(id));
  } catch {
    /* no draft then */
  }
}
