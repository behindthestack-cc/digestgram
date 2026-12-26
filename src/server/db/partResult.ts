// What is stored of one part's reading. No database here.

import type { ReadingState } from '../../shared/reading.js';

export interface PartResult<Row> {
  /** The part's place among all parts, from 1. */
  number: number;
  state: ReadingState;
  rows: Row[];
  /** Why it failed or wasn't reached. */
  error: string | null;
  /** Its answer didn't fit, also with more room: asked again as it is, it wouldn't fit either. */
  cutOff?: boolean;
  /** The model is gone or won't take this request: asked again as it is, it is refused again. */
  refused?: boolean;
}
