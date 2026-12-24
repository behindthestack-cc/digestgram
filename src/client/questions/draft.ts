// What the form of a question holds while it is filled in: how it starts, what it sends and how it
// is kept over a reload until the question is started.

import { columnOf, newColumn, type ColumnDraft } from './ColumnEditor';
import { columnProblems } from '../../shared/columnCheck';
import { MAX_PART_CHARS, type QuestionBody, type QuestionFormData } from '../../shared/questionForm';
import type { Column } from '../../shared/questions';

/** The models a question asks, each with its instructions. The reconciler joins the readers (#106). */
export type Role = 'reader';

export interface FormState {
  question: string;
  columns: ColumnDraft[];
  /** '' follows the project; `auto` or a code otherwise. */
  language: string;
  instructions: Record<Role, string>;
  models: Record<Role, string>;
  /** As typed. */
  partChars: string;
}

export const draftsOf = (columns: Column[]): ColumnDraft[] =>
  columns.map((c) =>
    newColumn({ name: c.name, description: c.description, type: c.type, values: c.values.filter((v) => v !== 'unclear').join('\n') }),
  );

/** The form as it starts: from the analysis it was opened from, or empty with the defaults. */
export function startingState({ defaults, from }: QuestionFormData): FormState {
  return {
    question: from?.question ?? '',
    columns: draftsOf(from?.columns ?? []),
    language: from?.language ?? '',
    instructions: { ...(from?.instructions ?? defaults.instructions) },
    models: { ...(from?.models ?? defaults.models) },
    partChars: String(from?.partChars ?? defaults.partChars),
  };
}

/** Why the typed part size can't be sent; null when it can. */
export function partCharsProblem(typed: string): string | null {
  const n = Number(typed);
  return /^\s*\d+\s*$/.test(typed) && n >= 1 && n <= MAX_PART_CHARS
    ? null
    : `The part size is a whole number between 1 and ${MAX_PART_CHARS.toLocaleString('en-US')} characters.`;
}

/** Which of the values under “More” differ from the defaults, in words. */
export function changedUnderMore(state: FormState, { defaults }: QuestionFormData): string[] {
  const changed: string[] = [];
  if (state.instructions.reader !== defaults.instructions.reader) changed.push('readers’ instructions');
  if (state.models.reader !== defaults.models.reader) changed.push('readers’ model');
  if (state.partChars.trim() !== String(defaults.partChars)) changed.push('part size');
  return changed;
}

/** What is sent: only what differs from the defaults, besides the question and the columns. */
export function bodyOf(state: FormState, { defaults }: QuestionFormData): QuestionBody {
  return {
    question: state.question,
    columns: state.columns.map(columnOf),
    ...(state.language ? { language: state.language } : {}),
    ...(state.instructions.reader !== defaults.instructions.reader ? { instructions: { reader: state.instructions.reader } } : {}),
    ...(state.models.reader !== defaults.models.reader ? { models: { reader: state.models.reader } } : {}),
    ...(state.partChars.trim() !== String(defaults.partChars) ? { partChars: Number(state.partChars) } : {}),
  };
}

/** The same for an estimate, without what would be refused: a half-typed column or number still gets one. */
export function estimateBodyOf(state: FormState, data: QuestionFormData): QuestionBody {
  const body = bodyOf(state, data);
  const problems = columnProblems(body.columns);
  if (partCharsProblem(state.partChars)) delete body.partChars;
  if (!state.instructions.reader.trim()) delete body.instructions;
  return { ...body, columns: body.columns.filter((_, i) => !problems[i]) };
}

const keyOf = (selectionId: string, from: string | null) => `question-draft:${selectionId}:${from ?? ''}`;

const isDraft = (d: unknown): d is FormState => {
  const s = d as FormState | null;
  return (
    !!s &&
    typeof s.question === 'string' &&
    Array.isArray(s.columns) &&
    typeof s.language === 'string' &&
    typeof s.instructions?.reader === 'string' &&
    typeof s.models?.reader === 'string' &&
    typeof s.partChars === 'string'
  );
};

/** Storage can be refused or full: the form works without it. */
export function loadDraft(selectionId: string, from: string | null): FormState | null {
  try {
    const stored: unknown = JSON.parse(window.sessionStorage.getItem(keyOf(selectionId, from)) ?? 'null');
    return isDraft(stored) ? { ...stored, columns: stored.columns.map((c) => newColumn(c)) } : null;
  } catch {
    return null;
  }
}

export function saveDraft(selectionId: string, from: string | null, state: FormState | null): void {
  try {
    if (state) window.sessionStorage.setItem(keyOf(selectionId, from), JSON.stringify(state));
    else window.sessionStorage.removeItem(keyOf(selectionId, from));
  } catch {
    /* no draft then */
  }
}
