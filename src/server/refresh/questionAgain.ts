// Applying a question of the old collection again: the findings of unchanged posts are taken over, and
// only the others are read (docs/adr/0008).

import { getConfig } from '../config.js';
import * as db from '../db.js';
import { readableSet } from '../db/commentEntries.js';
import { resultExists } from '../db/madeFrom.js';
import { inTransaction, mustStillExist } from '../db/parts.js';
import { evidenceOf } from '../questions/view.js';
import { createQuestionRun, storedAnalysis } from '../db/questions.js';
import { setRefreshOf } from '../db/refreshLine.js';
import { takeOver, type TakenPost } from '../db/takenOver.js';
import { collectionRow } from '../combine/read.js';
import { runJob } from '../runs.js';
import { commentsAsked } from '../questions/commentsAsked.js';
import { costWithKnown, pricesOf } from '../questions/estimate.js';
import { postsAskedFor, read, startable, startAnswerJob, toWriteAsBegun, write } from '../questions/job.js';
import { startReadJob } from '../questions/missing.js';
import { amongAsked, chosenPosts, keptPosts } from '../questions/posts.js';
import { originsToRecord } from '../questions/origins.js';
import { refusedStart } from '../models/usageStop.js';
import { READER_WORDING } from '../questions/prompt.js';
import { wholeParts } from '../questions/reading.js';
import { partsInSteps } from '../questions/task.js';
import { PART_POSTS } from '../readers/limits.js';
import { inTurns } from '../readers/turns.js';
import { askedComments, type ReaderPost } from '../readers/split.js';
import { RECONCILER_WORDING } from '../reconciler/prompt.js';
import { checkForRun } from '../scopeCheck/attach.js';
import { warm } from '../scopeCheck/facts.js';
import { checkFor, estimateScopeCheck } from '../scopeCheck/job.js';
import { scopePrices } from '../scopeCheck/prices.js';
import { switchedOff } from '../scopeCheck/switches.js';
import { scopeValues } from '../scopeCheck/values.js';
import { recorded, type QuestionSnapshot } from '../snapshot.js';
import { heldAtStop } from '../stop.js';
import { appVersion } from '../version.js';
import type { Cost } from '../../shared/refresh.js';
import { valueOf } from '../../shared/snapshotValue.js';
import type { Id } from '../../shared/types.js';
import { plus, tokenCost, type NewPosts } from './prices.js';
import { counterpart, gate, nothingKept, projectOf, type Begun, type Chain } from './step.js';
import { takeoverFrom } from './takeover.js';
import type { SpecOf, StoredStep } from './types.js';

/** The name of the collection of an old selection, or else the day it was read. */
function collectionLabel(selectionId: Id): string {
  const id = db.selectionRecord(selectionId)?.collectionId;
  const row = id ? collectionRow(id) : null;
  return row?.name ? `the collection “${row.name}”` : row ? `the collection of ${row.createdAt.slice(0, 10)}` : 'an earlier collection';
}

const pricesFor = (s: QuestionSnapshot) => pricesOf({ reader: valueOf(s.models.reader), reconciler: valueOf(s.models.reconciler) });

/**
 * The most that the check costs which starts beside a question, in dollars and in tokens of the
 * subscription; dollars are null when its price is unknown. `anew` is for the refresh of this
 * selection, whose posts nobody has asked about this question yet.
 */
async function checkCost(selectionId: Id, projectId: Id, s: QuestionSnapshot, anew: boolean): Promise<{ usd: number | null; tokens: number }> {
  const request = { question: valueOf(s.question)!, columns: valueOf(s.columns)! };
  const none = { usd: 0, tokens: 0 };
  if (s.comments || switchedOff(projectOf(projectId)) || (!anew && checkFor(selectionId, request))) return none;
  await warm(selectionId);
  const check = estimateScopeCheck(selectionId, request, ...(await scopePrices(selectionId)));
  if (!check.ok) return none;
  const { limitUsd } = scopeValues(projectId);
  const { costUsd, tokens = 0 } = check.estimate;
  return { usd: costUsd === null ? null : anew ? limitUsd : Math.min(costUsd, limitUsd), tokens };
}

/** The most and the expected of a question whose posts are asked anew, but for those whose findings are kept. */
function bounds(low: number, high: number, { times, share }: NewPosts, known?: { low: number; high: number }): { most: number; expected: number } {
  // The answer is written anew from all findings, of which there can be more than are assumed.
  const most = Math.max(high * Math.max(1, times), known?.high ?? 0);
  return { most, expected: Math.min(most, known ? known.low + low * share : low * times) };
}

/** What applying the question of an old analysis again costs, before anything is known of the new posts; `check` is in it. In the same window the findings of the posts that stayed are there. */
export async function questionCost(oldId: Id, s: QuestionSnapshot, selectionId: Id, projectId: Id, expected: NewPosts, sameWindow: boolean): Promise<Cost & { check: number | null }> {
  const posts = amongAsked(s, (await keptPosts(selectionId)).posts);
  const prices = await pricesFor(s);
  const allNew = await costWithKnown(s, { known: [], posts, of: posts }, prices);
  const check = await checkCost(selectionId, projectId, s, true);
  // With comments nothing is taken over.
  const known = s.comments || !sameWindow ? null : await costWithKnown(s, { known: evidenceOf(oldId), posts: [], of: posts }, prices);
  const { tokens: lowTokens = 0, tokensHigh = 0 } = allNew;
  const onSubscription = bounds(lowTokens, tokensHigh, expected, known ? { low: known.tokens ?? 0, high: known.tokensHigh ?? 0 } : undefined);
  const tokens = tokenCost(onSubscription.most + check.tokens, onSubscription.expected + check.tokens);
  const { costUsd: low, costHighUsd: high } = allNew;
  if (low === null || high === null || (known && known.costHighUsd === null)) return { most: null, expected: null, ...tokens, check: check.usd };
  const usd = bounds(low, high, expected, known ? { low: known.costUsd!, high: known.costHighUsd! } : undefined);
  return { most: plus(usd.most, check.usd), expected: plus(usd.expected, check.usd), ...tokens, check: check.usd };
}

/** The set that the comments step of a selection made. */
const commentSetFor = (chain: Chain, oldSelectionId: Id): Id | null =>
  chain.steps.find((s) => s.spec.kind === 'comments' && s.spec.oldSelectionId === oldSelectionId)?.result?.id ?? null;

/** Goes on with a question that was read in part, or read and not answered. */
function goOnWith(analysisId: Id): Begun | null {
  const view = storedAnalysis(analysisId);
  if (!view) return null;
  if (view.status === 'finished') return { done: true };
  const reading = startReadJob(analysisId);
  if (reading.ok) return { run: reading.runId };
  // An answer from a part of the posts would be written, and paid for, again once the rest is read.
  if (reading.held) return { error: reading.error };
  const answering = startAnswerJob(analysisId, toWriteAsBegun);
  return answering.ok ? { run: answering.runId } : { error: view.postsRead < view.posts ? reading.error : answering.error };
}

/** The findings that the new analysis takes, from the old one and from what this refresh has read already. */
function takenFor(chain: Chain, step: StoredStep, spec: SpecOf<'question'>, snapshot: QuestionSnapshot, posts: ReaderPost[]) {
  const old = takeoverFrom(spec.of.id, snapshot, posts, collectionLabel(spec.oldSelectionId));
  const from: { id: Id; posts: TakenPost[]; everything: boolean }[] = [{ id: spec.of.id, ...old }];
  const taken = new Set(old.posts.map((p) => p.postId));
  // Two analyses can ask the same, such as one whose answer was written again: what the first read isn't read twice.
  for (const { result, label } of chain.steps) {
    if (result?.kind !== 'analysis' || result.id === step.result?.id) continue;
    const more = takeoverFrom(result.id, snapshot, posts.filter((p) => !taken.has(p.postId)), `${label} of the same refresh`, true);
    more.posts.forEach((p) => taken.add(p.postId));
    if (more.posts.length) from.push({ id: result.id, ...more });
  }
  return { from: from.filter((f) => f.posts.length || f.everything), taken, why: taken.size ? null : old.why };
}

/** What is left to read of these posts after what is taken over, and what that costs now. */
async function workOf(chain: Chain, step: StoredStep, spec: SpecOf<'question'>, snapshot: QuestionSnapshot, selectionId: Id, all: ReaderPost[]) {
  const { from: sources, taken, why } = takenFor(chain, step, spec, snapshot, all);
  step.notes = why && !snapshot.comments ? [why] : [];
  const known = sources.flatMap((s) => {
    const now = new Map(s.posts.map((p) => [p.oldPostId, p.postId]));
    return evidenceOf(s.id).flatMap((f) => (now.has(f.postId) ? [{ ...f, postId: now.get(f.postId)! }] : []));
  });
  const posts = all.filter((p) => !taken.has(p.postId));
  const parts = await inTurns(partsInSteps(snapshot, posts));
  const cost = await costWithKnown(snapshot, { known, posts, parts, of: all }, await pricesFor(snapshot));
  const { usd: check } = await checkCost(selectionId, chain.projectId, snapshot, false);
  const { reader, reconciler } = snapshot.models;
  // With no part to read and no finding to write from, no model is asked.
  const asks = parts.length > 0 ? valueOf(reader) : known.length > 0 ? valueOf(reconciler) : undefined;
  return { sources, taken, held: refusedStart(asks), posts, parts, cost, now: { nowUsd: plus(cost.costUsd, check), nowHighUsd: plus(cost.costHighUsd, check) } };
}

export async function beginQuestion(chain: Chain, step: StoredStep, spec: SpecOf<'question'>): Promise<Begun> {
  const before = step.runId ? db.getRun(step.runId)?.analysisId : null;
  const going = before ? goOnWith(before) : null;
  if (going) {
    step.result = { kind: 'analysis', id: before! };
    return going;
  }
  step.result = null;

  const selectionId = counterpart(chain, spec.oldSelectionId);
  if (!selectionId || !db.selectionRecord(selectionId)) return { error: 'The selection of this question is gone.' };
  const nothing = (why: string): Begun => {
    step.notes = [`${why}, so there is nothing to read.`];
    return { done: true };
  };
  if (nothingKept(selectionId)) return nothing('The selection kept no post');
  const old = spec.snapshot;
  const setId = old.comments ? commentSetFor(chain, spec.oldSelectionId) : null;
  const noComments: Begun = { error: 'This question read comments, and they weren’t fetched.' };
  if (old.comments && !setId) return noComments;
  const onlyPosts = old.comments?.only !== undefined;
  /** Both can be deleted during a wait. Without the check a question would be priced without its comments, and could start. */
  const gone = (): Begun | null => {
    mustStillExist('selection', selectionId);
    return setId && !readableSet(setId, selectionId) ? noComments : null;
  };
  const kept = await keptPosts(selectionId);
  const goneWhileRead = gone();
  if (goneWhileRead) return goneWhileRead;
  if (setId && onlyPosts && chosenPosts({ only: undefined, commentedIn: setId }, kept.posts).asked.length === 0) return nothing('None of the posts has a comment');
  const chosen = setId ? { set: setId, onlyPosts } : undefined;
  const allowed = startable(selectionId, chosen);
  if (!allowed.ok) return { error: allowed.error };
  const from = postsAskedFor(selectionId, kept.posts, undefined, chosen);
  if (!from.ok) return { error: from.error };

  const comments = setId ? commentsAsked(setId, selectionId, undefined, onlyPosts, kept.posts) : undefined;
  const { comments: _old, only: _only, origins: _then, ...rest } = old;
  const origins = originsToRecord(selectionId, from.posts, old.origins?.hidden ?? false);
  const snapshot: QuestionSnapshot = {
    ...rest,
    version: origins ? 5 : comments ? 4 : 3,
    wording: recorded(READER_WORDING),
    reconciler: { ...old.reconciler, wording: recorded(RECONCILER_WORDING) },
    limits: {
      partChars: recorded(Math.min(valueOf(old.limits.partChars)!, getConfig().analysis.partChars)),
      partPosts: recorded(Math.min(valueOf(old.limits.partPosts)!, PART_POSTS)),
    },
    ...(comments ? { comments } : {}),
    ...(origins ? { origins } : {}),
  };
  let work: Awaited<ReturnType<typeof workOf>>;
  do {
    work = await workOf(chain, step, spec, snapshot, selectionId, from.posts);
    await heldAtStop();
    const goneWhilePriced = gone();
    if (goneWhilePriced) return goneWhilePriced;
    // The findings of an analysis that was deleted meanwhile can't be taken over, and nobody would read its posts.
  } while (!work.sources.every((s) => resultExists('analysis', s.id)));
  // From here to the stored run nothing may wait, or what was just looked up can be deleted.
  const { sources, taken, held, posts, parts, cost, now } = work;
  if (held) return { error: held };
  const asking = gate(step, now);
  if (asking) return asking;

  const stats = db.emptyStats();
  const [reader, reconciler, prompt] = [valueOf(snapshot.models.reader)!, valueOf(snapshot.models.reconciler), valueOf(snapshot.prompt)];
  stats.appVersion = appVersion();
  stats.models = { planner: '', filter: '', writer: '', jev: '', reader, reconciler };
  stats.funnel.postsAfterJev = from.posts.length;
  if (prompt && !prompt.changed) stats.promptId = prompt.id;
  stats.estimate = { posts: posts.length, requests: parts.length, reused: taken.size, costUsd: cost.costUsd, costHighUsd: cost.costHighUsd };
  stats.reading = { posts: posts.length, postsRead: 0, parts: parts.length, partsFailed: 0, findings: 0 };
  const { runId, analysisId } = inTransaction(() => {
    const made = createQuestionRun({
      projectId: chain.projectId,
      collectionId: allowed.selection.collectionId,
      selectionId,
      stats,
      snapshot,
      parts: parts.map((p) => p.length),
      ...(comments ? { entries: parts.map((p) => p.map((e) => ({ postId: e.postId, comments: askedComments(e) }))) } : {}),
    });
    for (const s of sources) takeOver(made.analysisId, s.id, s.posts, s.everything);
    setRefreshOf('analysis', made.analysisId, spec.of);
    return made;
  });
  checkForRun(runId, selectionId, { question: valueOf(snapshot.question)!, columns: valueOf(snapshot.columns)!, cited: false, off: false, aboutComments: comments !== undefined });
  step.result = { kind: 'analysis', id: analysisId };
  runJob(runId, (ledger) => (parts.length === 0 ? write(ledger, analysisId) : read(ledger, analysisId, snapshot, wholeParts(parts))));
  return { run: runId };
}
