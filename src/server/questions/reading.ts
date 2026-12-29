// The part of a job that reads posts for a question: the same for a full run, for what is missing of
// one (#109) and for a trial (#110).

import { getConfig } from '../config.js';
import { inTransaction } from '../db/parts.js';
import type { RunLedger, RunStatsView } from '../runs.js';
import { readParts, TOO_MANY_REQUESTS, type PartResult, type ReaderTask, type Span } from '../readers/read.js';
import type { ReaderPost } from '../readers/split.js';
import { countWords } from '../../shared/words.js';
import type { FindingRow } from './answer.js';
import { readersAtOnce } from '../util.js';
import { modelName } from '../../shared/subscription.js';

/** Why posts weren't read whose answer was cut off; they are halved when they are read again. */
const TOO_LONG = 'The reader’s answer was too long and broke off.';

/** What one reader is asked about: a part, or a piece of one (#109). */
export interface Work {
  /** The part's number. */
  part: number;
  from: number;
  to: number;
  /** All posts of the part, which the piece's `from` and `to` count in. */
  all: ReaderPost[];
}

export const wholeParts = (parts: ReaderPost[][]): Work[] => parts.map((all, i) => ({ part: i + 1, from: 0, to: all.length, all }));

/**
 * A finding's place in its whole part: by post, then by its place in the answer. Those that name no
 * post of the request come after all others, in the order of the pieces.
 */
const placed = (rows: FindingRow[], { all, from }: Work): FindingRow[] =>
  rows.map((r) => {
    const at = r.postId === null ? all.length + from : all.findIndex((p, i) => i >= from && p.postId === r.postId);
    return { ...r, position: at * 100_000 + r.position };
  });

export interface Reading {
  /** Why no more was asked; null when everything was. */
  stopped: string | null;
  /** Why the reading was given up, where it got nowhere. */
  gaveUp?: string;
  /** How many posts this job read. */
  newlyRead: number;
}

/** Where what was read goes: every piece as it ends, so that a cancel or a stopped server loses little. */
export interface Store {
  /** A piece is asked as two halves from `at`, a place in the whole part, on. */
  halved?(piece: Work, at: number): void;
  /** What one request said of a piece, with the rows' places within the whole part. */
  piece(result: PartResult<FindingRow>, piece: Work): number | void;
}

/**
 * Reads the parts or pieces, storing what each request says with its cost as it ends, and reporting it
 * to the run. `of` is how many parts there are in all. Results have their part's number and their
 * places in the whole part.
 */
export async function readInto(ledger: RunLedger, task: ReaderTask<FindingRow>, work: Work[], of: number, store: Store): Promise<Reading> {
  const groups = work.map((w) => w.all.slice(w.from, w.to));
  // A post with many comments is asked in several entries: it counts once, and as read when all of them were.
  const total = new Set(groups.flat().map((p) => p.postId)).size;
  const unread = new Map<number, number>();
  for (const { postId } of groups.flat()) unread.set(postId, (unread.get(postId) ?? 0) + 1);
  /** Marks these entries as read; how many posts they completed. */
  const completed = (entries: ReaderPost[]): number =>
    entries.reduce((n, { postId }) => {
      const left = unread.get(postId)! - 1;
      unread.set(postId, left);
      return n + (left === 0 ? 1 : 0);
    }, 0);
  /** The piece of the part that a span of a request's posts is. */
  const within = (w: Work, { from, to }: Span): Work => ({ ...w, from: w.from + from, to: w.from + to });
  const name = (w: Work) => {
    const posts = w.to - w.from === 1 ? `post ${w.to}` : `posts ${w.from + 1} to ${w.to}`;
    return `Part ${w.part} of ${of}${w.to - w.from === w.all.length ? '' : ` (${posts} of it)`}`;
  };
  ledger.phase('read');
  ledger.event('llm', 'info', `Reading ${countWords(total, 'post', 'posts')} in ${countWords(work.length, 'request', 'requests')} with ${modelName(task.model)}`);

  let newlyRead = 0;
  const failedParts = new Set<number>();
  const { stopped, gaveUp } = await readParts(groups, task, readersAtOnce(getConfig().llm.maxConcurrency), {
    waiting: () => ledger.event('llm', 'warn', TOO_MANY_REQUESTS),
    cancelled: () => ledger.cancelRequested(),
    charge: (usage) => ledger.chargeChat(1, usage),
    sentAgain: (number, why) => ledger.event('llm', 'warn', `${name(work[number - 1]!)} is asked once more: ${why}`),
    cutOff(number, span, came, halved) {
      const piece = within(work[number - 1]!, span);
      const what = `${name(piece)} was cut off after ${came.chars.toLocaleString('en-US')} characters with ${countWords(came.begun, 'finding', 'findings')} begun`;
      const next = halved ? '; it is halved' : piece.to - piece.from === 1 ? '; it is asked once more with more room' : '';
      ledger.event('llm', 'warn', what + next);
    },
    halved(number, span, at) {
      const w = work[number - 1]!;
      inTransaction(() => {
        store.halved?.(within(w, span), w.from + at);
        ledger.checkpoint();
      });
    },
    piece(result, posts, span) {
      const w = within(work[result.number - 1]!, span);
      const rows = placed(result.rows, w);
      const error = result.cutOff ? TOO_LONG : result.error;
      // The piece, its findings and its cost are stored together, so a stopped server loses at most what was on its way.
      inTransaction(() => {
        const added = store.piece({ ...result, error, number: w.part, rows }, w);
        const failed = result.state === 'failed' && !failedParts.has(result.number);
        if (failed) failedParts.add(result.number);
        ledger.count((stats) => {
          const reading = stats.reading!;
          reading.postsRead += result.state === 'read' ? completed(posts) : 0;
          reading.partsFailed += failed ? 1 : 0;
          reading.findings += added ?? result.rows.length;
        });
        ledger.checkpoint();
      });
      if (result.state === 'read') {
        newlyRead += posts.length;
        ledger.event('llm', 'info', `${name(w)}: ${countWords(result.rows.length, 'finding', 'findings')}`);
      } else if (result.state === 'failed') {
        ledger.event('llm', 'warn', `${name(w)} failed: ${result.error}`);
      }
    },
  });
  if (gaveUp) ledger.event('llm', 'warn', gaveUp);
  return { stopped, gaveUp, newlyRead };
}

/** The closing sentence of a run that read posts. */
export const partsRead = (stats: RunStatsView): string => `${stats.reading!.postsRead} of ${stats.reading!.posts} posts read, ${stats.reading!.findings} findings`;

/**
 * Ends the run and says so when the reading was cancelled, stopped or gave nothing. `postsRead` counts
 * what earlier jobs read too.
 */
export function endedEarly(ledger: RunLedger, { stopped, gaveUp, newlyRead }: Reading, postsRead: number, parts: { error: string | null }[]): boolean {
  if (ledger.cancelRequested()) ledger.cancelled();
  else if (stopped !== null) ledger.fail(`Reading stopped: ${stopped}`);
  else if (newlyRead === 0) {
    const why = gaveUp ?? parts.find((p) => p.error)?.error ?? 'No answer came.';
    ledger.fail(postsRead === 0 ? `No part could be read, so there are no findings. ${why}` : `None of the missing posts could be read. ${why}`);
  } else return false;
  return true;
}
