// Asking Jev about the comments of a set: the second step of a fetch, and a job of its own for the
// comments that have no answer yet.

import { getConfig } from '../config.js';
import { commentSetRecord, startRunOfSet } from '../db/comments.js';
import * as db from '../db.js';
import { saveAnswers, threadsToJudge } from '../db/commentAnswers.js';
import { decide } from '../llm.js';
import { failureWords } from '../pipeline/jev.js';
import { runJob } from '../pipeline/runJob.js';
import type { RunLedger } from '../pipeline/runLedger.js';
import { openRouterKey } from '../secrets.js';
import { mapPool } from '../util.js';
import { appVersion } from '../version.js';
import type { Id } from '../../shared/types.js';
import { commentRequests, COMMENTS_WORDING, parseCommentAnswers, type CommentRequest } from './question.js';

/** What stands in the way of asking Jev; null when nothing does. */
export function judgingBlocker(): string | null {
  if (!getConfig().jev.enabled) return 'Jev is switched off in the config file, so it can’t judge comments.';
  if (!openRouterKey()) return 'No OpenRouter key is set, so Jev can’t judge comments. Add one in Setup.';
  return null;
}

/** The requests that are left to send for a set. */
export function requestsOfSet(setId: Id): (CommentRequest & { postId: number })[] {
  const { maxCharsPerPost, maxCharsPerRequest } = getConfig().jev;
  return threadsToJudge(setId).flatMap((thread) =>
    commentRequests(thread, { maxCharsPerPost, maxCharsPerRequest }).map((r) => ({ ...r, postId: thread.postId })),
  );
}

const commentsOf = (request: CommentRequest) => new Set([...request.index.values()].map((v) => v.msgId)).size;

export type StartResult = { ok: true; runId: Id } | { ok: false; error: string; status?: number };

/** Asks Jev, as another run of the set, about the comments that have no answer. */
export function startJudging(setId: Id): StartResult {
  const set = commentSetRecord(setId);
  if (!set) return { ok: false, error: 'Comment set not found.', status: 404 };
  if (set.status === 'being_made' || set.running) return { ok: false, error: 'This comment set is being worked on. Try again when that is done.' };
  const blocked = judgingBlocker();
  if (blocked) return { ok: false, error: blocked };
  if (requestsOfSet(setId).length === 0) return { ok: false, error: 'Every comment of this set that can be judged has an answer.' };
  const stats = db.emptyStats();
  stats.appVersion = appVersion();
  stats.models.jev = getConfig().jev.model;
  const runId = startRunOfSet(setId, stats);
  runJob(runId, (ledger) => judgeInto(ledger, setId));
  return { ok: true, runId };
}

/**
 * Asks about what has no answer and ends the run. The answers of each request are stored as they
 * come, so a cancel or a stopped server keeps them. A request that fails leaves its comments without
 * an answer.
 */
export async function judgeInto(ledger: RunLedger, setId: Id): Promise<void> {
  const requests = requestsOfSet(setId);
  if (requests.length === 0) return ledger.done(null);
  const { model } = getConfig().jev;
  const progress = { comments: requests.reduce((n, r) => n + commentsOf(r), 0), done: 0, without: 0 };
  ledger.phase('judge');
  ledger.commentsJudged({ ...progress }, model);
  ledger.checkpoint();

  let answeredRequests = 0;
  let reason = '';
  await mapPool(requests, Math.max(1, getConfig().llm.maxConcurrency), async (request, i) => {
    if (ledger.cancelRequested()) return;
    let answers: Record<string, unknown> = {};
    try {
      const res = await decide({ model, state: request.state, questions: request.questions });
      ledger.chargeJev(1, res.usage);
      answers = res.answers;
      answeredRequests++;
    } catch (err) {
      reason = failureWords(err);
      ledger.event('jev', 'warn', `Jev request ${i + 1}/${requests.length} failed: ${reason}. Its comments are without an answer.`);
    }
    const read = parseCommentAnswers(answers, request);
    saveAnswers(setId, request.postId, read, model, COMMENTS_WORDING);
    progress.done += commentsOf(request);
    progress.without += new Set(read.filter((a) => !a.answer).map((a) => a.msgId)).size;
    ledger.commentsJudged({ ...progress }, model);
    ledger.checkpoint();
  });

  if (ledger.cancelRequested()) return ledger.cancelled();
  if (answeredRequests === 0) {
    return ledger.fail(
      `Jev couldn’t be asked: every request failed, because ${reason}. The comments are kept. Check the key and the credit in Setup, then ask again on the page of the set.`,
    );
  }
  ledger.done(null);
}
