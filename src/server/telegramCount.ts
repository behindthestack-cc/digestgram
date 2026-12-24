// Counting how often a piece of work asks Telegram.

import { AsyncLocalStorage } from 'node:async_hooks';

const counted = new AsyncLocalStorage<{ requests: number }>();

/**
 * Adds to `count` every request the app makes while `work` runs, and each it makes again after a
 * waiting time. What Telegram's library repeats by itself, after a wait of up to a minute or an error
 * on Telegram's side, it tells nobody, so that is left out.
 */
export function countingRequests<T>(count: { requests: number }, work: () => Promise<T>): Promise<T> {
  return counted.run(count, work);
}

/** Called before each request to Telegram. */
export function countRequest(): void {
  const count = counted.getStore();
  if (count) count.requests++;
}
