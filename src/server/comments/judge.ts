// Asking Jev about the comments of a set: the second step of a fetch, and a job of its own for the
// comments that have no answer yet.

import { getConfig } from '../config.js';
import { commentSetRecord, startRunOfSet } from '../db/comments.js';
import * as db from '../db.js';
import { saveAnswers, threadsToJudge, type Asking } from '../db/commentAnswers.js';
import { insertQuestions, questionsOfSet, rememberQuestions } from '../db/commentQuestions.js';
import { inTransaction } from '../db/parts.js';
import { decide } from '../llm.js';
import { failureWords } from '../pipeline/jev.js';
import { runJob } from '../pipeline/runJob.js';
import type { RunLedger } from '../pipeline/runLedger.js';
import type { RunStatsView } from '../runs.js';
import { openRouterKey } from '../secrets.js';
import { mapPool } from '../util.js';
import { appVersion } from '../version.js';
import { MAX_QUESTIONS, questionProblem, sameQuestion, tidied, type QuestionDraft } from '../../shared/commentQuestions.js';
import { countWords } from '../../shared/words.js';
import type { Id } from '../../shared/types.js';
import { commentRequests, COMMENTS_WORDING, parseCommentAnswers, type CommentRequest } from './question.js';

/** What stands in the way of asking Jev; null when nothing does. */
export function judgingBlocker(): string | null {
  if (!getConfig().jev.enabled) return 'Jev is switched off in the config file, so it can’t judge comments.';
  if (!openRouterKey()) return 'No OpenRouter key is set, so Jev can’t judge comments. Add one in Setup.';
  return null;
}

/** The requests that are left to send for a set. */
export function requestsOfSet(setId: Id, asking?: Asking): (CommentRequest & { postId: number })[] {
  const { maxCharsPerPost, maxCharsPerRequest } = getConfig().jev;
  return threadsToJudge(setId, asking).flatMap((thread) =>
    commentRequests(thread, { maxCharsPerPost, maxCharsPerRequest }).map((r) => ({ ...r, postId: thread.postId })),
  );
}

/** The comments of one request, each named so that no other post's comment has the same name. */
const commentsOf = (request: CommentRequest & { postId: number }) => [...new Set([...request.index.values()].map((v) => `${request.postId}/${v.msgId}`))];

/** How many comments these requests ask about. One with questions of the user stands in two of them. */
export const commentsIn = (requests: (CommentRequest & { postId: number })[]) => new Set(requests.flatMap(commentsOf)).size;

export type StartResult = { ok: true; runId: Id } | { ok: false; error: string; status?: number };

/** A set that another run may ask Jev about, or why none may. */
function freeSet(setId: Id): Extract<StartResult, { ok: false }> | { ok: true; selectionId: Id } {
  const set = commentSetRecord(setId);
  if (!set) return { ok: false, error: 'Comment set not found.', status: 404 };
  if (set.status === 'being_made' || set.running) return { ok: false, error: 'This comment set is being worked on. Try again when that is done.' };
  const blocked = judgingBlocker();
  if (blocked) return { ok: false, error: blocked };
  return { ok: true, selectionId: set.selectionId };
}

/** A run of the set that asks Jev; its work is started once it is stored. */
function storeRun(setId: Id): Id {
  const stats = db.emptyStats();
  stats.appVersion = appVersion();
  stats.models.jev = getConfig().jev.model;
  return startRunOfSet(setId, stats);
}

/** Asks Jev, as another run of the set, about the comments that have no answer. */
export function startJudging(setId: Id): StartResult {
  const set = freeSet(setId);
  if (!set.ok) return set;
  if (requestsOfSet(setId).length === 0) return { ok: false, error: 'Every comment of this set that can be judged has an answer.' };
  const runId = storeRun(setId);
  runJob(runId, (ledger) => judgeInto(ledger, setId));
  return { ok: true, runId };
}

/** The question a user wants to add to a set, or why it can't be added. */
export function questionToAdd(setId: Id, draft: QuestionDraft): { ok: true; question: QuestionDraft } | Extract<StartResult, { ok: false }> {
  if (!commentSetRecord(setId)) return { ok: false, error: 'Comment set not found.', status: 404 };
  const question = tidied(draft);
  const problem = questionProblem(question, 'The question');
  if (problem) return { ok: false, error: problem };
  const there = questionsOfSet(setId);
  if (there.some((q) => sameQuestion(q, question))) return { ok: false, error: 'This set has this question already, so nothing is asked again.' };
  if (there.length >= MAX_QUESTIONS) return { ok: false, error: `A set has at most ${MAX_QUESTIONS} questions, and this one has them all. Fetch again to ask others.` };
  return { ok: true, question };
}

/**
 * Adds a question to a set and asks it, and only it, about every comment that can be judged. Nothing
 * that the set holds changes: it gains a question and its answers (ADR 0004).
 */
export function addQuestion(setId: Id, draft: QuestionDraft): StartResult {
  const checked = questionToAdd(setId, draft);
  if (!checked.ok) return checked;
  const set = freeSet(setId);
  if (!set.ok) return set;
  if (threadsToJudge(setId, { only: ['new'], extra: { ...checked.question, id: 'new' } }).length === 0) {
    return { ok: false, error: 'This set has no comment that Jev can be asked about.' };
  }
  // Together, so that no question stays that nobody asked: adding it again would be refused.
  const { questionId, runId } = inTransaction(() => {
    insertQuestions(setId, [checked.question]);
    const questions = questionsOfSet(setId);
    rememberQuestions(set.selectionId, questions);
    return { questionId: questions.at(-1)!.id, runId: storeRun(setId) };
  });
  runJob(runId, (ledger) => judgeInto(ledger, setId, [questionId]));
  return { ok: true, runId };
}

/** What a run of comments did: a fetch, which may have judged too, or a judgement alone. */
function commentsDone({ comments, judging }: RunStatsView): string {
  const judged = judging ? `${(judging.done - judging.without).toLocaleString('en-US')} of ${countWords(judging.comments, 'comment')}` : null;
  if (!comments) return `Jev judged ${judged}`;
  return `Comments fetched: ${countWords(comments.read, 'comment')}, ${countWords(comments.done, 'post')} done${judged ? `; Jev judged ${judged}` : ''}`;
}

/** Ends a run of comments. */
export function endComments(ledger: RunLedger): void {
  const { comments, judging, cost } = ledger.stats;
  // A fetch that asked no model tells no cost.
  ledger.done(commentsDone(ledger.stats), { cost: !comments || !!judging || cost.totalUsd > 0 });
}

/**
 * Asks about what has no answer and ends the run. The answers of each request are stored as they
 * come, so a cancel or a stopped server keeps them. A request that fails leaves what it asked without
 * an answer.
 */
export async function judgeInto(ledger: RunLedger, setId: Id, only?: string[]): Promise<void> {
  const requests = requestsOfSet(setId, { only });
  if (requests.length === 0) return endComments(ledger);
  const { model } = getConfig().jev;
  const progress = { comments: commentsIn(requests), done: 0, without: 0 };
  // A comment is done when every request it stands in is back, and without an answer when one of them brought none.
  const waiting = new Map<string, number>();
  for (const comment of requests.flatMap(commentsOf)) waiting.set(comment, (waiting.get(comment) ?? 0) + 1);
  const unanswered = new Set<string>();
  // How far Jev is, and which model is asked.
  const countProgress = () =>
    ledger.count((stats) => {
      stats.judging = { ...progress };
      stats.models.jev = model;
    });
  ledger.phase('judge');
  countProgress();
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
      ledger.event('jev', 'warn', `Jev request ${i + 1}/${requests.length} failed: ${reason}. What it asked is without an answer.`);
    }
    const read = parseCommentAnswers(answers, request);
    saveAnswers(setId, request.postId, read, model, COMMENTS_WORDING);
    for (const a of read) if (!a.answer) unanswered.add(`${request.postId}/${a.msgId}`);
    for (const comment of commentsOf(request)) {
      waiting.set(comment, waiting.get(comment)! - 1);
      if (waiting.get(comment) !== 0) continue;
      progress.done++;
      if (unanswered.has(comment)) progress.without++;
    }
    countProgress();
    ledger.checkpoint();
  });

  if (ledger.cancelRequested()) return ledger.cancelled();
  if (answeredRequests === 0) {
    return ledger.fail(
      `Jev couldn’t be asked: every request failed, because ${reason}. The comments are kept. Check the key and the credit in Setup, then ask again on the page of the set.`,
    );
  }
  endComments(ledger);
}
