import type { SelectionSnapshot } from '../server/snapshot.js';
import { valueOf } from './selectionSettings.js';

/** Jev's reasons that are no verdict: the request failed, or Jev refused the post. Such a post is without an answer, and never "dropped". */
export const WITHOUT_ANSWER_REASONS: readonly string[] = ['jev_error', 'jev_refusal'];

export const isWithoutAnswer = (reason: string | null | undefined): boolean => WITHOUT_ANSWER_REASONS.includes(reason ?? '');

/** Whether a selection was made with Jev off: every post the prefilter kept was then kept without being judged. */
export function jevWasOff(snapshot: SelectionSnapshot | null): boolean {
  return valueOf(snapshot?.jev.enabled) === false;
}
