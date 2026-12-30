// Asking a question of a selection: a job, and so a run. It walks nowhere and needs no Telegram.
//
// The most a question can ask for and cost, with the shipped models at their list prices, 8 readers and
// 4 reconciler requests at once, for 74, 160 and 1,015 posts (4, 9 and 80 parts, up to 259, 560 and
// 3,553 findings, one free text column). The estimate's upper ends are about $0.20, $0.36 and $2.07.
// - A reader that never gives a usable answer: at most 10 parts are begun (readers/read.ts), each at
//   most 23 requests and about $0.30: 92, 207 and 230 requests, $1.20, $2.70 and $3. No answer is asked.
// - A reconciler that never gives one: at most 6 runs are begun (reconciler/reconcile.ts), each at most
//   7 requests, and 3 for the writing: 45 requests and about $2.70, at every size.
// - The most there is, were one answer usable and every other cut off, which none of these stops:
//   reading 92, 207 and 1,840 requests ($1.20, $2.70, $24); the answer, with 4 rounds of comparing,
//   122, 248 and 1,452 requests (about $7, $15 and $83).
// - On top of these, the check of the groups (reconciler/requests.ts): one request for every 40 groups of
//   several findings or 100 of their findings, each asked twice at the most and given 8,000 tokens to
//   write: at the most 8, 14 and 90 requests (about $0.20, $0.35 and $2.25). A check that never gives a
//   usable answer: at most 6 of these are begun (about $0.15), at every size.
// A request that got no answer in time may be sent once more (readers only), at a cost nobody knows.

import { getConfig } from '../config.js';
import * as db from '../db.js';
import { analysisSnapshotJson, anythingRead, cannotCount, createAnswerRun, createQuestionRun, finishQuestion, halvePiece, heldBackOf, saveAnswer, savePart, storedAnalysis } from '../db/questions.js';
import { evidenceOf } from './view.js';
import { inTransaction } from '../db/parts.js';
import { mostOutputOf } from '../models/mostOutput.js';
import { onClaude } from '../models/roles.js';
import { refusedStart } from '../models/usageStop.js';
import { runJob, type RunLedger } from '../runs.js';
import { askedComments, type ReaderPost } from '../readers/split.js';
import { resolveOnly } from './only.js';
import { NO_SUCH_SET } from './commentsAsked.js';
import { readableSet } from '../db/commentEntries.js';
import { jevGaveNoAnswer } from '../db/selectionPosts.js';
import { cannotTellOrigins, chosenPosts, keptPosts } from './posts.js';
import { originMaterial } from './origins.js';
import type { OriginMaterial } from '../reconciler/origins.js';
import { reconcile } from '../reconciler/reconcile.js';
import { openRouterKey } from '../secrets.js';
import { parseQuestionSnapshot, recorded, type QuestionSnapshot } from '../snapshot.js';
import { appVersion } from '../version.js';
import { valueOf } from '../../shared/snapshotValue.js';
import { countWords } from '../../shared/words.js';
import type { Id, RunStats } from '../../shared/types.js';
import { ANSWER_FAILED, type Answer } from '../../shared/answers.js';
import { estimating, keptAnswerSizes, pricesOf } from './estimate.js';
import { inTurns } from '../readers/turns.js';
import { measuredByTrial } from './fromTrial.js';
import { promptById, promptRefOf } from './prompts.js';
import type { QuestionRequest } from './request.js';
import type { OnlyPosts } from '../../shared/madeFrom.js';
import { askedPostsLanguage, modelsAsked, reconcilerNow, snapshotFor } from './snapshotFor.js';
import { asking, partsInSteps, questionTask, reconcilerSettings } from './task.js';
import { endedEarly, partsRead, readInto, wholeParts, type Work } from './reading.js';
import { heldAtStop } from '../stop.js';
import { addSpent, modelName, type Spent } from '../../shared/subscription.js';

export type StartQuestionResult = { ok: true; runId: Id; analysisId: Id } | { ok: false; error: string };

const fail = (error: string) => ({ ok: false as const, error });

export const NO_KEY = 'No OpenRouter key is set, so no model can be asked. Add one on the Setup page.';
export const BUSY = 'This question is being worked on right now.';

/** What the reconciler's answers to each request hold. */
const BEGUN = { group: 'group', merge: 'group', names: 'name', check: 'set', write: 'statement' } as const;

/** Why a selection without a surviving post can't be asked. */
function nothingToRead(selectionId: Id): string {
  const unanswered = jevGaveNoAnswer(selectionId);
  return `No post survived this selection, so there is nothing to read.${
    unanswered > 0 ? ` ${countWords(unanswered, 'post is', 'posts are')} without an answer from Jev.` : ''
  } Make a selection with lower thresholds or other criteria.`;
}

const noneWithComments = (cited?: string): string =>
  `${cited === undefined ? 'None of the posts' : `None of the posts that “${cited}” cites`} has comments in this set, so there is nothing to read. Untick “Only the posts with these comments” or choose another set.`;

/** What has to hold of a selection and what is around it, whatever is asked; asked again after every wait. */
export function startable(selectionId: Id, comments?: QuestionRequest['comments']) {
  const selection = db.selectionRecord(selectionId);
  if (!selection) return fail('Selection not found.');
  if (selection.status === 'being_made') return fail('This selection is still being made. Try again when it is done.');
  const project = db.getProject(selection.projectId);
  if (!project) return fail('Project not found.');
  if (!openRouterKey()) return fail('No OpenRouter key is set, so no reader can be asked. Add one on the Setup page.');
  if (comments && !readableSet(comments.set, selectionId)) return fail(NO_SUCH_SET);
  return { ok: true as const, selection, project };
}

/** The same with `only` (#113) resolved: all that can be said before the posts are read. */
function askedFor(selectionId: Id, only?: QuestionRequest['only'], comments?: QuestionRequest['comments']) {
  const from = startable(selectionId, comments);
  if (!from.ok) return from;
  const resolved = only ? resolveOnly(only, selectionId) : null;
  if (resolved && !resolved.ok) return fail(resolved.error);
  return { ...from, only: resolved?.only };
}

/** Of the selection's posts with their origins, those that are asked; or why there are none. */
export function postsAskedFor(selectionId: Id, all: ReaderPost[], only?: OnlyPosts, comments?: QuestionRequest['comments']) {
  const { offered, asked: posts } = chosenPosts({ only, commentedIn: comments?.onlyPosts ? comments.set : null }, all);
  if (offered.length === 0) {
    return fail(only ? `“${only.madeFrom.name}” cites none of the posts, so there is nothing to read.` : nothingToRead(selectionId));
  }
  if (posts.length === 0) return fail(noneWithComments(only?.madeFrom.name));
  return { ok: true as const, offered, posts };
}

/** `work`, during which the selection or the comment set may be deleted: that is said, whatever it made of the work. */
export async function orGone<T>(selectionId: Id, comments: QuestionRequest['comments'], work: () => Promise<T>): Promise<T | ReturnType<typeof fail>> {
  try {
    return await work();
  } catch (err) {
    const now = startable(selectionId, comments);
    if (!now.ok) return now;
    throw err;
  }
}

/**
 * What a question of this selection can be asked of, with `only` (#113) of the posts that result cites;
 * or why it can't be. It waits for the models' prices and the posts, and other requests are answered
 * meanwhile. From its return to the caller's next wait nothing can change, so what shapes the requests
 * is to be read there. The posts stay kept, where the page of the run finds them.
 */
export async function askableInTurns(selectionId: Id, request: QuestionRequest) {
  const before = askedFor(selectionId, request.only, request.comments);
  if (!before.ok) return before;
  const { only } = before;
  const models = modelsAsked(request.models);
  const waited = await orGone(selectionId, request.comments, async () => {
    const [prices, kept] = await Promise.all([pricesOf(models), keptPosts(selectionId)]);
    return { ok: true as const, prices, kept, language: await askedPostsLanguage(request, before.project, kept, only) };
  });
  if (!waited.ok) return waited;
  const now = startable(selectionId, request.comments);
  if (!now.ok) return now;
  const asked = postsAskedFor(selectionId, waited.kept.posts, only, request.comments);
  return asked.ok ? { ...now, ...asked, ...waited, models, only } : asked;
}

/** A question that is worked out and priced, and not yet stored. */
export interface Prepared {
  ok: true;
  selectionId: Id;
  request: QuestionRequest;
  snapshot: QuestionSnapshot;
  parts: ReaderPost[][];
  stats: RunStats;
  /** The prompt it was made from is one about comments. */
  aboutComments: boolean;
}

export async function prepareQuestion(selectionId: Id, request: QuestionRequest): Promise<Prepared | ReturnType<typeof fail>> {
  const from = await askableInTurns(selectionId, request);
  if (!from.ok) return from;
  const { project, posts, offered, only, models, prices, kept, language } = from;

  // Everything that shapes the requests is read here, in one moment: project, config and trials can change meanwhile.
  const asked = promptRefOf(request, project);
  if (!asked.ok) return fail(asked.error);
  const snapshot = snapshotFor(request, project, selectionId, asked.prompt, only, offered, language, models);
  const measured = measuredByTrial(selectionId, snapshot);
  const concurrency = getConfig().llm.maxConcurrency;
  const aboutComments = Boolean(asked.prompt && promptById(asked.prompt.id)?.needsComments);

  return orGone(selectionId, request.comments, async () => {
    const answer = await keptAnswerSizes(kept, snapshot, measured);
    const parts = await inTurns(partsInSteps(snapshot, posts));
    const { costUsd, costHighUsd } = await inTurns(estimating(snapshot, posts, prices, { parts, answer, measured, concurrency }));

    const stats = db.emptyStats();
    stats.appVersion = appVersion();
    stats.models = { planner: '', filter: '', writer: '', jev: '', reader: models.reader, reconciler: valueOf(snapshot.models.reconciler) };
    stats.funnel.postsAfterJev = posts.length;
    if (asked.prompt && !asked.prompt.changed) stats.promptId = asked.prompt.id;
    stats.estimate = { posts: posts.length, requests: parts.length, reused: 0, costUsd, costHighUsd };
    stats.reading = { posts: posts.length, postsRead: 0, parts: parts.length, partsFailed: 0, findings: 0 };
    return { ok: true as const, selectionId, request, snapshot, parts, stats, aboutComments };
  });
}

/** What the scope check of a question is made from. */
export interface CheckAsked {
  question: string;
  columns: QuestionRequest['columns'];
  /** Read only the posts a result cites. */
  cited: boolean;
  /** Switched off for this one question. */
  off: boolean;
  /** The prompt it is based on needs comments. */
  aboutComments: boolean;
}

/** Starts the scope check beside a question's run; whoever starts a question hands it in (ADR 0010). */
export type StartCheck = (runId: Id, selectionId: Id, asked: CheckAsked) => void;

/** Stores a prepared question and starts its run, in the moment it is called: what was deleted meanwhile is said. */
export function startQuestion({ selectionId, request, snapshot, parts, stats, aboutComments }: Prepared, startCheck: StartCheck): StartQuestionResult {
  const from = startable(selectionId, request.comments);
  if (!from.ok) return from;
  const held = refusedStart(valueOf(snapshot.models.reader));
  if (held) return fail(held);
  const { selection, project } = from;
  const { runId, analysisId } = createQuestionRun({
    projectId: project.id,
    collectionId: selection.collectionId,
    selectionId,
    stats,
    snapshot,
    parts: parts.map((p) => p.length),
    ...(snapshot.comments ? { entries: parts.map((p) => p.map((entry) => ({ postId: entry.postId, comments: askedComments(entry) }))) } : {}),
  });
  startCheck(runId, selectionId, { question: request.question, columns: request.columns, cited: snapshot.only !== undefined, off: request.scopeCheck === false, aboutComments });
  runJob(runId, (ledger) => read(ledger, analysisId, snapshot, wholeParts(parts)));
  return { ok: true, runId, analysisId };
}

/**
 * Reads the given parts or pieces and writes the answer: the job of a new question, and of reading what
 * is missing of one. Where nothing was newly read, an answer that is there stays as it is.
 */
export async function read(ledger: RunLedger, analysisId: Id, snapshot: QuestionSnapshot, work: Work[]): Promise<void> {
  const of = storedAnalysis(analysisId)!.parts.length;
  const reading = await readInto(ledger, questionTask(snapshot), work, of, {
    halved: (piece, at) => halvePiece(analysisId, piece.part, piece, at),
    piece: (result, piece) => savePart(analysisId, result, piece),
  });
  const view = storedAnalysis(analysisId);
  if (!view) throw new Error('The selection was deleted while it was read.');
  // After a cancel, a refused key or when nothing was read, the reconciler isn't asked.
  if (endedEarly(ledger, reading, view.postsRead, view.parts)) return;
  await write(ledger, analysisId);
}

/**
 * Writes the answer from what was read and ends the run. With every post read, that finishes the
 * analysis. With no finding to write from, no model is asked. `origins` is what it is told of them, where the
 * caller has counted it already.
 */
export async function write(ledger: RunLedger, analysisId: Id, origins?: OriginMaterial): Promise<void> {
  const snapshot = parseQuestionSnapshot(analysisSnapshotJson(analysisId));
  const view = storedAnalysis(analysisId);
  if (!view) throw new Error('The selection was deleted while its answer was written.');
  const gone = cannotCount(analysisId);
  if (gone) return ledger.fail(`${ANSWER_FAILED} ${gone}`);
  const findings = evidenceOf(analysisId);
  let answer: Answer = { sections: [], groups: [], names: [] };
  let spent: Spent = { costUsd: 0 };
  if (findings.length > 0) {
    const settings = reconcilerSettings(snapshot);
    ledger.phase('reconcile');
    ledger.event('llm', 'info', `Writing the answer from ${countWords(findings.length, 'finding', 'findings')} with ${modelName(settings.model)}`);
    const written = await reconcile(
      asking(snapshot),
      findings,
      { read: view.postsRead, ...(view.comments ? { comments: view.comments } : {}), origins: origins ?? originMaterial(analysisId, snapshot) },
      { ...settings, concurrency: Math.max(1, getConfig().llm.maxConcurrency), mostOutput: await mostOutputOf(settings.model) },
      {
        cancelled: () => ledger.cancelRequested(),
        skipped: (stage, why) => ledger.event('llm', 'warn', `A request of the reconciler about ${BEGUN[stage]}s got no usable answer, and ${stage === 'check' ? 'their findings stand alone' : 'what it was about goes on as it is'}: ${why}`),
        checked: (sets, takenOut) =>
          ledger.event('llm', 'info', `Checked ${countWords(sets, 'set', 'sets')} of findings that seemed to say the same: ${countWords(takenOut, 'finding was', 'findings were')} taken out`),
        cutOff(stage, came, halved) {
          const next = halved ? 'what it was about is halved' : stage === 'check' ? 'its findings stand alone' : 'what it was about goes on as it is';
          ledger.event(
            'llm',
            'warn',
            `The reconciler’s answer was cut off after ${came.chars.toLocaleString('en-US')} characters with ${countWords(came.begun, BEGUN[stage], `${BEGUN[stage]}s`)} begun; ${next}`,
          );
        },
        charge(usage) {
          spent = addSpent(spent, usage);
          ledger.chargeChat(1, usage);
          ledger.checkpoint();
        },
      },
    );
    if (!written.ok) return written.cancelled ? ledger.cancelled() : ledger.fail(`${ANSWER_FAILED} ${written.error}`);
    answer = written.answer;
  }
  await heldAtStop(); // it marks the analysis as finished
  inTransaction(() => {
    saveAnswer(analysisId, {
      ...answer,
      from: findings.length,
      heldBack: heldBackOf(analysisId),
      daysChecked: true,
      model: findings.length > 0 ? view.reconciler : null,
      writtenAt: new Date().toISOString(),
      ...spent,
    });
    if (view.postsRead === view.posts) finishQuestion(analysisId);
  });
  // An answer written alone, or again, read no post.
  ledger.done(ledger.stats.reading ? partsRead(ledger.stats) : 'The answer is written');
}

/** The run's numbers for asking the reconciler alone. */
function writingStats(snapshot: QuestionSnapshot): RunStats {
  const stats = db.emptyStats();
  stats.appVersion = appVersion();
  stats.models = { planner: '', filter: '', writer: '', jev: '', reconciler: valueOf(snapshot.models.reconciler) };
  stats.writingOnly = true;
  return stats;
}

/** The snapshot and the run's numbers for asking the reconciler about an analysis, with its settings of now. */
export function toWriteWith(analysisId: Id): { snapshot: QuestionSnapshot; stats: RunStats } {
  const old = parseQuestionSnapshot(analysisSnapshotJson(analysisId));
  // The user's own instructions stay, and their own model; otherwise the model is the one set now.
  const now = reconcilerNow(valueOf(old.reconciler.ownModel) ? valueOf(old.models.reconciler) : undefined);
  const snapshot = {
    ...old,
    models: { ...old.models, reconciler: now.model },
    reconciler: { instructions: old.reconciler.instructions, ownModel: onClaude() ? recorded(false) : old.reconciler.ownModel, ...now.settings },
  };
  return { snapshot, stats: writingStats(snapshot) };
}

/** The same with the settings it was begun with, whatever is set now: for a refresh, whose models were chosen when it was planned. */
export function toWriteAsBegun(analysisId: Id): ReturnType<typeof toWriteWith> {
  const snapshot = parseQuestionSnapshot(analysisSnapshotJson(analysisId));
  return { snapshot, stats: writingStats(snapshot) };
}

export type StartAnswerResult = { ok: true; runId: Id } | { ok: false; error: string; status: number };

/** Asks the reconciler alone for an analysis whose answer is missing. The readers aren't asked again. */
export function startAnswerJob(analysisId: Id, toWrite = toWriteWith): StartAnswerResult {
  const refuse = (error: string, status = 400): StartAnswerResult => ({ ok: false, error, status });
  const view = storedAnalysis(analysisId);
  if (!view) return refuse('Analysis not found.', 404);
  if (view.status === 'running') return refuse(BUSY, 409);
  if (view.status === 'finished' || view.answer) return refuse('Its answer is written already. For a new one, ask the question again.', 409);
  if (!anythingRead(analysisId)) return refuse('No post was read, so there is nothing to write an answer from.');
  const gone = cannotCount(analysisId) ?? cannotTellOrigins(analysisId);
  if (gone) return refuse(gone);
  const project = db.getProject(view.projectId);
  if (!project) return refuse('Project not found.', 404);
  if (evidenceOf(analysisId).length > 0 && !openRouterKey()) return refuse(NO_KEY);

  const { snapshot: changed, stats } = toWrite(analysisId);
  const held = evidenceOf(analysisId).length > 0 ? refusedStart(valueOf(changed.models.reconciler)) : null;
  if (held) return refuse(held);
  const runId = createAnswerRun(analysisId, stats, changed);
  if (!runId) return refuse(BUSY, 409);
  runJob(runId, (ledger) => write(ledger, analysisId));
  return { ok: true, runId };
}
