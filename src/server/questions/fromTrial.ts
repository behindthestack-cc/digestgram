// What a trial of the same question on the same selection says about a full run (#130): how many
// findings a post and a comment have, and how much the reader writes for one, thinking included.

import { finishedTrials, readIn } from '../db/trials.js';
import { parseQuestionSnapshot, type QuestionSnapshot } from '../snapshot.js';
import type { Id } from '../../shared/types.js';

export interface Measured {
  /** Null where the trial read too few posts to say. */
  findingsPerPost: number | null;
  /** Null where it read too few comments, or none. */
  findingsPerComment: number | null;
  /** Of a post, and with comments of each post and each comment. */
  outputTokensPerText: number;
}

/** A trial that read fewer posts says too little about posts. */
const LEAST_POSTS = 5;
/**
 * The same of comments, of which a few posts can have many (#125). One comment gives none, one or
 * several findings, by its length above all, so it takes a few dozen: 30 give about as many findings
 * as 20 posts, a whole trial, far more than the 5 posts that are enough.
 */
const LEAST_COMMENTS = 30;

/** What shapes a reader's answer: a trial that differs in any of it was of another question. */
const askedOf = (s: QuestionSnapshot): string =>
  JSON.stringify(
    [s.question, s.columns, s.language, s.instructions, s.models.reader, s.reasoningEffort, s.limits.partChars],
  ) + JSON.stringify(s.only ?? null) + (s.comments ? s.comments.setId + (s.comments.only ? JSON.stringify(s.comments.only.posts) : '') : '');

export function measuredByTrial(selectionId: Id, snapshot: QuestionSnapshot): Measured | null {
  const asked = askedOf(snapshot);
  for (const trial of finishedTrials(selectionId)) {
    if (askedOf(parseQuestionSnapshot(trial.snapshot)) !== asked) continue;
    const posts = new Set(trial.parts.flatMap(readIn)).size;
    const comments = trial.parts.reduce((n, p) => n + (p.comments?.read ?? 0), 0);
    if ((posts < LEAST_POSTS && comments < LEAST_COMMENTS) || trial.outputTokens === 0) continue;
    const rows = trial.parts.flatMap((p) => p.rows);
    const ofComments = rows.filter((r) => r.commentMsgId !== undefined).length;
    // What a part that failed was charged is in the tokens too, so its texts count for them; those whose turn never came don't.
    const tried =
      new Set(trial.parts.flatMap((p) => (p.state === 'not_reached' ? readIn(p) : p.posts))).size +
      trial.parts.reduce((n, p) => n + (p.state === 'not_reached' ? (p.comments?.read ?? 0) : (p.comments?.asked.reduce((a, b) => a + b, 0) ?? 0)), 0);
    return {
      findingsPerPost: posts < LEAST_POSTS ? null : (rows.length - ofComments) / posts,
      findingsPerComment: comments < LEAST_COMMENTS ? null : ofComments / comments,
      outputTokensPerText: trial.outputTokens / tried,
    };
  }
  return null;
}
