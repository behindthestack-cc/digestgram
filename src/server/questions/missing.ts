// Reading the parts of a question that weren't read (#109), and what that costs at most. It is one more
// job on the same analysis: the posts are split as the first time, and only what wasn't read is asked.

import * as db from '../db.js';
import { analysisSnapshotJson, commentsDeleted, createReadRun, storedAnalysis, type StoredAnalysis, type Piece } from '../db/questions.js';
import { runJob } from '../runs.js';
import { refusedStart, subscriptionUnusable } from '../models/usageStop.js';
import { halfway, type ReaderPost } from '../readers/split.js';
import { PARTS_NO_LONGER_FIT, partsWithPosts, postsAsked } from './posts.js';
import { openRouterKey } from '../secrets.js';
import { parseQuestionSnapshot, type QuestionSnapshot } from '../snapshot.js';
import { appVersion } from '../version.js';
import { MISSING_PARTS_GONE } from '../../shared/analysisWords.js';
import { valueOf } from '../../shared/snapshotValue.js';
import type { CostRange } from '../../shared/questionForm.js';
import type { Id } from '../../shared/types.js';
import { estimateOf, pricesOf } from './estimate.js';
import { BUSY, NO_KEY, read } from './job.js';
import type { Work } from './reading.js';

export type StartReadResult =
  | { ok: true; runId: Id }
  /** `held`: the reader can be asked later. */
  | { ok: false; error: string; status: number; held?: true };

const FINISHED = 'This analysis is finished and never changes. For another answer, ask the question again.';
const OTHER_PARTS = `${PARTS_NO_LONGER_FIT}, so the missing ones can’t be read. Ask the question again.`;

/** The pieces of a part as they are asked now: one whose answer didn't fit is halved, unless it is a single post. */
const piecesNow = (part: ReaderPost[], pieces: Piece[]): Piece[] =>
  pieces.flatMap((p): Piece[] => {
    if (p.state === 'read') return [p];
    if (p.state !== 'cut' || p.to - p.from < 2) return [{ from: p.from, to: p.to, state: 'todo' }];
    const at = halfway(part, p);
    return [
      { from: p.from, to: at, state: 'todo' },
      { from: at, to: p.to, state: 'todo' },
    ];
  });

interface Missing {
  snapshot: QuestionSnapshot;
  parts: { number: number; all: ReaderPost[]; pieces: Piece[] }[];
}

/** The parts that weren't read, with their posts; null when the posts don't split as they did. */
function missingOf(analysisId: Id): Missing | null {
  const snapshot = parseQuestionSnapshot(analysisSnapshotJson(analysisId));
  const parts = partsWithPosts(analysisId, snapshot);
  if (!parts) return null;
  return {
    snapshot,
    parts: parts.flatMap(({ state, number, all, pieces }) => (state === 'read' ? [] : [{ number, all, pieces: piecesNow(all, pieces) }])),
  };
}

const workOf = ({ parts }: Missing): Work[] =>
  parts.flatMap(({ number, all, pieces }) => pieces.filter((p) => p.state !== 'read').map(({ from, to }) => ({ part: number, from, to, all })));

/** Why nothing can be read for this analysis now, or what would be. */
function missing(analysisId: Id): { ok: true; missing: Missing; view: StoredAnalysis } | { ok: false; error: string; status: number } {
  const refuse = (error: string, status = 400) => ({ ok: false as const, error, status });
  const view = storedAnalysis(analysisId);
  if (!view) return refuse('Analysis not found.', 404);
  if (view.status === 'running') return refuse(BUSY, 409);
  if (view.status === 'finished') return refuse(FINISHED, 409);
  if (commentsDeleted(analysisId)) return refuse(MISSING_PARTS_GONE);
  const found = missingOf(analysisId);
  if (!found) return refuse(OTHER_PARTS);
  if (found.parts.length === 0) return refuse('Every post was read. Only the answer can still be written.');
  return { ok: true, missing: found, view };
}

/** Why the models that the analysis began with can't be asked now, where one is on the Claude subscription. */
export async function missingUnusable(analysisId: Id): Promise<string | null> {
  const got = missing(analysisId);
  if (!got.ok) return null;
  const { models } = got.missing.snapshot;
  return subscriptionUnusable([valueOf(models.reader)!, valueOf(models.reconciler)!]);
}

export function startReadJob(analysisId: Id): StartReadResult {
  const got = missing(analysisId);
  if (!got.ok) return got;
  if (!openRouterKey()) return { ok: false, error: NO_KEY, status: 400 };
  const { view } = got;
  const held = refusedStart(view.reader);
  if (held) return { ok: false, error: held, status: 400, held: true };
  const { snapshot, parts } = got.missing;
  const work = workOf(got.missing);
  // With comments a post stands in the work once for each of its entries.
  const posts = new Set(work.flatMap((w) => w.all.slice(w.from, w.to).map((entry) => entry.postId))).size;

  const stats = db.emptyStats();
  stats.appVersion = appVersion();
  stats.models = { planner: '', filter: '', writer: '', jev: '', reader: view.reader, reconciler: valueOf(snapshot.models.reconciler) };
  stats.funnel.postsAfterJev = posts;
  stats.reading = { posts, postsRead: 0, parts: work.length, partsFailed: 0, findings: 0 };
  const runId = createReadRun(analysisId, stats, parts);
  if (!runId) return { ok: false, error: BUSY, status: 409 };
  runJob(runId, (ledger) => read(ledger, analysisId, snapshot, work));
  return { ok: true, runId };
}

/** What reading the missing parts and writing the answer anew costs, by the estimate of a question; null when unknown. */
export async function readingCost(analysisId: Id): Promise<({ ok: true } & CostRange) | { ok: false; error: string; status: number }> {
  const got = missing(analysisId);
  if (!got.ok) return got;
  const { snapshot } = got.missing;
  const prices = await pricesOf({ reader: valueOf(snapshot.models.reader), reconciler: valueOf(snapshot.models.reconciler) });
  const asked = workOf(got.missing).map((w) => w.all.slice(w.from, w.to));
  const { costUsd, costHighUsd, tokens, tokensHigh } = estimateOf(snapshot, postsAsked(snapshot, got.view.selectionId), prices, { parts: asked });
  return { ok: true, costUsd, costHighUsd, ...(tokensHigh ? { tokens, tokensHigh } : {}) };
}
