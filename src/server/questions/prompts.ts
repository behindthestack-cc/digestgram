// The prompts a question can be asked from: the supplied ones, which are code, and the saved ones,
// which are stored. What a question was asked from, how a copy differs from its original, and what of
// a form or an analysis is stored.

import { getConfig } from '../config.js';
import * as db from '../db.js';
import { nameTaken, storedPrompt, storedPrompts, type StoredPrompt } from '../db/prompts.js';
import { storedAnalysis } from '../db/questions.js';
import { DEFAULT_INSTRUCTIONS as RECONCILER_INSTRUCTIONS } from '../reconciler/prompt.js';
import { recorded } from '../snapshot.js';
import { fold } from '../../shared/columnCheck.js';
import type { BasedOn, ByRole } from '../../shared/questionForm.js';
import type { PromptDifference, PromptEntry, PromptRef, PromptValues } from '../../shared/prompts.js';
import { compareValues } from '../../shared/snapshotCompare.js';
import type { Project } from '../../shared/types.js';
import { DEFAULT_INSTRUCTIONS } from './prompt.js';
import { parseQuestion, type QuestionRequest } from './request.js';
import { fromAnalysis } from './from.js';
import { defaultReader, defaultReconciler } from './snapshotFor.js';
import { SUPPLIED, type Supplied } from './supplied.js';

export const GONE = 'This prompt was deleted meanwhile. Your question is still in the form: ask again to ask it without the prompt.';

const defaults = () => ({
  instructions: { reader: DEFAULT_INSTRUCTIONS, reconciler: RECONCILER_INSTRUCTIONS } satisfies ByRole,
  models: { reader: defaultReader(), reconciler: defaultReconciler() } satisfies ByRole,
  partChars: getConfig().analysis.partChars,
});

/** Values as a request has them after its check, so that two that ask the same are equal. */
function checked(values: PromptValues): PromptValues {
  const parsed = parseQuestion(values);
  if (!parsed.ok) throw new Error(parsed.error);
  const { basedOn: _, ...rest } = parsed.question;
  return rest;
}

const suppliedEntry = (s: Supplied): PromptEntry => ({
  id: s.id,
  kind: 'supplied',
  name: s.name,
  description: s.description,
  wording: s.wording,
  changedAt: null,
  values: checked(s.values),
  copiedFrom: null,
  ...(s.needsComments ? { needsComments: true } : {}),
});

function savedEntry(p: StoredPrompt): PromptEntry {
  const original = p.copiedFrom && SUPPLIED.find((s) => s.id === p.copiedFrom!.id);
  return {
    id: p.id,
    kind: 'saved',
    name: p.name,
    description: null,
    wording: null,
    changedAt: p.updatedAt,
    values: p.values,
    copiedFrom: original ? { id: original.id, name: original.name, wording: p.copiedFrom!.wording, improved: original.wording > p.copiedFrom!.wording } : null,
    ...(original?.needsComments ? { needsComments: true } : {}),
  };
}

export const allPrompts = (): PromptEntry[] => [...SUPPLIED.map(suppliedEntry), ...storedPrompts().map(savedEntry)];

export function promptById(id: string): PromptEntry | null {
  const supplied = SUPPLIED.find((s) => s.id === id);
  if (supplied) return suppliedEntry(supplied);
  const stored = storedPrompt(id);
  return stored ? savedEntry(stored) : null;
}

/** Whether another prompt than `but` has the name, a supplied one included. */
export const isNameTaken = (name: string, but?: string): boolean =>
  SUPPLIED.some((s) => fold(s.name) === fold(name)) || nameTaken(name, but);

/** Every value that would be used, with the defaults filled in. */
function used(values: PromptValues, language: string): Record<string, unknown> {
  const d = defaults();
  return {
    question: values.question.trim(),
    columns: values.columns,
    language: values.language ?? language,
    readerInstructions: values.instructions?.reader ?? d.instructions.reader,
    reconcilerInstructions: values.instructions?.reconciler ?? d.instructions.reconciler,
    readerModel: values.models?.reader ?? d.models.reader,
    reconcilerModel: values.models?.reconciler ?? d.models.reconciler,
    partChars: values.partChars ?? d.partChars,
  };
}

const asSnapshot = (all: Record<string, unknown>) => Object.fromEntries(Object.entries(all).map(([key, v]) => [key, recorded(v)]));

/** What differs between two prompts' values; `language` is what a left-out language means. */
function differ(original: PromptValues, yours: PromptValues, language = ''): PromptDifference[] {
  return compareValues(asSnapshot(used(original, language)), asSnapshot(used(yours, language)))
    .filter((c) => c.status === 'different')
    .map((c) => ({
      key: c.key as PromptDifference['key'],
      original: (c.first as { recorded: unknown }).recorded,
      yours: (c.second as { recorded: unknown }).recorded,
    }));
}

/** How a saved copy differs from its supplied original as that is worded now. */
export function differencesOf(prompt: PromptEntry): PromptDifference[] {
  const original = prompt.copiedFrom && SUPPLIED.find((s) => s.id === prompt.copiedFrom!.id);
  return original ? differ(checked(original.values), prompt.values) : [];
}

/** The values of an analysis, with the request's shape. */
function valuesOfAnalysis(id: string): PromptValues | null {
  const from = fromAnalysis(id);
  if (!from) return null;
  return {
    question: from.question,
    columns: from.columns,
    ...(from.language ? { language: from.language } : {}),
    instructions: from.instructions,
    models: from.models,
    partChars: from.partChars,
  };
}

/** Which prompt a question is asked from, or null for a typed one. */
export function promptRefOf(
  request: QuestionRequest,
  project: Project,
): { ok: true; prompt: PromptRef | null } | { ok: false; error: string } {
  const basedOn = request.basedOn;
  if (!basedOn) return { ok: true, prompt: null };
  const language = project.settings.language || getConfig().digest.language;
  if ('prompt' in basedOn) {
    const entry = promptById(basedOn.prompt);
    if (!entry) return { ok: false, error: GONE };
    const changed = differ(entry.values, request, language).length > 0;
    return { ok: true, prompt: { id: entry.id, name: entry.name, wording: entry.wording, changedAt: entry.changedAt, changed } };
  }
  const prompt = fromAnalysis(basedOn.analysis)?.prompt;
  if (!prompt) return { ok: true, prompt: null };
  const changed = prompt.changed || differ(valuesOfAnalysis(basedOn.analysis)!, request, language).length > 0;
  return { ok: true, prompt: { ...prompt, changed } };
}

/** The supplied prompt that a copy made from `basedOn` comes from. */
export function copiedFromOf(basedOn: BasedOn | undefined): StoredPrompt['copiedFrom'] {
  if (!basedOn) return null;
  if ('prompt' in basedOn) {
    const supplied = SUPPLIED.find((s) => s.id === basedOn.prompt);
    return supplied ? { id: supplied.id, wording: supplied.wording } : (storedPrompt(basedOn.prompt)?.copiedFrom ?? null);
  }
  const ref = fromAnalysis(basedOn.analysis)?.prompt;
  if (!ref) return null;
  return ref.wording === null ? (storedPrompt(ref.id)?.copiedFrom ?? null) : { id: ref.id, wording: ref.wording };
}

/** What of the values is stored: nothing that is the default today, so that a better default is taken over. */
export function toStore(values: PromptValues, projectLanguage?: string): PromptValues {
  const d = defaults();
  const own = (given: Partial<ByRole> | undefined, usual: ByRole): Partial<ByRole> | undefined => {
    const kept = Object.entries(given ?? {}).filter(([role, v]) => v !== usual[role as keyof ByRole]);
    return kept.length > 0 ? Object.fromEntries(kept) : undefined;
  };
  const instructions = own(values.instructions, d.instructions);
  const models = own(values.models, d.models);
  return {
    question: values.question,
    columns: values.columns,
    ...(values.language && values.language !== projectLanguage ? { language: values.language } : {}),
    ...(instructions ? { instructions } : {}),
    ...(models ? { models } : {}),
    ...(values.partChars !== undefined && values.partChars !== d.partChars ? { partChars: values.partChars } : {}),
  };
}

/** The values of an analysis as they are stored in a prompt; null when the analysis doesn't exist. */
export function valuesToStore(analysisId: string): PromptValues | null {
  const values = valuesOfAnalysis(analysisId);
  if (!values) return null;
  const project = db.getProject(storedAnalysis(analysisId)!.projectId);
  return toStore(values, project ? project.settings.language || getConfig().digest.language : undefined);
}
