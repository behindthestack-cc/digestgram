// The check of what a request asks a scope check to be. Apart from the job, so that zod stays out of
// the pages' script.

import { z } from 'zod';
import { column, visible } from '../questions/request.js';
import { MAX_COLUMNS, MAX_QUESTION_LENGTH } from '../../shared/questions.js';
import { MAX_POST_QUESTION, MAX_SAMPLE } from '../../shared/scopeCheck.js';
import { MAX_DRAW } from '../../shared/trials.js';
import { MAX_OWN_WORDS, MAX_WORD_LENGTH } from '../../shared/scopeSearch.js';

export const whole = (what: string, min: number, max: number) =>
  z
    .number({ error: `${what} is a whole number.` })
    .int(`${what} is a whole number.`)
    .min(min, `${what} is a whole number between ${min} and ${max.toLocaleString('en-US')}.`)
    .max(max, `${what} is a whole number between ${min} and ${max.toLocaleString('en-US')}.`);

export const words = z
  .array(z.string({ error: 'A search word is text.' }).max(MAX_WORD_LENGTH, `A search word has at most ${MAX_WORD_LENGTH} characters.`))
  .max(MAX_OWN_WORDS, `At most ${MAX_OWN_WORDS} search words.`);

const request = z.strictObject({
  question: visible('The question', MAX_QUESTION_LENGTH),
  columns: z.array(column).max(MAX_COLUMNS, `At most ${MAX_COLUMNS} columns.`).default([]),
  postQuestion: visible('The question for the posts', MAX_POST_QUESTION).optional(),
  selected: whole('The sample of selected posts', 0, MAX_SAMPLE).optional(),
  leftOut: whole('The sample of left-out posts', 0, MAX_SAMPLE).optional(),
  seed: whole('The seed', 0, MAX_DRAW).optional(),
  // The whole list of search words; without it the app keeps those it has, or asks for some.
  words: words.optional(),
  commonToo: words.optional(),
});

export type CheckRequest = z.infer<typeof request>;

export function parseCheck(input: unknown): { ok: true; request: CheckRequest } | { ok: false; error: string } {
  const parsed = request.safeParse(input ?? {});
  return parsed.success ? { ok: true, request: parsed.data } : { ok: false, error: parsed.error.issues[0]!.message };
}
