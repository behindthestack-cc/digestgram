// The snapshot of a combined selection (#160): `startedFrom` of version 4. It holds everything of the
// two sides that was needed to make it, so that it stays explainable when they are deleted.
// **Open until 0.9.0 is released.**

import { z } from 'zod';
import { COMBINE_OPERATIONS, type Combination } from '../shared/combine.js';
import { fromChanges } from './snapshotChanges.js';

export function combinationSchema(value: <T extends z.ZodType>(of: T) => z.ZodType, fromFindings: z.ZodType): z.ZodType<Combination> {
  const combination: z.ZodType<Combination> = z.lazy(() =>
    z.strictObject({ operation: z.enum(COMBINE_OPERATIONS), sides: z.tuple([side, side]) }),
  ) as z.ZodType<Combination>;
  const madeBy = z.discriminatedUnion('kind', [
    z.strictObject({
      kind: z.literal('criteria'),
      topicStatement: value(z.string()),
      coverage: value(z.array(z.string())),
      filterRules: value(z.array(z.string())),
      relevanceThreshold: value(z.number()),
      minSignal: value(z.number()),
      jevEnabled: value(z.boolean()),
      jevModel: value(z.string()),
    }),
    z.strictObject({ kind: z.literal('findings'), from: fromFindings }),
    z.strictObject({ kind: z.literal('changes'), from: fromChanges }),
    z.strictObject({ kind: z.literal('combined'), combination }),
  ]);
  const side = z.strictObject({
    id: z.string(),
    name: z.string(),
    shortName: z.string(),
    collection: z.strictObject({ id: z.string(), name: z.string() }),
    kept: z.number(),
    unanswered: z.number(),
    neverHad: z.number(),
    incomplete: z.boolean(),
    madeBy,
  });
  return combination;
}
