// What the form of a question holds while it is filled in: how it starts, what it sends and how it
// is kept over a reload until the question is started.

import { columnOf, newColumn, type ColumnDraft } from './ColumnEditor';
import { columnProblems } from '../../shared/columnCheck';
import { MAX_PART_CHARS, type ByRole, type QuestionBody, type QuestionFormData, type Role } from '../../shared/questionForm';
import type { BasedOn } from '../../shared/questionForm';
import { isLanguageCode } from '../../shared/languages';
import type { PromptEntry, PromptValues } from '../../shared/prompts';
import type { Column } from '../../shared/questions';
import { MAX_DRAW } from '../../shared/trials';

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
  /** The comment set that is read too (#125); none unless chosen. */
  comments?: string;
  /** Whether only the posts with these comments are read, as the user clicked it; the chosen prompt says while they didn't. */
  onlyPosts?: boolean;
  /** No request says anything of the posts' origins (#162). */
  hideOrigin?: boolean;
  /** The number the posts of the next trial are drawn with, as typed (#110). */
  draw: string;
  /** The last trial, with what it was asked (`trialKey`), so that a later change is seen. */
  trial: { id: string; runId: string; asked: string } | null;
  /** The prompt or the earlier analysis it was filled from. */
  basedOn?: BasedOn;
}

/** A first number, stored with the draft and shown under “More”. */
const firstDraw = (): string => String(1 + Math.floor(Math.random() * 999_999));

/** Why the typed number can't be sent; null when it can. */
export function drawProblem(typed: string): string | null {
  return /^\s*\d+\s*$/.test(typed) && Number(typed) <= MAX_DRAW
    ? null
    : `The number of the draw is a whole number between 0 and ${MAX_DRAW.toLocaleString('en-US')}.`;
}

/** What a result belongs to: the question, the columns, the readers' instructions and what they read (`onlyPosts` as it is sent). */
export function trialKey(state: FormState): string {
  return JSON.stringify([
    state.question.trim(),
    state.columns.map(columnOf),
    state.instructions.reader.trim(),
    ...(state.cited ? ['cited'] : []),
    ...(state.hideOrigin ? ['hideOrigin'] : []),
    ...(state.comments ? [state.comments, ...(state.onlyPosts ? ['only'] : [])] : []),
  ]);
}

export const draftsOf = (columns: Column[]): ColumnDraft[] =>
  columns.map((c) =>
    newColumn({ name: c.name, description: c.description, type: c.type, values: c.values.filter((v) => v !== 'unclear').join('\n') }),
  );

/** The form as it starts: from the analysis it was opened from, or empty with the defaults. */
export function startingState({ defaults, from, after, commentSets, prompts }: QuestionFormData, question = ''): FormState {
  // Asked again, the earlier choice is taken along. All posts without such a prompt is no choice: that is what the form does by itself.
  const onlyPosts = from?.onlyCommented || aboutComments(from?.prompt?.id, prompts) ? from?.onlyCommented : undefined;
  return {
    ...(commentSets?.some((s) => s.id === from?.commentSet) ? { comments: from!.commentSet } : {}),
    ...(onlyPosts === undefined ? {} : { onlyPosts }),
    ...(from?.hideOrigin ? { hideOrigin: true } : {}),
    question: question || (from?.question ?? ''),
    // Asked again from an analysis of cited posts, the same posts are read unless the user says otherwise.
    ...(after?.only.kind === 'repeat' ? { cited: true } : {}),
    columns: draftsOf(from?.columns ?? []),
    language: from?.language ?? '',
    instructions: { ...(from?.instructions ?? defaults.instructions) },
    models: { ...(from?.models ?? defaults.models) },
    partChars: String(from?.partChars ?? defaults.partChars),
    draw: firstDraw(),
    trial: null,
  };
}

/** What `auto` means, in words. `supplied` is a question the app brought, which is always in English. */
export const autoLanguage = (supplied: boolean): string => (supplied ? 'The language most posts are written in' : 'The language of your question');

/** The form filled with a prompt's values; what the prompt leaves out is the default. */
export function stateOf(values: PromptValues, { defaults }: QuestionFormData, basedOn?: BasedOn): FormState {
  return {
    ...startingState({ defaults, from: null }),
    question: values.question,
    columns: draftsOf(values.columns),
    language: values.language === 'auto' || isLanguageCode(values.language ?? '') ? values.language! : '',
    instructions: { ...defaults.instructions, ...values.instructions },
    models: { ...defaults.models, ...values.models },
    partChars: String(values.partChars ?? defaults.partChars),
    ...(basedOn ? { basedOn } : {}),
  };
}

/** The form after `next` was chosen. A trial stays, so that the page says it belongs to an earlier question. */
export const filledWith = (state: FormState, next: FormState): FormState => ({
  ...next,
  ...(state.cited === undefined ? {} : { cited: state.cited }),
  ...(state.comments === undefined ? {} : { comments: state.comments }),
  ...(state.onlyPosts === undefined ? {} : { onlyPosts: state.onlyPosts }),
  ...(state.hideOrigin === undefined ? {} : { hideOrigin: state.hideOrigin }),
  draw: state.draw,
  trial: state.trial,
});

/** The form without its prompt when that was deleted: what is in it becomes a question of the user's own. */
export function withoutMissingPrompt(state: FormState, prompts: PromptEntry[]): FormState {
  const { basedOn } = state;
  return basedOn && 'prompt' in basedOn && !prompts.some((p) => p.id === basedOn.prompt) ? { ...state, basedOn: undefined } : state;
}

/** Whether two states would ask the same; where the form was filled from doesn't count. */
export function sameAsked(a: FormState, b: FormState, data: QuestionFormData): boolean {
  // Which posts are read is chosen beside the prompt, not part of it.
  const asked = (s: FormState) => JSON.stringify({ ...bodyOf(s, data), basedOn: undefined, only: undefined, comments: undefined, hideOrigin: undefined });
  return asked(a) === asked(b);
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
export function changedUnderMore(state: FormState, { defaults }: QuestionFormData, originals: ByRole = defaults.instructions): string[] {
  return [
    ...differing(state.instructions, originals).map((r) => `${NAMES[r]} instructions`),
    ...differing(state.models, defaults.models).map((r) => `${NAMES[r]} model`),
    ...(state.partChars.trim() !== String(defaults.partChars) ? ['part size'] : []),
  ];
}

const aboutComments = (promptId: string | undefined, prompts: PromptEntry[] = []): boolean => prompts.some((p) => p.id === promptId && p.needsComments);

/** Whether only the posts with the comments are read: the user's click, else whether the prompt, or that of the earlier question, is about comments. */
export function onlyPostsOf(state: FormState, data: QuestionFormData): boolean {
  return state.onlyPosts ?? needsComments(state, data);
}

/** Whether the prompt the question is based on, or that of the earlier question, needs comments. */
export function needsComments({ basedOn }: FormState, { prompts, from }: QuestionFormData): boolean {
  return basedOn !== undefined && aboutComments('prompt' in basedOn ? basedOn.prompt : from?.prompt?.id, prompts);
}

/** What is sent: only what differs from the defaults, besides the question and the columns. */
export function bodyOf(state: FormState, data: QuestionFormData): QuestionBody {
  const { defaults, after, commentSets } = data;
  const instructions = differing(state.instructions, defaults.instructions);
  const models = differing(state.models, defaults.models);
  return {
    question: state.question,
    columns: state.columns.map(columnOf),
    ...(after && after.posts > 0 && state.cited ? { only: after.only } : {}),
    ...(commentSets?.some((s) => s.id === state.comments) ? { comments: { set: state.comments!, ...(onlyPostsOf(state, data) ? { onlyPosts: true } : {}) } } : {}),
    ...(state.language ? { language: state.language } : {}),
    ...(instructions.length > 0 ? { instructions: only(state.instructions, instructions) } : {}),
    ...(models.length > 0 ? { models: only(state.models, models) } : {}),
    ...(state.partChars.trim() !== String(defaults.partChars) ? { partChars: Number(state.partChars) } : {}),
    ...(state.basedOn ? { basedOn: state.basedOn } : {}),
    ...(data.origins && state.hideOrigin ? { hideOrigin: true } : {}),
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

const keysOf = (selectionId: string) => `question-draft:${selectionId}:`;
const keyOf = (selectionId: string, from: string | null) => `${keysOf(selectionId)}${from ?? ''}`;

/** What a draft of a form opened after a result is kept under (#113), in the place of `from`. */
export const draftStart = (from: string | null, after: { kind: string; id: string } | undefined, question: string): string | null =>
  after ? `${from ?? ''}|${after.kind}:${after.id}|${question}` : from;

/** Of the values under “More” only those that differ, so that a default changed meanwhile is taken over. */
type Draft = Pick<FormState, 'question' | 'columns' | 'language'> & {
  instructions: Partial<ByRole>;
  models: Partial<ByRole>;
  partChars?: string;
  cited?: boolean;
  comments?: string;
  onlyPosts?: boolean;
  hideOrigin?: boolean;
  basedOn?: BasedOn;
  draw?: string;
  trial?: FormState['trial'];
};

const isBasedOn = (v: unknown): v is BasedOn =>
  typeof v === 'object' && v !== null && (typeof (v as { prompt?: unknown }).prompt === 'string' || typeof (v as { analysis?: unknown }).analysis === 'string');

const textOrNone = (v: unknown): boolean => v === undefined || typeof v === 'string';

const isDraft = (d: unknown): d is Draft => {
  const s = d as Draft | null;
  return (
    !!s &&
    typeof s.question === 'string' &&
    Array.isArray(s.columns) &&
    typeof s.language === 'string' &&
    [s.instructions, s.models].every((v) => typeof v === 'object' && v !== null && ROLES.every((r) => textOrNone(v[r]))) &&
    textOrNone(s.partChars) &&
    textOrNone(s.draw) &&
    (s.trial === undefined || s.trial === null || [s.trial.id, s.trial.runId, s.trial.asked].every((v) => typeof v === 'string'))
  );
};

/** The place of `from` for the form that starts with what its selection was made for (#149). */
export const MADE = 'made';

/** The language and models of the form of a selection that holds this question, where the user changed them (#149). */
export function askedDraft(selectionId: string, question: string): { language?: string; models?: Partial<ByRole> } {
  try {
    const store = window.sessionStorage;
    for (let i = 0; i < store.length; i++) {
      const key = store.key(i)!;
      if (!key.startsWith(keysOf(selectionId))) continue;
      const draft: unknown = JSON.parse(store.getItem(key)!);
      if (!isDraft(draft) || draft.question.trim() !== question.trim()) continue;
      return { ...(draft.language ? { language: draft.language } : {}), ...(Object.keys(draft.models).length > 0 ? { models: draft.models } : {}) };
    }
  } catch {
    /* no draft then */
  }
  return {};
}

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
      ...(typeof stored.comments === 'string' ? { comments: stored.comments } : {}),
      ...(typeof stored.onlyPosts === 'boolean' ? { onlyPosts: stored.onlyPosts } : {}),
      ...(typeof stored.hideOrigin === 'boolean' ? { hideOrigin: stored.hideOrigin } : {}),
      ...(isBasedOn(stored.basedOn) ? { basedOn: stored.basedOn } : {}),
      draw: stored.draw ?? firstDraw(),
      trial: stored.trial ?? null,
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
    ...(state.comments === undefined ? {} : { comments: state.comments }),
    ...(state.onlyPosts === undefined ? {} : { onlyPosts: state.onlyPosts }),
    ...(state.hideOrigin === undefined ? {} : { hideOrigin: state.hideOrigin }),
    ...(state.basedOn ? { basedOn: state.basedOn } : {}),
    draw: state.draw,
    trial: state.trial,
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

/** The address of the form that holds the result of this run's trial; null when no form of this tab does any more. */
export function formOfTrial(selectionId: string, runId: string): string | null {
  const start = keysOf(selectionId);
  try {
    const store = window.sessionStorage;
    for (let i = 0; i < store.length; i++) {
      const key = store.key(i)!;
      if (!key.startsWith(start)) continue;
      const draft: unknown = JSON.parse(store.getItem(key)!);
      if (!isDraft(draft) || draft.trial?.runId !== runId) continue;
      // A form opened after a result (#113) is kept under its analysis, its result and its question.
      const [from = '', after, ...question] = key.slice(start.length).split('|');
      const query = new URLSearchParams({ ...(from === MADE ? { made: '1' } : from ? { from } : {}), ...(after ? { after, q: question.join('|') } : {}) }).toString();
      return `#/selection/${selectionId}/ask${query ? `?${query}` : ''}`;
    }
  } catch {
    /* no draft then */
  }
  return null;
}
