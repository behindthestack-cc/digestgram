// What reading a selection in parts leaves, whatever it is read for: what the server and the pages share.

/** What happened to one part of a selection. */
export type ReadingState = 'read' | 'failed' | 'not_reached';

export interface PartView {
  number: number;
  posts: number;
  state: ReadingState;
  error: string | null;
}
