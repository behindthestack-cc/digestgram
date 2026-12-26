// The comments of a post as they are judged, and what is stored of an answer. No database here.

import type { CountedComment } from '../../shared/commentNumbers.js';
import type { OwnQuestion } from '../../shared/commentQuestions.js';
import type { StoredAnswer } from '../../shared/comments.js';

export interface ThreadComment {
  msgId: number;
  text: string;
  /** The comment it answers; null for an answer to the post. */
  replyTo: number | null;
  sender: CountedComment['sender'];
}

/** The stored comments of one post, and which questions are asked of which of them. */
export interface PostThread {
  postText: string;
  comments: ThreadComment[];
  /** msg id -> what is asked of it: the app's questions by name, those of the user by id. */
  asked: Map<number, string[]>;
  /** The questions of the user that `asked` names, in the order of the set. */
  own?: OwnQuestion[];
}

export interface ReadAnswer {
  msgId: number;
  /** 'stance', 'hostile' or the id of a question of the user. */
  question: string;
  /** null: refused, missing or nonsense. */
  answer: StoredAnswer | null;
}
