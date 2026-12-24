// Counting what is really sent to Telegram while a piece of work runs. It sends nothing itself.

import { AsyncLocalStorage } from 'node:async_hooks';

/* eslint-disable @typescript-eslint/no-explicit-any */

const counted = new AsyncLocalStorage<{ requests: number }>();
const watched = new WeakSet<object>();

/**
 * Adds to `count` every request that is sent while `work` runs, also those that the library sends again
 * by itself after a short waiting time, which no caller sees.
 */
export function countingRequests<T>(count: { requests: number }, work: () => Promise<T>): Promise<T> {
  return counted.run(count, work);
}

/** The library hands each request, and each repeat of one, to the sender of its connection. */
export function countWhatIsSent(sender: any): void {
  if (!sender || watched.has(sender)) return;
  watched.add(sender);
  const add = sender.addStateToQueue.bind(sender);
  sender.addStateToQueue = (state: unknown) => {
    const count = counted.getStore();
    if (count) count.requests++;
    add(state);
  };
}
