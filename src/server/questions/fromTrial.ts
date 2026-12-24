// What a trial of the same question on the same selection says about a full run (#130): how many
// findings a post has and how much the reader writes for one, thinking included.

import { finishedTrials, type TrialPart } from '../db/trials.js';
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
  ) + JSON.stringify(s.only ?? null);

export function measuredByTrial(selectionId: Id, snapshot: QuestionSnapshot): Measured | null {
  const asked = askedOf(snapshot);
  for (const trial of finishedTrials(selectionId)) {
    if (askedOf(parseQuestionSnapshot(trial.snapshot)) !== asked) continue;
    const read = trial.parts.filter((p: TrialPart) => p.state === 'read');
    const posts = read.reduce((n, p) => n + p.posts.length, 0);
    if (posts < LEAST_POSTS || trial.outputTokens === 0) continue;
    const findings = read.reduce((n, p) => n + p.rows.length, 0);
    // What a part that failed was charged is in the tokens too, so every post of the trial counts for them.
    const tried = trial.parts.reduce((n, p) => n + p.posts.length, 0);
    return { findingsPerPost: findings / posts, outputTokensPerPost: trial.outputTokens / tried };
  }
  return null;
}
