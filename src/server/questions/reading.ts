// The part of a job that reads posts for a question: the same for a full run and for a trial.

import { getConfig } from '../config.js';
import { inTransaction } from '../db/parts.js';
import type { RunLedger } from '../pipeline/runLedger.js';
import { readParts, type PartResult, type ReaderTask } from '../readers/read.js';
import type { ReaderPost } from '../readers/split.js';
import { countWords } from '../../shared/words.js';
import type { FindingRow } from './answer.js';

/** Reads the parts, storing each with its cost as it ends, and reporting it to the run. */
export function readInto(
  ledger: RunLedger,
  task: ReaderTask<FindingRow>,
  parts: ReaderPost[][],
  save: (result: PartResult<FindingRow>) => void,
): Promise<{ stopped: string | null }> {
  const total = parts.reduce((n, p) => n + p.length, 0);
  ledger.phase('read');
  ledger.event('llm', 'info', `Reading ${countWords(total, 'post', 'posts')} in ${countWords(parts.length, 'part', 'parts')} with ${task.model}`);
  return readParts(parts, task, Math.max(1, getConfig().llm.maxConcurrency), {
    cancelled: () => ledger.cancelRequested(),
    charge: (usage) => ledger.chargeChat(1, usage),
    sentAgain: (number, why) => ledger.event('llm', 'warn', `Part ${number} of ${parts.length} is asked once more: ${why}`),
    done(result, part) {
      // The part, its findings and its cost are stored together, so a stopped server loses at most what was on its way.
      inTransaction(() => {
        save(result);
        ledger.partRead(result.state === 'read' ? part.length : 0, result.state === 'failed' ? 1 : 0, result.rows.length);
        ledger.checkpoint();
      });
      if (result.state === 'read') {
        ledger.event('llm', 'info', `Part ${result.number} of ${parts.length}: ${countWords(result.rows.length, 'finding', 'findings')}`);
      } else if (result.state === 'failed') {
        ledger.event('llm', 'warn', `Part ${result.number} of ${parts.length} failed: ${result.error}`);
      }
    },
  });
}

/** Ends the run and says so when the reading was cancelled, stopped or gave nothing. */
export function endedEarly(ledger: RunLedger, stopped: string | null, postsRead: number, parts: { error: string | null }[]): boolean {
  if (ledger.cancelRequested()) ledger.cancelled();
  else if (stopped !== null) ledger.fail(`Reading stopped: ${stopped}`);
  else if (postsRead === 0) ledger.fail(`No part could be read, so there are no findings. ${parts.find((p) => p.error)?.error ?? 'No answer came.'}`);
  else return false;
  return true;
}
