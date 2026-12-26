// A finding as it is stored, of an analysis or a trial. No database here.

import type { Side } from '../../shared/commentSide.js';
import type { FieldValue, UnverifiedReason } from '../../shared/questions.js';

export interface FindingRow {
  /** Null when the model named a post that wasn't in the part. */
  postId: number | null;
  /** The stored wording of a verified quote; otherwise what the model said. */
  quote: string;
  /** What the model wrote, where the stored passage is close to it and not word for word the same. */
  readerQuote: string | null;
  quoteStart: number | null;
  quoteEnd: number | null;
  translation: string;
  verified: boolean;
  reason: UnverifiedReason | null;
  /** Its place among the findings of the part: by post, then by place in the answer. */
  position: number;
  values: FieldValue[];
  /** Of a finding of a comment (#125): which one, under its post. Absent for a finding of a post. */
  commentMsgId?: number;
  /** Of one of a comment: its side towards the post, where it is recorded. Never from the reader. */
  side?: Side;
}

/** What tells a finding from others of the same post or comment, however it was translated. */
export const passageKey = (r: Pick<FindingRow, 'postId' | 'commentMsgId' | 'quote' | 'quoteStart'>): string =>
  JSON.stringify([r.postId, r.commentMsgId ?? null, r.quote, r.quoteStart]);
