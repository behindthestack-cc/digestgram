// What reading a selection in parts leaves, whatever it is read for: what the server and the pages share.

/** What happened to one part of a selection. */
export type ReadingState = 'read' | 'failed' | 'not_reached';

export interface PartView {
  number: number;
  posts: number;
  /** Of an analysis that read comments: the posts, one of which can stand in several parts. */
  ids?: number[];
  /** Where it was asked in pieces: the posts of each piece that wasn't read, and why. */
  unread?: { posts: number; ids?: number[]; error: string | null }[];
  /** Asked again, it is read in halves, because its answer didn't fit. */
  halves?: boolean;
  /** One of its posts was asked about alone, and the answer didn't fit: there is nothing left to halve. */
  single?: boolean;
  state: ReadingState;
  error: string | null;
}
