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
import { fold, namedValues, SOMETHING_TO_SEE } from '../../shared/columnCheck.js';
import { MAX_INSTRUCTIONS, MAX_MODEL_ID, MAX_PART_CHARS } from '../../shared/questionForm.js';
import { namesOpenRouter, TYPED_REFUSED } from '../../shared/subscription.js';
import { MAX_DRAW } from '../../shared/trials.js';

export const visible = (what: string, max: number) =>
  z
    .string({ error: `${what} is missing.` })
    .trim()
    .max(max, `${what} has at most ${max.toLocaleString('en-US')} characters.`)
    .refine((s) => SOMETHING_TO_SEE.test(s), `${what} is empty.`);

export const column = z
  .strictObject({
    name: visible('A column’s name', MAX_COLUMN_NAME),
    description: z.string().trim().max(MAX_COLUMN_DESCRIPTION, `A description has at most ${MAX_COLUMN_DESCRIPTION} characters.`).default(''),
    type: z.enum(['text', 'list']).default('text'),
    values: z.array(z.string().trim().max(MAX_VALUE_LENGTH, `A value has at most ${MAX_VALUE_LENGTH} characters.`)).default([]),
  })
  .transform((c, ctx): Column => {
    if (c.type === 'text') return { ...c, values: [] };
    const named = namedValues(c.values);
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
  /** `auto` asks for the language of the question, whatever the project is set to. */
  language: z
    .enum(['auto', ...(Object.keys(LANGUAGES) as LanguageCode[])], { error: 'Choose a language of the list.' })
    .optional(),
  /** Read the comments of this set too (#125); with `onlyPosts`, only the posts that have some of them. */
  comments: z.strictObject({ set: z.string().max(100), onlyPosts: z.boolean().optional() }).optional(),
  /** Read only the posts a result cites (#113). */
  only: z.strictObject({ kind: z.enum(['analysis', 'digest', 'repeat']), id: z.string().max(100) }).optional(),
  /** The editable part of the instructions; the fixed part is added by the code. */
  instructions: z
    .strictObject({
      reader: visible('The readers’ instructions', MAX_INSTRUCTIONS).optional(),
      reconciler: visible('The reconciler’s instructions', MAX_INSTRUCTIONS).optional(),
    })
    .optional(),
  models: z
    .strictObject({
      reader: visible('The readers’ model', MAX_MODEL_ID).refine(namesOpenRouter, TYPED_REFUSED).optional(),
      reconciler: visible('The reconciler’s model', MAX_MODEL_ID).refine(namesOpenRouter, TYPED_REFUSED).optional(),
    })
    .optional(),
  partChars: z
    .number({ error: 'The part size is a whole number.' })
    .int('The part size is a whole number.')
    .min(1, `The part size is a whole number between 1 and ${MAX_PART_CHARS.toLocaleString('en-US')} characters.`)
    .max(MAX_PART_CHARS, `The part size is a whole number between 1 and ${MAX_PART_CHARS.toLocaleString('en-US')} characters.`)
    .optional(),
  basedOn: z.union([z.strictObject({ prompt: z.string() }), z.strictObject({ analysis: z.string() })]).optional(),
  /** No request says anything of the posts' origins (#162). */
  hideOrigin: z.boolean().optional(),
  /** False switches the scope check off for this one question (#148); it is kept nowhere else. */
  scopeCheck: z.boolean().optional(),
});

export type QuestionRequest = z.infer<typeof request>;

const draw = z
  .number({ error: 'The number of the draw is a whole number.' })
  .int('The number of the draw is a whole number.')
  .min(0, `The number of the draw is a whole number between 0 and ${MAX_DRAW.toLocaleString('en-US')}.`)
  .max(MAX_DRAW, `The number of the draw is a whole number between 0 and ${MAX_DRAW.toLocaleString('en-US')}.`);

/** The request of a trial: a question, and the number its posts are drawn with. */
const tried = request.extend({ draw });

/** The request of an estimate: the same, but the question may not be written yet. */
const estimated = request.extend({ question: z.string().max(MAX_QUESTION_LENGTH).default(''), draw: draw.default(0) });

export function parseQuestion(input: unknown): { ok: true; question: QuestionRequest } | { ok: false; error: string } {
  return parsedBy(request, input);
}

export function parseTrial(input: unknown): { ok: true; question: QuestionRequest & { draw: number } } | { ok: false; error: string } {
  return parsedBy(tried, input);
}

export function parseEstimated(input: unknown): { ok: true; question: QuestionRequest & { draw: number } } | { ok: false; error: string } {
  return parsedBy(estimated, input);
}

function parsedBy<T>(schema: z.ZodType<T>, input: unknown): { ok: true; question: T } | { ok: false; error: string } {
  const parsed = schema.safeParse(input ?? {});
  if (parsed.success) return { ok: true, question: parsed.data };
  return { ok: false, error: parsed.error.issues[0]!.message };
}
