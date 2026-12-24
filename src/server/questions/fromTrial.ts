// What a trial of the same question on the same selection says about a full run (#130): how many
// findings a post has and how much the reader writes for one, thinking included.

import { finishedTrials, readIn } from '../db/trials.js';
import { parseQuestionSnapshot, type QuestionSnapshot } from '../snapshot.js';
import type { Id } from '../../shared/types.js';

export interface Measured {
  findingsPerPost: number;
  outputTokensPerPost: number;
}

/** A trial that read fewer posts says too little. */
const LEAST_POSTS = 5;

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
    if (posts < LEAST_POSTS || trial.outputTokens === 0) continue;
    const findings = trial.parts.reduce((n, p) => n + p.rows.length, 0);
    // What a part that failed was charged is in the tokens too, so its posts count for them; those whose turn never came don't.
    const tried = new Set(trial.parts.flatMap((p) => (p.state === 'not_reached' ? readIn(p) : p.posts))).size;
    return { findingsPerPost: findings / posts, outputTokensPerPost: trial.outputTokens / tried };
  }
  return null;
}
