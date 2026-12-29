// What a stop breaks off: every job, and no request of a page. From the first signal on, a job sends no
// further request and marks nothing as finished; the next start marks its run as failed. A job isn't
// given an error for that, which it would store as a result, such as a channel that failed: it waits
// for the end of the process.

import { AsyncLocalStorage } from 'node:async_hooks';

const inJob = new AsyncLocalStorage<true>();
let stopping = false;

/** Only the stop of the server calls it, before anything else. */
export function stopServer(): void {
  stopping = true;
}

export const serverIsStopping = (): boolean => stopping;

/** `work` and all it starts is a job: the stop breaks it off. */
export const asJob = <T>(work: () => T): T => inJob.run(true, work);

export const isJob = (): boolean => inJob.getStore() === true;

/** Never settles in a job once the server is stopping; in a request of a page it settles at once. */
export const heldAtStop = (): Promise<void> => (stopping && inJob.getStore() ? new Promise(() => {}) : Promise.resolve());

/** A request that a job neither sends once the server is stopping, nor hears the end of. */
export async function unlessStopped<T>(request: () => Promise<T>): Promise<T> {
  await heldAtStop();
  try {
    return await request();
  } finally {
    await heldAtStop();
  }
}
