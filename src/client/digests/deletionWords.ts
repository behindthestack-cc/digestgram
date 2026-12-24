// What is asked before a digest is deleted.

import type { MadeFromIt } from '../../shared/madeFrom';

/** The questions asked on the posts it cites stay (#113). */
export const digestDeletionWords = (ask: string, { length: n }: MadeFromIt[] = []): string =>
  n === 0 ? ask : `${ask} ${n === 1 ? '1 question' : `${n} questions`} asked on the posts it cites ${n === 1 ? 'stays' : 'stay'}, and will say that it was deleted.`;
