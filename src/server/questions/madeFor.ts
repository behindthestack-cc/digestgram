// "Ask the same question" on a selection made from a way out (#149): what it was made for, and what
// the form of a question starts with. Where the question was asked already, the form starts as "Ask
// again" of that analysis does.

import { z } from 'zod';
import { checkRecord } from '../db/scopeChecks.js';
import { insertMadeFor, madeForRecord, type MadeForRecord } from '../db/madeFor.js';
import { questionsOf } from '../db/questions.js';
import { formDefaults } from './formDefaults.js';
import { fromAnalysis } from './from.js';
import { MAX_MODEL_ID, type QuestionFrom } from '../../shared/questionForm.js';
import { namesOpenRouter, TYPED_REFUSED } from '../../shared/subscription.js';
import type { Column } from '../../shared/questions.js';
import type { MadeFor } from '../../shared/wayOut.js';
import type { Id } from '../../shared/types.js';

const model = z.string().trim().min(1).max(MAX_MODEL_ID).refine(namesOpenRouter, TYPED_REFUSED);
export const madeForSchema = z.object({
  checkId: z.string().max(100),
  language: z.string().max(20).optional(),
  models: z.object({ reader: model.optional(), reconciler: model.optional() }).optional(),
});

/** Nothing is kept of a check that is gone by the time the selection starts. */
export function saveMadeFor(selectionId: Id, sourceSelectionId: Id, asked: z.infer<typeof madeForSchema>): void {
  const check = checkRecord(asked.checkId);
  if (!check || check.selectionId !== sourceSelectionId) return;
  // Kept here too: the analysis goes when the selection it was asked of is deleted.
  const earlier = askedBefore({ sourceSelectionId, question: check.question, columns: check.columns });
  insertMadeFor(selectionId, {
    sourceSelectionId,
    question: check.question,
    columns: check.columns,
    postQuestion: check.postQuestion === check.madeQuestion ? null : check.postQuestion,
    language: earlier?.language || asked.language || null,
    models: earlier?.models ?? asked.models ?? null,
    about: check.about,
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
    ...(r.about === 'criteria' ? { about: r.about } : {}),
  };
}

const askedWith = (columns: Column[]): string => JSON.stringify(columns.map((c) => [c.name, c.description, c.type, c.values]));

/** What the newest analysis of the first selection was asked with that asked the same; null when there is none. */
function askedBefore(r: Pick<MadeForRecord, 'sourceSelectionId' | 'question' | 'columns'>): QuestionFrom | null {
  for (const { id } of questionsOf({ selectionId: r.sourceSelectionId })) {
    const from = fromAnalysis(id);
    if (from && from.question.trim() === r.question.trim() && askedWith(from.columns) === askedWith(r.columns)) return { ...from, analysis: id };
  }
  return null;
}

export function formFromMadeFor(selectionId: Id): QuestionFrom | null {
  const r = madeForRecord(selectionId);
  // The criteria of a selection are no question to ask.
  if (!r || r.about === 'criteria') return null;
  const posts = r.postQuestion ? { postQuestion: r.postQuestion } : {};
  const earlier = askedBefore(r);
  if (earlier) return { ...earlier, ...posts };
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
