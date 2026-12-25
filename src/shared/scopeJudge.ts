// What the server and the pages share of a person's answers on the left-out posts of a check (#167).

export interface JudgedPost {
  postId: number;
  channel: string;
  /** Unix seconds. */
  date: number;
  url: string | null;
  text: string;
  /** What the person says of it; null when they haven't. */
  matters: boolean | null;
}
