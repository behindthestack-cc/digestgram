// How much one reader's request may hold and answer, whatever the posts are read for.

import type { ReaderPost } from './split.js';

/** The most posts of one part. */
export const PART_POSTS = 100;

/**
 * The output limit of a reader's request, thinking included. It has room for quoting every post from
 * end to end once. A letter of Persian, Arabic or Cyrillic takes about 0.85 tokens and one of its
 * translation into a Latin script about 0.3 (fitted to Jev's charges, selections/estimate.ts), so 1.2
 * for each character; 40 for the frame of a finding and 15 for the name and value of a column, for
 * each post; and 4,000 for the model's thinking. At most 16,000, so that the rule for cut-off
 * answers (once more, twice the room, never above 32,000) can double it. A real filter answer needed
 * 2,500, one that ran away 56,000 (#67).
 */
export const readerMaxTokens = (part: ReaderPost[], columns: number): number =>
  Math.min(16_000, 4_000 + part.length * (40 + 15 * columns) + Math.ceil(1.2 * part.reduce((n, p) => n + p.text.length, 0)));
