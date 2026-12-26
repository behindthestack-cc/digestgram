// A comment as it comes from Telegram, to be stored. No database here.

/** Who wrote a comment. A commenter is known by a keyed hash; nothing else of them leaves the adapter. */
export type Sender = { kind: 'commenter'; hash: Buffer } | { kind: 'channel' | 'admin' | 'bot' };

/** A comment as the app keeps it. */
export interface FetchedComment {
  msgId: number;
  date: number;
  /** As written. */
  text: string;
  /** The sum of its reactions. */
  reactions: number;
  /** The comment it answers; null for an answer to the post. */
  replyTo: number | null;
  /** 1 is the oldest comment of the thread. */
  place: number;
  sender: Sender;
}
