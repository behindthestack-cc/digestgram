// What reading a selection in parts leaves, whatever it is read for: what the server and the pages share.

/** What happened to one part of a selection. */
export type ReadingState = 'read' | 'failed' | 'not_reached';

export interface PartView {
  number: number;
  posts: number;
  /** How many of them were read where the part isn't: it was read in halves, and one half failed. */
  read?: number;
  /** Asked again, it is read in halves, because its answer didn't fit. */
  halves?: boolean;
  state: ReadingState;
  error: string | null;
}
