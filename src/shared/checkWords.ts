// What a question or a digest says of its scope check (#148): in the method note and above the result.

import { formatUsd } from './format.js';
import { utcTime } from './snapshotWords.js';
import { numbersSentence, rareSentence, resultSentence, wideSentence } from './scopeCheckWords.js';
import type { CheckNote, LinkedCheck } from './linkedCheck.js';

export const NOTE_HEADING = 'Does the question fit the selection';
const NO_VERSION = 'No check was made: this version of the app didn’t have one.';
const STILL_RUNNING = 'The check was still running when this was exported.';

/** What the check found, as sentences; empty unless it is done. */
export function foundSentences({ status, measurement: m }: CheckNote): string[] {
  if (status !== 'done') return [];
  return [resultSentence(m), numbersSentence(m), wideSentence(m), rareSentence(m)].filter((s): s is string => Boolean(s));
}

function askedSentence({ measurement: m, model }: CheckNote): string {
  const { selected, leftOut } = m;
  const read = (m as { read?: number }).read;
  return (
    `${model} was asked about ${selected.answered} of ${selected.posts} selected posts and ${leftOut.answered} of ${leftOut.posts} left-out posts` +
    `${read ? `; a second model read ${read} of them` : ''}.`
  );
}

/** The paragraph of the method note; the question as the check asked it is part of it. */
export function noteParagraph({ known, check, why }: LinkedCheck): string[] {
  if (!known) return [NO_VERSION];
  if (why) return [`No check was made. ${why}`];
  if (!check || check.status === 'running') return [STILL_RUNNING];
  if (check.status === 'cancelled') return ['The check was cancelled, so there is no result.'];
  if (check.status === 'failed') return [`The check failed: ${check.error ?? 'no reason was recorded.'}`];
  return [
    ...foundSentences(check),
    ...(check.measurement.state === 'measured' ? [askedSentence(check)] : []),
    `Each post was asked: ${check.postQuestion}`,
    `Checked ${utcTime(Date.parse(check.createdAt) / 1000)}. Cost of the check: ${formatUsd(check.costUsd)}.`,
  ];
}
