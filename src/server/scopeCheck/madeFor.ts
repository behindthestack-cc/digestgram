// "Ask the same question" on a selection made from a way out (#149): what it was made for, and what
// the form of a question starts with. Where the question was asked already, the form starts as "Ask
// again" of that analysis does.

import { z } from 'zod';
import { checkRecord } from '../db/scopeChecks.js';
import { insertMadeFor, madeForRecord } from '../db/madeFor.js';
import { questionsOf } from '../db/questions.js';
import { formDefaults } from '../questions/formDefaults.js';
import { fromAnalysis } from '../questions/from.js';
import { MAX_MODEL_ID, type QuestionFrom } from '../../shared/questionForm.js';
import type { Column } from '../../shared/questions.js';
import type { MadeFor } from '../../shared/wayOut.js';
import type { Id } from '../../shared/types.js';

const model = z.string().trim().min(1).max(MAX_MODEL_ID);
export const madeForSchema = z.object({
  checkId: z.string().max(100),
  language: z.string().max(20).optional(),
  models: z.object({ reader: model.optional(), reconciler: model.optional() }).optional(),
});

/** Nothing is kept of a check that is gone by the time the selection starts. */
export function saveMadeFor(selectionId: Id, sourceSelectionId: Id, asked: z.infer<typeof madeForSchema>): void {
  const check = checkRecord(asked.checkId);
  if (!check || check.selectionId !== sourceSelectionId) return;
  insertMadeFor(selectionId, {
    sourceSelectionId,
    question: check.question,
    columns: check.columns,
    postQuestion: check.postQuestion === check.madeQuestion ? null : check.postQuestion,
    language: asked.language || null,
    models: asked.models ?? null,
  });
}

export function madeForOf(selectionId: Id): MadeFor | null {
  const r = madeForRecord(selectionId);
  if (!r) return null;
  return {
    question: r.question,
    columns: r.columns,
    ...(r.postQuestion ? { postQuestion: r.postQuestion } : {}),
    ...(r.language ? { language: r.language } : {}),
    ...(r.models ? { models: r.models } : {}),
  };
}

const askedWith = (columns: Column[]): string => JSON.stringify(columns.map((c) => [c.name, c.description, c.type, c.values]));

export function formFromMadeFor(selectionId: Id): QuestionFrom | null {
  const r = madeForRecord(selectionId);
  if (!r) return null;
  const posts = r.postQuestion ? { postQuestion: r.postQuestion } : {};
  for (const earlier of questionsOf({ selectionId: r.sourceSelectionId })) {
    const from = fromAnalysis(earlier.id);
    if (from && from.question.trim() === r.question.trim() && askedWith(from.columns) === askedWith(r.columns)) return { ...from, ...posts };
  }
  const defaults = formDefaults('');
  return {
    question: r.question,
    columns: r.columns,
    language: r.language ?? '',
    languageName: '',
    instructions: defaults.instructions,
    models: { ...defaults.models, ...r.models },
    partChars: defaults.partChars,
    ...posts,
  };
}
