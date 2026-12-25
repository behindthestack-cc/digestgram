// The snapshot of a selection made of a group of two collections compared (#163): `startedFrom` of
// version 4. It holds the names and times, so that it stays explainable when a collection is deleted.
// **Open until 0.9.0 is released.**

import { z } from 'zod';

const collection = z.strictObject({ id: z.string(), name: z.string(), readAt: z.string() });

export const fromChanges = z.strictObject({
  kind: z.literal('changes'),
  earlier: collection,
  later: collection,
  group: z.string(),
  posts: z.number(),
});
