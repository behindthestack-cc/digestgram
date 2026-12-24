// The part of a job that reads posts for a question: the same for a full run, for what is missing of
// one (#109) and for a trial (#110).

import { getConfig } from '../config.js';
import { inTransaction } from '../db/parts.js';
import type { RunLedger } from '../pipeline/runLedger.js';
import { readParts, type PartResult, type ReaderTask } from '../readers/read.js';
import type { ReaderPost } from '../readers/split.js';
import { countWords } from '../../shared/words.js';
import type { FindingRow } from './answer.js';

/** Why a part wasn't read whose answer was cut off. The run's log also has the limit, which differs from part to part. */
const TOO_LONG = 'The reader’s answer was too long and broke off, also with more room.';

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
    const at = r.postId === null ? all.length + from : all.findIndex((p) => p.postId === r.postId);
    return { ...r, position: at * 100_000 + r.position };
  });

export interface Reading {
  /** Why no more was asked; null when everything was. */
  stopped: string | null;
  /** How many posts this job read. */
  newlyRead: number;
}

/**
 * Reads the parts or pieces, storing each with its cost as it ends, and reporting it to the run. `of` is
 * how many parts there are in all. `save` gets a result with its part's number and its places in the whole part.
 */
export async function readInto(
  ledger: RunLedger,
  task: ReaderTask<FindingRow>,
  work: Work[],
  of: number,
  save: (result: PartResult<FindingRow>, piece: Work) => void,
): Promise<Reading> {
  const groups = work.map((w) => w.all.slice(w.from, w.to));
  const total = groups.reduce((n, p) => n + p.length, 0);
  const name = (i: number) => {
    const w = work[i]!;
    const posts = w.to - w.from === 1 ? `post ${w.to}` : `posts ${w.from + 1} to ${w.to}`;
    return `Part ${w.part} of ${of}${w.to - w.from === w.all.length ? '' : ` (${posts} of it)`}`;
  };
  ledger.phase('read');
  ledger.event('llm', 'info', `Reading ${countWords(total, 'post', 'posts')} in ${countWords(work.length, 'request', 'requests')} with ${task.model}`);

  let newlyRead = 0;
  const { stopped } = await readParts(groups, task, Math.max(1, getConfig().llm.maxConcurrency), {
    cancelled: () => ledger.cancelRequested(),
    charge: (usage) => ledger.chargeChat(1, usage),
    sentAgain: (number, why) => ledger.event('llm', 'warn', `${name(number - 1)} is asked once more: ${why}`),
    done(result, piece) {
      const i = result.number - 1;
      const w = work[i]!;
      // The piece, its findings and its cost are stored together, so a stopped server loses at most what was on its way.
      inTransaction(() => {
        const error = result.cutOff ? TOO_LONG : result.error;
        save({ ...result, error, number: w.part, rows: placed(result.rows, w) }, w);
        ledger.partRead(result.state === 'read' ? piece.length : 0, result.state === 'failed' ? 1 : 0, result.rows.length);
        ledger.checkpoint();
      });
      if (result.state === 'read') {
        newlyRead += piece.length;
        ledger.event('llm', 'info', `${name(i)}: ${countWords(result.rows.length, 'finding', 'findings')}`);
      } else if (result.state === 'failed') {
        ledger.event('llm', 'warn', `${name(i)} failed: ${result.error}`);
      }
    },
  });
  return { stopped, newlyRead };
}

/**
 * Ends the run and says so when the reading was cancelled, stopped or gave nothing. `postsRead` counts
 * what earlier jobs read too.
 */
export function endedEarly(ledger: RunLedger, { stopped, newlyRead }: Reading, postsRead: number, parts: { error: string | null }[]): boolean {
  if (ledger.cancelRequested()) ledger.cancelled();
  else if (stopped !== null) ledger.fail(`Reading stopped: ${stopped}`);
  else if (newlyRead === 0) {
    const why = parts.find((p) => p.error)?.error ?? 'No answer came.';
    ledger.fail(postsRead === 0 ? `No part could be read, so there are no findings. ${why}` : `None of the missing posts could be read. ${why}`);
  } else return false;
  return true;
}
