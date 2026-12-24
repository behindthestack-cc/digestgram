// What the form of a question holds while it is filled in: how it starts, what it sends and how it
// is kept over a reload until the question is started.

import { columnOf, newColumn, type ColumnDraft } from './ColumnEditor';
import { columnProblems } from '../../shared/columnCheck';
import { MAX_PART_CHARS, type ByRole, type QuestionBody, type QuestionFormData, type Role } from '../../shared/questionForm';
import type { Column } from '../../shared/questions';

export const ROLES: Role[] = ['reader', 'reconciler'];

export interface FormState {
  question: string;
  columns: ColumnDraft[];
  /** '' follows the project; `auto` or a code otherwise. */
  language: string;
  instructions: ByRole;
  models: ByRole;
  /** As typed. */
  partChars: string;
  /** Read only the posts the result cites (#113); only after a result. */
  cited?: boolean;
}

export const draftsOf = (columns: Column[]): ColumnDraft[] =>
  columns.map((c) =>
    newColumn({ name: c.name, description: c.description, type: c.type, values: c.values.filter((v) => v !== 'unclear').join('\n') }),
  );

/** The form as it starts: from the analysis it was opened from, or empty with the defaults. */
export function startingState({ defaults, from, after }: QuestionFormData, question = ''): FormState {
  return {
    question: question || (from?.question ?? ''),
    // Asked again from an analysis of cited posts, the same posts are read unless the user says otherwise.
    ...(after?.only.kind === 'repeat' ? { cited: true } : {}),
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

const NAMES: ByRole = { reader: 'readers’', reconciler: 'reconciler’s' };

/** The roles whose value differs from the default. */
const differing = (values: ByRole, defaults: ByRole): Role[] => ROLES.filter((r) => values[r] !== defaults[r]);

const only = (values: ByRole, roles: Role[]): Partial<ByRole> => Object.fromEntries(roles.map((r) => [r, values[r]]));

/** Which of the values under “More” differ from the defaults, in words. */
export function changedUnderMore(state: FormState, { defaults }: QuestionFormData): string[] {
  return [
    ...differing(state.instructions, defaults.instructions).map((r) => `${NAMES[r]} instructions`),
    ...differing(state.models, defaults.models).map((r) => `${NAMES[r]} model`),
    ...(state.partChars.trim() !== String(defaults.partChars) ? ['part size'] : []),
  ];
}

/** What is sent: only what differs from the defaults, besides the question and the columns. */
export function bodyOf(state: FormState, { defaults, after }: QuestionFormData): QuestionBody {
  const instructions = differing(state.instructions, defaults.instructions);
  const models = differing(state.models, defaults.models);
  return {
    question: state.question,
    columns: state.columns.map(columnOf),
    ...(after && state.cited ? { only: after.only } : {}),
    ...(state.language ? { language: state.language } : {}),
    ...(instructions.length > 0 ? { instructions: only(state.instructions, instructions) } : {}),
    ...(models.length > 0 ? { models: only(state.models, models) } : {}),
    ...(state.partChars.trim() !== String(defaults.partChars) ? { partChars: Number(state.partChars) } : {}),
  };
}

/** The same for an estimate, without what would be refused: a half-typed column or number still gets one. */
export function estimateBodyOf(state: FormState, data: QuestionFormData): QuestionBody {
  const body = bodyOf(state, data);
  const problems = columnProblems(body.columns);
  if (partCharsProblem(state.partChars)) delete body.partChars;
  if (ROLES.some((r) => !state.instructions[r].trim())) delete body.instructions;
  return { ...body, columns: body.columns.filter((_, i) => !problems[i]) };
}

const keyOf = (selectionId: string, from: string | null) => `question-draft:${selectionId}:${from ?? ''}`;

/** Of the values under “More” only those that differ, so that a default changed meanwhile is taken over. */
type Draft = Pick<FormState, 'question' | 'columns' | 'language'> & {
  instructions: Partial<ByRole>;
  models: Partial<ByRole>;
  partChars?: string;
  cited?: boolean;
};

const textOrNone = (v: unknown): boolean => v === undefined || typeof v === 'string';

const isDraft = (d: unknown): d is Draft => {
  const s = d as Draft | null;
  return (
    !!s &&
    typeof s.question === 'string' &&
    Array.isArray(s.columns) &&
    typeof s.language === 'string' &&
    [s.instructions, s.models].every((v) => typeof v === 'object' && v !== null && ROLES.every((r) => textOrNone(v[r]))) &&
    textOrNone(s.partChars)
  );
};

/** Storage can be refused or full: the form works without it. */
export function loadDraft(selectionId: string, from: string | null, { defaults }: QuestionFormData): FormState | null {
  try {
    const stored: unknown = JSON.parse(window.sessionStorage.getItem(keyOf(selectionId, from)) ?? 'null');
    if (!isDraft(stored)) return null;
    return {
      question: stored.question,
      columns: stored.columns.map((c) => newColumn(c)),
      language: stored.language,
      instructions: { ...defaults.instructions, ...stored.instructions },
      models: { ...defaults.models, ...stored.models },
      partChars: stored.partChars ?? String(defaults.partChars),
      ...(typeof stored.cited === 'boolean' ? { cited: stored.cited } : {}),
    };
  } catch {
    return null;
  }
}

export function saveDraft(selectionId: string, from: string | null, state: FormState, { defaults }: QuestionFormData): void {
  const draft: Draft = {
    question: state.question,
    columns: state.columns,
    language: state.language,
    instructions: only(state.instructions, differing(state.instructions, defaults.instructions)),
    models: only(state.models, differing(state.models, defaults.models)),
    ...(state.partChars.trim() === String(defaults.partChars) ? {} : { partChars: state.partChars }),
    ...(state.cited === undefined ? {} : { cited: state.cited }),
  };
  try {
    window.sessionStorage.setItem(keyOf(selectionId, from), JSON.stringify(draft));
  } catch {
    /* no draft then */
  }
}

export function forgetDraft(selectionId: string, from: string | null): void {
  try {
    window.sessionStorage.removeItem(keyOf(selectionId, from));
  } catch {
    /* no draft then */
  }
}
