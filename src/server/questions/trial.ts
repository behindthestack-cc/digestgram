// A trial (#110): the readers and checks of a full run on 20 drawn posts, and no written answer.
// It is a run of its own kind and no analysis.

import { createTrialRun, readIn, saveTrialPiece, trialPosts, trialRecord } from '../db/trials.js';
import * as db from '../db.js';
import { runJob } from '../pipeline/runJob.js';
import type { RunLedger } from '../pipeline/runLedger.js';
import type { ReaderPost } from '../readers/split.js';
import { parseQuestionSnapshot, type QuestionSnapshot } from '../snapshot.js';
import { withDayMarks } from '../db/questions.js';
import { appVersion } from '../version.js';
import { valueOf } from '../../shared/snapshotValue.js';
import type { FindingView } from '../../shared/questions.js';
import type { TrialStatus, TrialView } from '../../shared/trials.js';
import type { Id } from '../../shared/types.js';
import { drawPosts, otherDraw } from './draw.js';
import { trialEstimateOf, type Prices } from './estimate.js';
import { askable } from './job.js';
import { endedEarly, readInto, wholeParts } from './reading.js';
import type { QuestionRequest } from './request.js';
import { snapshotFor } from './snapshotFor.js';
import { questionParts, questionTask } from './task.js';

export type StartTrialResult = { ok: true; runId: Id; trialId: Id } | { ok: false; error: string };

export function startTrialJob(selectionId: Id, request: QuestionRequest & { draw: number }, prices: Prices): StartTrialResult {
  const from = askable(selectionId, request.only);
  if (!from.ok) return from;
  const { selection, project, posts, only } = from;
  const snapshot = snapshotFor(request, project, selectionId, null, only);
  const reader = valueOf(snapshot.models.reader)!;
  const drawn = drawPosts(posts, request.draw);
  const parts = questionParts(snapshot, drawn);

  const stats = db.emptyStats();
  stats.appVersion = appVersion();
  stats.models = { planner: '', filter: '', writer: '', jev: '', reader };
  stats.funnel.postsAfterJev = posts.length;
  const { costUsd, costHighUsd } = trialEstimateOf(snapshot, drawn, prices.reader);
  stats.estimate = { posts: drawn.length, requests: parts.length, reused: 0, costUsd, costHighUsd };
  stats.reading = { posts: drawn.length, postsRead: 0, parts: parts.length, partsFailed: 0, findings: 0 };
  const { runId, trialId } = createTrialRun({
    projectId: project.id,
    collectionId: selection.collectionId,
    selectionId,
    stats,
    snapshot,
    draw: request.draw,
    selectionPosts: posts.length,
    parts: parts.map((p) => p.map((post) => post.postId)),
  });
  runJob(runId, (ledger) => read(ledger, trialId, snapshot, parts));
  return { ok: true, runId, trialId };
}

async function read(ledger: RunLedger, trialId: Id, snapshot: QuestionSnapshot, parts: ReaderPost[][]): Promise<void> {
  const reading = await readInto(ledger, questionTask(snapshot), wholeParts(parts), parts.length, {
    piece: (result, { from, to }) => saveTrialPiece(trialId, result, { from, to }),
  });
  const trial = trialRecord(trialId);
  if (!trial) throw new Error('The selection was deleted while it was read.');
  if (!endedEarly(ledger, reading, trial.parts.flatMap(readIn).length, trial.parts)) ledger.done(null);
}

export function trialView(id: Id): TrialView | null {
  const trial = trialRecord(id);
  const run = trial && db.getRun(trial.runId);
  if (!trial || !run) return null;
  const snapshot = parseQuestionSnapshot(trial.snapshot);
  const running = run.status === 'running';
  const drawn = trial.parts.flatMap((p) => p.posts);
  const posts = trialPosts(drawn);
  const rows = trial.parts.flatMap((p, i) => p.rows.map((row) => ({ ...row, part: i + 1 })));
  const findings: FindingView[] = rows.map((r, i) => {
    const post = r.postId === null ? undefined : posts.get(r.postId);
    return withDayMarks(post?.text, {
      id: i + 1,
      number: i + 1,
      part: r.part,
      excluded: false,
      excludedReason: null,
      channelId: post?.channelId ?? null,
      postId: post?.postId ?? null,
      quote: r.quote,
      readerQuote: r.readerQuote,
      quoteStart: r.quoteStart,
      quoteEnd: r.quoteEnd,
      translation: r.translation,
      verified: r.verified,
      reason: r.reason,
      values: r.values,
      channel: post?.channel ?? null,
      date: post?.date ?? null,
      url: post?.url ?? null,
    });
  });
  const read = trial.parts.flatMap(readIn);
  const found = new Set(rows.map((r) => r.postId));
  const unread = new Map<string, number>();
  for (const part of trial.parts.filter((p) => (running ? p.state === 'failed' : p.state !== 'read'))) {
    const why = part.error ?? (run.status === 'cancelled' ? 'The trial was cancelled before their turn came.' : run.error ?? 'Their turn didn’t come.');
    unread.set(why, (unread.get(why) ?? 0) + part.posts.length - readIn(part).length);
  }
  return {
    id,
    runId: trial.runId,
    status: run.status as TrialStatus,
    error: run.error,
    draw: trial.draw,
    others: otherDraw(trial.selectionPosts, trial.draw),
    selectionPosts: trial.selectionPosts,
    posts: drawn.length,
    postsRead: read.length,
    postsWithFindings: read.filter((p) => found.has(p)).length,
    columns: valueOf(snapshot.columns) ?? [],
    findings,
    silent: read.filter((p) => !found.has(p)).map((p) => posts.get(p)!),
    unread: [...unread].map(([why, n]) => ({ why, posts: n })),
    costUsd: run.stats.cost.totalUsd,
  };
}
