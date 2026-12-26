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

/** Work that yields wherever others may take their turn. */
export type Turns<T> = Generator<void, T>;

/** The same work in one go, for a caller that can't wait. */
export function atOnce<T>(work: Turns<T>): T {
  for (;;) {
    const step = work.next();
    if (step.done) return step.value;
  }
}

const SLICE = 500;

/** What `of` makes of a long list, 500 items at a time, with a yield after each slice. */
export function* slices<T, R>(items: readonly T[], of: (slice: T[]) => R[]): Turns<R[]> {
  const made: R[] = [];
  for (let i = 0; i < items.length; i += SLICE) {
    made.push(...of(items.slice(i, i + SLICE)));
    yield;
  }
  return made;
}

/** `map` that yields after every item. */
export function* each<T, R>(items: readonly T[], of: (item: T, i: number) => R): Turns<R[]> {
  const made: R[] = [];
  for (let i = 0; i < items.length; i++) {
    made.push(of(items[i]!, i));
    yield;
  }
  return made;
}
