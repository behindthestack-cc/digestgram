// Long work in turns: the server is one thread, so whoever computes keeps everybody else waiting.

import { setImmediate } from 'node:timers/promises';

/** How long one turn is, in milliseconds. */
const TURN = 20;

let lastTurn: Promise<void> = Promise.resolve();

/**
 * Runs work to its end and lets the server answer others in between, wherever the work yields. Works
 * that run at the same time take their turns one by one, so together they hold it no longer.
 */
export async function inTurns<T>(work: Generator<void, T>): Promise<T> {
  let since = performance.now();
  for (;;) {
    const step = work.next();
    if (step.done) return step.value;
    if (performance.now() - since < TURN) continue;
    lastTurn = lastTurn.then(() => setImmediate());
    await lastTurn;
    since = performance.now();
  }
}
