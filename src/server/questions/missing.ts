// Reading the parts of a question that weren't read (#109), and what that costs at most. It is one more
// job on the same analysis: the posts are split as the first time, and only what wasn't read is asked.

import * as db from '../db.js';
import { analysisSnapshotJson, analysisView, createReadRun, storedParts, type Piece } from '../db/questions.js';
import { runJob } from '../pipeline/runJob.js';
import { readerPosts, sentLength, type ReaderPost } from '../readers/split.js';
import { openRouterKey } from '../secrets.js';
import { parseQuestionSnapshot, type QuestionSnapshot } from '../snapshot.js';
import { appVersion } from '../version.js';
import { valueOf } from '../../shared/snapshotValue.js';
import type { AnalysisView } from '../../shared/questions.js';
import type { Id } from '../../shared/types.js';
import { estimateOf, pricesOf } from './estimate.js';
import { NO_KEY, read } from './job.js';
import type { Work } from './reading.js';
import { questionParts } from './task.js';

export type StartReadResult = { ok: true; runId: Id } | { ok: false; error: string; status: number };

const postsOf = (selectionId: Id): ReaderPost[] => readerPosts(db.listPosts(selectionId, { stage: 'jev' }));

const BUSY = 'This question is being worked on right now.';
const FINISHED = 'This analysis is finished and never changes. For another answer, ask the question again.';
const OTHER_PARTS =
  'The posts of this selection no longer split into the parts that were stored for this question, so the missing ones can’t be read. Ask the question again.';

/** Where to halve: after the post with which the first half holds half of the characters. */
function middle(part: ReaderPost[], { from, to }: Piece): number {
  const lengths = part.slice(from, to).map(sentLength);
  const half = lengths.reduce((a, b) => a + b, 0) / 2;
  let sum = 0;
  const at = lengths.findIndex((length) => (sum += length) >= half);
  return from + Math.min(at + 1, lengths.length - 1);
}

/** The pieces of a part as they are asked now: one whose answer didn't fit is halved, unless it is a single post. */
const piecesNow = (part: ReaderPost[], pieces: Piece[]): Piece[] =>
  pieces.flatMap((p): Piece[] => {
    if (p.state === 'read') return [p];
    if (p.state !== 'cut' || p.to - p.from < 2) return [{ from: p.from, to: p.to, state: 'todo' }];
    const at = middle(part, p);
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
function missingOf(analysisId: Id, selectionId: Id): Missing | null {
  const snapshot = parseQuestionSnapshot(analysisSnapshotJson(analysisId));
  const split = questionParts(snapshot, postsOf(selectionId));
  const stored = storedParts(analysisId);
  if (split.length !== stored.length || stored.some((p, i) => p.posts !== split[i]!.length)) return null;
  return {
    snapshot,
    parts: stored.flatMap((p, i) => (p.state === 'read' ? [] : [{ number: p.number, all: split[i]!, pieces: piecesNow(split[i]!, p.pieces) }])),
  };
}

const workOf = ({ parts }: Missing): Work[] =>
  parts.flatMap(({ number, all, pieces }) => pieces.filter((p) => p.state !== 'read').map(({ from, to }) => ({ part: number, from, to, all })));

/** Why nothing can be read for this analysis now, or what would be. */
function missing(analysisId: Id): { ok: true; missing: Missing; view: AnalysisView } | { ok: false; error: string; status: number } {
  const refuse = (error: string, status = 400) => ({ ok: false as const, error, status });
  const view = analysisView(analysisId);
  if (!view) return refuse('Analysis not found.', 404);
  if (view.status === 'running') return refuse(BUSY, 409);
  if (view.status === 'finished') return refuse(FINISHED, 409);
  const found = missingOf(analysisId, view.selectionId);
  if (!found) return refuse(OTHER_PARTS);
  if (found.parts.length === 0) return refuse('Every post was read. Only the answer can still be written.');
  return { ok: true, missing: found, view };
}

export function startReadJob(analysisId: Id): StartReadResult {
  const got = missing(analysisId);
  if (!got.ok) return got;
  if (!openRouterKey()) return { ok: false, error: NO_KEY, status: 400 };
  const { view } = got;
  const { snapshot, parts } = got.missing;
  const work = workOf(got.missing);
  const posts = work.reduce((n, w) => n + w.to - w.from, 0);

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
export async function readingCost(analysisId: Id): Promise<{ ok: true; costUsd: number | null } | { ok: false; error: string; status: number }> {
  const got = missing(analysisId);
  if (!got.ok) return got;
  const { snapshot } = got.missing;
  const prices = await pricesOf({ reader: valueOf(snapshot.models.reader), reconciler: valueOf(snapshot.models.reconciler) });
  const asked = workOf(got.missing).map((w) => w.all.slice(w.from, w.to));
  return { ok: true, costUsd: estimateOf(snapshot, postsOf(got.view.selectionId), prices, { parts: asked }).costUsd };
}
