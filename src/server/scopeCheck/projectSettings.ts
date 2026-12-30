// The check of a project's own values for the scope check (#148), as part of the body of a project.

import { z } from 'zod';
import { DEFAULT_LIMITS, MAX_SAMPLE } from '../../shared/scopeCheck.js';
import { MAX_MODEL_ID } from '../../shared/questionForm.js';
import { namesOpenRouter, TYPED_REFUSED } from '../../shared/subscription.js';
import { whole, words } from './request.js';

/** The dearest a project can let one check be. */
const MAX_LIMIT_USD = 1;

// Said for every refusal: a page sends null for a field with text in it.
const between = (what: string, from: number, to: number) => z.number({ error: what }).min(from, what).max(to, what);
const share = (field: string) => between(`${field} is a share from 0 to 1.`, 0, 1);
const LIMIT = `The most one check costs is above 0 and at most ${MAX_LIMIT_USD} USD.`;

export const scopeSettingsSchema = z
  .object({
    automatic: z.boolean().optional(),
    automaticDigest: z.boolean().optional(),
    fitsShare: share('“Fits from”').optional(),
    mayMissShare: share('“May miss from”').optional(),
    tooLittle: whole('“Too little under”', 0, MAX_SAMPLE).optional(),
    selected: whole('The sample of selected posts', 1, MAX_SAMPLE).optional(),
    leftOut: whole('The sample of left-out posts', 1, MAX_SAMPLE).optional(),
    readerModel: z.string().trim().max(MAX_MODEL_ID).refine(namesOpenRouter, TYPED_REFUSED).optional(),
    limitUsd: between(LIMIT, 0, MAX_LIMIT_USD).positive(LIMIT).optional(),
    words: words.optional(),
  })
  .refine((s) => (s.fitsShare ?? DEFAULT_LIMITS.fitsShare) > (s.mayMissShare ?? DEFAULT_LIMITS.mayMissShare), '“Fits from” has to be above “May miss from”.');
