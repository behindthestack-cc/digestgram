// A trial (#110): the readers and checks of a full run on 20 drawn posts, and no written answer.
// It is a run of its own kind and no analysis.

import { mixingOf } from './origins.js';
import { completeFindings } from './view.js';
import { createTrialRun, readIn, saveTrialPiece, trialPosts, trialRecord } from '../db/trials.js';
import * as db from '../db.js';
import { runJob, type RunLedger } from '../runs.js';
import { askedComments, type ReaderPost } from '../readers/split.js';
import { parseQuestionSnapshot, type QuestionSnapshot } from '../snapshot.js';
import { originsOfSelection } from '../db/combined.js';
import type { StoredFinding } from '../db/questions.js';
import { appVersion } from '../version.js';
import { valueOf } from '../../shared/snapshotValue.js';
import type { CommentAuthor, FindingView } from '../../shared/questions.js';
import { commentsByMsg, commentUrl } from '../db/commentEntries.js';
import type { TrialPost, TrialStatus, TrialView } from '../../shared/trials.js';
import type { Id, RunStats } from '../../shared/types.js';
import { drawing, otherDraw } from './draw.js';
import { trialEstimateOf } from './estimate.js';
import { refusedStart } from '../models/usageStop.js';
import { askableInTurns, orGone, startable } from './job.js';
import { endedEarly, partsRead, readInto, wholeParts } from './reading.js';
import type { QuestionRequest } from './request.js';
import { inTurns } from '../readers/turns.js';
import { snapshotFor } from './snapshotFor.js';
import { questionParts, questionTask } from './task.js';
import { tokensOf } from '../../shared/subscription.js';

export type StartTrialResult = { ok: true; runId: Id; trialId: Id } | { ok: false; error: string };

/** A trial that is drawn and priced, and not yet stored. */
export interface PreparedTrial {
  ok: true;
  selectionId: Id;
  comments: QuestionRequest['comments'];
  draw: number;
  selectionPosts: number;
  snapshot: QuestionSnapshot;
  parts: ReaderPost[][];
  stats: RunStats;
}

/** The first of the two steps of a start, as of a question (job.ts). */
export async function prepareTrial(selectionId: Id, request: QuestionRequest & { draw: number }): Promise<PreparedTrial | { ok: false; error: string }> {
  const from = await askableInTurns(selectionId, request);
  if (!from.ok) return from;
  const { project, posts, offered, only, models, prices, language } = from;
  const snapshot = snapshotFor(request, project, selectionId, null, only, offered, language, models);
  const mixing = mixingOf(selectionId);

  return orGone(selectionId, request.comments, async () => {
    const drawn = await inTurns(drawing(posts, request.draw, mixing));
    const parts = questionParts(snapshot, drawn);

    const stats = db.emptyStats();
    stats.appVersion = appVersion();
    stats.models = { planner: '', filter: '', writer: '', jev: '', reader: models.reader };
    stats.funnel.postsAfterJev = posts.length;
    const { costUsd, costHighUsd } = trialEstimateOf(snapshot, drawn, prices.reader);
    stats.estimate = { posts: drawn.length, requests: parts.length, reused: 0, costUsd, costHighUsd };
    stats.reading = { posts: drawn.length, postsRead: 0, parts: parts.length, partsFailed: 0, findings: 0 };
    return { ok: true as const, selectionId, comments: request.comments, draw: request.draw, selectionPosts: posts.length, snapshot, parts, stats };
  });
}

export function startTrial({ selectionId, comments, draw, selectionPosts, snapshot, parts, stats }: PreparedTrial): StartTrialResult {
  const from = startable(selectionId, comments);
  if (!from.ok) return from;
  const held = refusedStart(valueOf(snapshot.models.reader));
  if (held) return { ok: false, error: held };
  const { selection, project } = from;
  const { runId, trialId } = createTrialRun({
    projectId: project.id,
    collectionId: selection.collectionId,
    selectionId,
    stats,
    snapshot,
    draw,
    selectionPosts,
    parts: parts.map((p) => p.map((post) => post.postId)),
    ...(snapshot.comments ? { comments: parts.map((p) => p.map(askedComments)) } : {}),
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
  if (!endedEarly(ledger, reading, trial.parts.flatMap(readIn).length, trial.parts)) ledger.done(partsRead(ledger.stats));
}

type Trial = NonNullable<ReturnType<typeof trialRecord>>;
type TrialRow = Trial['parts'][number]['rows'][number] & { part: number };

/** What a finding says of its post where it names none, or one that is gone. */
const NO_POST = { channelId: null, postId: null, channel: null, date: null, url: null };

/** A stored row as the table shows it, with the texts it was quoted from. */
function findingOf(r: TrialRow, i: number, posts: Map<number, TrialPost>, comments: ReturnType<typeof commentsByMsg>): StoredFinding {
  const post = r.postId === null ? undefined : posts.get(r.postId);
  const commentOf = (msgId: number | null | undefined) => comments.get(`${r.postId}:${msgId}`);
  const comment = commentOf(r.commentMsgId);
  const of = post ?? NO_POST;
  const texts = { post: post ?? null, comment: r.commentMsgId === undefined ? undefined : (comment ?? null), answered: commentOf(comment?.replyTo) ?? null };
  return { texts, finding: {
    id: i + 1,
    number: i + 1,
    part: r.part,
    excluded: false,
    excludedReason: null,
    channelId: of.channelId,
    postId: of.postId,
    quote: r.quote,
    readerQuote: r.readerQuote,
    quoteStart: r.quoteStart,
    quoteEnd: r.quoteEnd,
    translation: r.translation,
    verified: r.verified,
    reason: r.reason,
    values: r.values,
    channel: of.channel,
    date: of.date,
    url: of.url,
    ...(r.commentMsgId === undefined || !post ? {} : ofComment(post.url, r.commentMsgId, comment)),
    ...(r.side === undefined ? {} : { commentSide: r.side }),
  } };
}

/** The posts with an entry that wasn't read, once for each such entry. */
function unreadEntries(trial: Trial): number[] {
  return trial.parts.flatMap((p) => {
    const left = [...readIn(p)];
    return p.posts.filter((id) => {
      const at = left.indexOf(id);
      if (at >= 0) left.splice(at, 1);
      return at < 0;
    });
  });
}

/** The posts that weren't read, by why. While the trial runs, only a part that failed has a why. */
function whyUnread(parts: Trial['parts'], run: { status: string; error: string | null }, notRead: Set<number>): Map<string, Set<number>> {
  const running = run.status === 'running';
  const unread = new Map<string, Set<number>>();
  for (const part of parts.filter((p) => (running ? p.state === 'failed' : p.state !== 'read'))) {
    const why = part.error ?? (run.status === 'cancelled' ? 'The trial was cancelled before their turn came.' : run.error ?? 'Their turn didn’t come.');
    const of = unread.get(why) ?? unread.set(why, new Set()).get(why)!;
    for (const id of part.posts) if (notRead.has(id)) of.add(id);
  }
  return unread;
}

export function trialView(id: Id): TrialView | null {
  const trial = trialRecord(id);
  const run = trial && db.getRun(trial.runId);
  if (!trial || !run) return null;
  const snapshot = parseQuestionSnapshot(trial.snapshot);
  // With comments a post stands in the parts once for each of its entries.
  const entries = trial.parts.flatMap((p) => p.posts);
  const drawn = [...new Set(entries)];
  const posts = trialPosts(drawn);
  const comments = snapshot.comments ? commentsByMsg(snapshot.comments.setId, drawn) : new Map<string, never>();
  const rows = trial.parts.flatMap((p, i) => p.rows.map((row) => ({ ...row, part: i + 1 })));
  const findings = rows.map((r, i) => findingOf(r, i, posts, comments));
  const notRead = new Set(unreadEntries(trial));
  const read = drawn.filter((id) => !notRead.has(id));
  const found = new Set(rows.map((r) => r.postId));
  const silent = read.filter((p) => !found.has(p)).map((p) => posts.get(p)!);
  const silentOrigins = snapshot.origins && originsOfSelection(trial.selectionId, silent.map((p) => p.postId));
  const unread = whyUnread(trial.parts, run, notRead);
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
    ...(snapshot.origins ? { origins: snapshot.origins.names } : {}),
    findings: completeFindings(trial.selectionId, snapshot, findings),
    silent: silentOrigins ? silent.map((p) => ({ ...p, origins: silentOrigins.get(p.postId)?.names ?? [] })) : silent,
    unread: [...unread].map(([why, of]) => ({ why, posts: of.size })),
    costUsd: run.stats.cost.totalUsd,
    ...tokensOf(run.stats.cost),
    ...(snapshot.comments ? { comments: { read: trial.parts.reduce((n, p) => n + (p.comments?.read ?? 0), 0) } } : {}),
  };
}

const ofComment = (postLink: string | null, msgId: number, stored?: { sender: CommentAuthor; date: number }): Pick<FindingView, 'date' | 'url' | 'comment'> => ({
  date: stored?.date ?? null,
  url: postLink === null ? null : commentUrl(postLink, msgId),
  comment: { msgId, by: stored?.sender ?? null },
});
