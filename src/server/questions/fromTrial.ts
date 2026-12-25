// What a trial of the same question on the same selection says about a full run (#130): how many
// findings a post and a comment have, and how much the reader writes, thinking included.

import { setComments } from '../db/commentEntries.js';
import { finishedTrials, readIn } from '../db/trials.js';
import { parseQuestionSnapshot, type QuestionSnapshot } from '../snapshot.js';
import type { Id } from '../../shared/types.js';
import { findingsByLength, findingTokens } from './assumed.js';
import type { FindingRow } from './answer.js';
import { asking } from './task.js';

export interface Measured {
  /** Null where the trial read too few posts to say. */
  findingsPerPost: number | null;
  outputTokensPerPost: number;
  /** Where comments were read too (#125). */
  withComments?: {
    /** The findings of comments, as a multiple of those that comments of their length are known to give; null where too few were read. */
    findings: number | null;
    /** What the reader wrote beside its findings, as a share of what it was given. */
    thinkingShare: number | null;
  };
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
  ) + JSON.stringify(s.only ?? null) + (s.origins?.hidden ? 'hidden' : '') + (s.comments ? s.comments.setId + (s.comments.only ? JSON.stringify(s.comments.only.posts) : '') : '');

/** The findings that a comment under these posts is known to give by its length, on average. */
function knownPerComment(setId: Id, posts: Set<number>): number {
  const stored = setComments(setId);
  const asked = [...posts].flatMap((id) => stored.get(id) ?? []).filter((c) => !c.context && c.text.trim());
  return asked.reduce((n, c) => n + findingsByLength(c, 'measured'), 0) / asked.length;
}

function thinkingShare(snapshot: QuestionSnapshot, { inputTokens, outputTokens }: { inputTokens: number; outputTokens: number }, rows: FindingRow[]): number | null {
  if (inputTokens === 0) return null;
  const { columns } = asking(snapshot);
  const findings = rows.reduce((n, r) => n + findingTokens(columns, r, { post: 1, ...(r.commentMsgId === undefined ? {} : { comment: 1 }) }), 0);
  return Math.max(0, outputTokens - findings) / inputTokens;
}

export function measuredByTrial(selectionId: Id, snapshot: QuestionSnapshot): Measured | null {
  const asked = askedOf(snapshot);
  for (const trial of finishedTrials(selectionId)) {
    if (askedOf(parseQuestionSnapshot(trial.snapshot)) !== asked) continue;
    const posts = new Set(trial.parts.flatMap(readIn));
    const comments = trial.parts.reduce((n, p) => n + (p.comments?.read ?? 0), 0);
    if ((posts.size < LEAST_POSTS && comments < LEAST_COMMENTS) || trial.outputTokens === 0) continue;
    const rows = trial.parts.flatMap((p) => p.rows);
    const ofComments = rows.filter((r) => r.commentMsgId !== undefined).length;
    // What a part that failed was charged is in the tokens too, so its posts count for them; those whose turn never came don't.
    const tried = new Set(trial.parts.flatMap((p) => (p.state === 'not_reached' ? readIn(p) : p.posts))).size;
    return {
      findingsPerPost: posts.size < LEAST_POSTS ? null : (rows.length - ofComments) / posts.size,
      outputTokensPerPost: trial.outputTokens / tried,
      ...(snapshot.comments
        ? {
            withComments: {
              findings: comments < LEAST_COMMENTS ? null : ofComments / (comments * knownPerComment(snapshot.comments.setId, posts)),
              thinkingShare: thinkingShare(snapshot, trial, rows),
            },
          }
        : {}),
    };
  }
  return null;
}
