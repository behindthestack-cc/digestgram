// The check of a project's own values for the scope check (#148), as part of the body of a project.

import { z } from 'zod';
import { DEFAULT_LIMITS, MAX_SAMPLE } from '../../shared/scopeCheck.js';
import { MAX_OWN_WORDS, MAX_WORD_LENGTH } from '../../shared/scopeSearch.js';
import { MAX_MODEL_ID } from '../../shared/questionForm.js';

/** The dearest a project can let one check be. */
export const MAX_LIMIT_USD = 1;

const share = (what: string) => z.number().min(0, `${what} is a share from 0 to 1.`).max(1, `${what} is a share from 0 to 1.`);
const size = (what: string) => z.number().int(`${what} is a whole number.`).min(0, `${what} is 0 or more.`).max(MAX_SAMPLE, `${what} is at most ${MAX_SAMPLE.toLocaleString('en-US')}.`);

export const scopeSettingsSchema = z
  .object({
    automatic: z.boolean().optional(),
    fitsShare: share('“Fits from”').optional(),
    mayMissShare: share('“May miss from”').optional(),
    tooLittle: z.number().int('“Too little under” is a whole number.').min(0).max(MAX_SAMPLE).optional(),
    selected: size('The sample of selected posts').optional(),
    leftOut: size('The sample of left-out posts').optional(),
    readerModel: z.string().trim().max(MAX_MODEL_ID).optional(),
    limitUsd: z.number().positive('The limit is above 0 USD.').max(MAX_LIMIT_USD, `The limit is at most ${MAX_LIMIT_USD} USD.`).optional(),
    words: z.array(z.string().max(MAX_WORD_LENGTH)).max(MAX_OWN_WORDS, `At most ${MAX_OWN_WORDS} search words.`).optional(),
  })
  .refine((s) => (s.fitsShare ?? DEFAULT_LIMITS.fitsShare) > (s.mayMissShare ?? DEFAULT_LIMITS.mayMissShare), '“Fits from” has to be above “May miss from”.');
