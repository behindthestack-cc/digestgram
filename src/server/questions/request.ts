// The check of what a request asks a question to be. Apart from the job, so that zod stays out of the
// pages' script.

import { z } from 'zod';
import { LANGUAGES, type LanguageCode } from '../../shared/languages.js';
import {
  MAX_COLUMNS,
  MAX_COLUMN_DESCRIPTION,
  MAX_COLUMN_NAME,
  MAX_COLUMN_VALUES,
  MAX_QUESTION_LENGTH,
  MAX_VALUE_LENGTH,
  UNCLEAR,
  type Column,
} from '../../shared/questions.js';

const SOMETHING_TO_SEE = /[^\p{C}\p{Z}]/u;
const fold = (s: string) => s.trim().toLowerCase();

const visible = (what: string, max: number) =>
  z
    .string({ error: `${what} is missing.` })
    .trim()
    .max(max, `${what} has at most ${max.toLocaleString('en-US')} characters.`)
    .refine((s) => SOMETHING_TO_SEE.test(s), `${what} is empty.`);

const column = z
  .strictObject({
    name: visible('A column’s name', MAX_COLUMN_NAME),
    description: z.string().trim().max(MAX_COLUMN_DESCRIPTION, `A description has at most ${MAX_COLUMN_DESCRIPTION} characters.`).default(''),
    type: z.enum(['text', 'list']).default('text'),
    values: z.array(z.string().trim().max(MAX_VALUE_LENGTH, `A value has at most ${MAX_VALUE_LENGTH} characters.`)).default([]),
  })
  .transform((c, ctx): Column => {
    if (c.type === 'text') return { ...c, values: [] };
    const values = c.values.filter((v, i) => SOMETHING_TO_SEE.test(v) && c.values.findIndex((o) => fold(o) === fold(v)) === i);
    const named = values.filter((v) => fold(v) !== UNCLEAR);
    if (named.length === 0) ctx.addIssue({ code: 'custom', message: `The list of “${c.name}” needs at least one value.` });
    if (named.length > MAX_COLUMN_VALUES) ctx.addIssue({ code: 'custom', message: `A list has at most ${MAX_COLUMN_VALUES} values.` });
    return { ...c, values: [...named, UNCLEAR] };
  });

const request = z.strictObject({
  question: visible('The question', MAX_QUESTION_LENGTH),
  columns: z
    .array(column)
    .max(MAX_COLUMNS, `At most ${MAX_COLUMNS} columns.`)
    .refine((cs) => new Set(cs.map((c) => fold(c.name))).size === cs.length, 'Two columns have the same name.')
    .default([]),
  language: z.enum(Object.keys(LANGUAGES) as [LanguageCode, ...LanguageCode[]], { error: 'Choose a language of the list.' }).optional(),
});

export type QuestionRequest = z.infer<typeof request>;

export function parseQuestion(input: unknown): { ok: true; question: QuestionRequest } | { ok: false; error: string } {
  const parsed = request.safeParse(input ?? {});
  if (parsed.success) return { ok: true, question: parsed.data };
  return { ok: false, error: parsed.error.issues[0]!.message };
}
