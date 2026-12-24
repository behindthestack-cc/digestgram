// The room a model's answer gets: how far it grows when an answer didn't fit, and what to say when
// that wasn't enough. Its own module, because the tests replace the gateway module (llm.ts).
import { formatUsd } from './util.js';

/** The most output tokens an answer is ever given by asking again. */
export const MOST_OUTPUT_TOKENS = 32_000;

/** An answer was cut off at this many output tokens; null when the request had no limit of its own. */
export interface CutOff {
  maxTokens: number | null;
}

/**
 * The limit to ask with after an answer didn't fit into `limit`: twice as much, up to
 * MOST_OUTPUT_TOKENS, and never less than before. A call without a limit of its own gets
 * MOST_OUTPUT_TOKENS. The same number as `limit` means there is no more room to give.
 */
export function moreRoom(limit: number | null): number {
  if (limit === null) return MOST_OUTPUT_TOKENS;
  return Math.max(limit, Math.min(limit * 2, MOST_OUTPUT_TOKENS));
}

const tokens = (n: number): string => n.toLocaleString('en-US');

const longerThan = ({ maxTokens }: CutOff): string =>
  `answer was longer than ${maxTokens === null ? "the model's limit" : `the limit of ${tokens(maxTokens)} tokens`} (thinking included)`;

/** Why any call failed whose answer stayed cut off. */
export const tooLong = (cutOff: CutOff): string => `The ${longerThan(cutOff)}.`;

/**
 * The same for a call with the limit `llm.writerMaxTokens`, which the user can raise: what
 * happened, what was paid and what to do. `setting` is the config's value.
 */
export function tooLongForSetting({ who, cutOff, setting, costUsd }: { who: string; cutOff: CutOff; setting: number; costUsd: number }): string {
  const limit = cutOff.maxTokens ?? setting;
  const room =
    limit > setting
      ? 'even after asking again with more room'
      : `and Digestgram asks for no more than ${tokens(MOST_OUTPUT_TOKENS)} on its own`;
  return (
    `${who} ${longerThan(cutOff)}, ${room}. ` +
    `Its calls cost ${formatUsd(costUsd)}. Raise llm.writerMaxTokens in config.yaml above ${tokens(limit)} (it is ${tokens(setting)} now; ` +
    'the app shows it under Settings → Tuning) and restart Digestgram, or choose a lower model effort, ' +
    'so that less of the room goes into thinking.'
  );
}
