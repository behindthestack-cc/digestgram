// The room a model's answer gets: how far it grows when an answer didn't fit, and what to say when
// that wasn't enough. Its own module, because the tests replace the gateway module (llm.ts).
import { formatUsd } from './util.js';
import { priceWords, type Spent } from '../shared/subscription.js';

/** The most output tokens an answer is ever given by asking again. */
export const MOST_OUTPUT_TOKENS = 32_000;

/** An answer was cut off at this many output tokens; null when the request had no limit of its own. */
export interface CutOff {
  maxTokens: number | null;
}

/**
 * The limit to ask with after an answer didn't fit into `limit`: twice as much, up to
 * MOST_OUTPUT_TOKENS, and never less than before. A call without a limit of its own gets
 * MOST_OUTPUT_TOKENS. The same number as `limit` means there is no more room to give. `modelMax` is
 * the most tokens the model writes, where that is known: a request for more would be refused.
 */
export function moreRoom(limit: number | null, modelMax: number = Infinity): number {
  if (limit === null) return Math.min(MOST_OUTPUT_TOKENS, modelMax);
  return Math.max(limit, Math.min(limit * 2, MOST_OUTPUT_TOKENS, modelMax));
}

/** A first request for this much room or less is sent as it was before the model's limit was looked at (#112). */
const UNTOUCHED = 16_000;

/** The room of a first request: what is wanted, or all that the model writes where that is known to be less. */
export const roomWithin = (wanted: number, modelMax: number = Infinity): number =>
  wanted > UNTOUCHED ? Math.min(wanted, modelMax) : wanted;

/**
 * The time in ms, in whole minutes, that a request with this room may need. In a real run a writer
 * took about four minutes for 16,000 tokens; this is twice that. With less time an answer would be
 * given up at an unknown cost before it reaches its output limit.
 */
export const timeToFill = (maxTokens: number): number => Math.ceil((maxTokens * 30) / 60_000) * 60_000;

const tokens = (n: number): string => n.toLocaleString('en-US');

const longerThan = ({ maxTokens }: CutOff): string =>
  `answer was longer than ${maxTokens === null ? "the model's limit" : `the limit of ${tokens(maxTokens)} tokens`} (thinking included)`;

/** Why any call failed whose answer stayed cut off. */
export const tooLong = (cutOff: CutOff): string => `The ${longerThan(cutOff)}.`;

/**
 * The same for a call with the limit `llm.writerMaxTokens`, which the user can raise: what
 * happened, what was paid and what to do. `setting` is the config's value.
 */
export function tooLongForSetting({
  who,
  cutOff,
  setting,
  asked = setting,
  modelMax = Infinity,
  spent: { costUsd, subscriptionTokens },
}: {
  who: string;
  cutOff: CutOff;
  setting: number;
  /** The room first asked for: more than the setting for a long digest (#112). */
  asked?: number;
  /** The most tokens the model writes, where that is known. */
  modelMax?: number;
  spent: Spent;
}): string {
  const paid = priceWords(costUsd, subscriptionTokens, formatUsd);
  const limit = cutOff.maxTokens ?? setting;
  if (limit >= modelMax) {
    return (
      `${who} ${longerThan(cutOff)}, and this model writes at most ${tokens(modelMax)}. Its calls cost ${paid}. ` +
      'Choose another model in config.yaml and restart Digestgram, or choose a lower model effort, so that less of the room goes into thinking, or a shorter digest.'
    );
  }
  const long = asked > setting && limit <= asked;
  const room = long
    ? 'which is the room of a long digest'
    : limit > setting
      ? 'even after asking again with more room'
      : `and Digestgram asks for no more than ${tokens(MOST_OUTPUT_TOKENS)} on its own`;
  return (
    `${who} ${longerThan(cutOff)}, ${room}. ` +
    `Its calls cost ${paid}. Raise llm.writerMaxTokens in config.yaml above ${tokens(limit)} (it is ${tokens(setting)} now; ` +
    'the app shows it under Settings → Tuning) and restart Digestgram, or choose a lower model effort, ' +
    `so that less of the room goes into thinking${long ? ', or choose a shorter digest' : ''}.`
  );
}
