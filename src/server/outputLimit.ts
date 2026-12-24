// The room a model's answer gets: how far it grows when an answer didn't fit. Its own module,
// because the tests replace the gateway module (llm.ts).

/** The most output tokens an answer is ever given by asking again. */
export const MOST_OUTPUT_TOKENS = 32_000;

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

/**
 * What to tell the user when the answer of a call with `llm.writerMaxTokens` stayed cut off at
 * `limit`: what happened, what was paid and what to raise. `setting` is the config's value,
 * `askedAgain` whether more room was already tried.
 */
export function tooLong(args: { who: string; limit: number | null; setting: number; askedAgain: boolean; costUsd: number }): string {
  const { who, limit, setting, askedAgain, costUsd } = args;
  const at = limit ?? setting;
  const room = askedAgain
    ? 'even after asking again with more room'
    : `and Digestgram asks for no more than ${tokens(MOST_OUTPUT_TOKENS)} on its own`;
  const cost = costUsd >= 0.01 ? costUsd.toFixed(2) : costUsd.toFixed(4);
  return (
    `${who} answer was longer than the limit of ${tokens(at)} tokens (thinking included), ${room}. ` +
    `Its calls cost $${cost}. Raise llm.writerMaxTokens in config.yaml above ${tokens(at)} (it is ${tokens(setting)} now; ` +
    'the app shows it under Settings → Tuning) and restart Digestgram, or choose a lower model effort, ' +
    'so that less of the room goes into thinking.'
  );
}
