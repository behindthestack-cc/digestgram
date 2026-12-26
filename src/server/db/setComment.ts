// What is stored of a comment of a set, and how its writers are numbered. No database here.

/** A stored comment of a set. */
export interface SetComment {
  msgId: number;
  /** Unix seconds. */
  date: number;
  text: string;
  /** The comment it answers; null for an answer to the post. */
  replyTo: number | null;
  sender: 'commenter' | 'channel' | 'admin' | 'bot';
  /** The collection's number of who wrote it; it never leaves the app for a model. */
  commenter: number | null;
  /** Not chosen: kept only because a chosen comment answers it. */
  context: boolean;
}

/** The numbers of the commenters of one post's comments, which are given in the order of the comments. */
export function numbersInPost(comments: SetComment[]): Map<number, number> {
  const numbers = new Map<number, number>();
  for (const c of comments) if (c.commenter !== null && !numbers.has(c.commenter)) numbers.set(c.commenter, numbers.size + 1);
  return numbers;
}
