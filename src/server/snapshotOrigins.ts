// The part of a question's snapshot, version 5, that says what was asked of the origins of its posts (#162).

import { z } from 'zod';

const count = z.number().int().nonnegative();

export const originsAsked = z.strictObject({
  /** Whether they are the sides of a combined selection or the parts of a merged collection. */
  of: z.enum(['sides', 'parts']),
  /** The short names, in their order. */
  names: z.array(z.string()),
  /** Whether no request says anything of them. The pages show them all the same. */
  hidden: z.boolean(),
  /** For each origin, of the posts that are asked. */
  asked: z.array(z.strictObject({ posts: count, channels: count, shared: count })),
  /** ORIGIN_READER_WORDING and ORIGIN_RECONCILER_WORDING. */
  wording: count,
  reconcilerWording: count,
});

export type OriginsSnapshot = z.infer<typeof originsAsked>;

/** The names that the models are told: none where they are hidden, and none that no asked post has. */
export const namesTold = (origins: OriginsSnapshot | undefined): string[] =>
  !origins || origins.hidden ? [] : origins.names.filter((_, place) => origins.asked[place]!.posts > 0);
