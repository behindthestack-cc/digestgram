// Follows something that runs on the server, such as a run or a refresh: asks again and again how it
// stands, and never lets a late answer replace a newer one.

import { ApiError } from '../api';

/**
 * Whether it is worth asking again after a failure. Not after a status from 400 to 499: the request is
 * wrong or the thing is gone. No answer, a broken one and 500 and up may pass, as when the server starts.
 */
export const asksAgain = (err: unknown): boolean => !(err instanceof ApiError && err.status !== undefined && err.status >= 400 && err.status < 500);

export interface Followed<A> {
  read: () => Promise<A>;
  /** Shows an answer, and says whether it still goes on. */
  show: (answer: A) => boolean;
  fail: (err: Error) => void;
  /** The beat, in milliseconds. */
  every: number;
  /** The beat starts anew with every answer shown; otherwise it is steady. */
  sinceAnswer?: boolean;
  /** It is known already that it goes on, so the clock starts before the first answer. */
  goesOn?: boolean;
}

export interface Following<A> {
  /** Asks now, besides the clock. Resolves when the answer or the failure was shown or dropped. `fail`, where given, is told of this question's failure. */
  ask(fail?: (err: Error) => void): Promise<void>;
  /** Shows an answer that came another way, such as that of a button. What was asked before is late then. */
  put(answer: A): void;
  /** The page is left, or shows something else: the clock stops, and whatever still comes is dropped. */
  stop(): void;
}

/**
 * Asks at every beat while the last answer shown says that it goes on, or the newest failure is younger
 * than that answer, also while a question is outstanding. A refusal (`asksAgain`) stops the clock: only
 * an answer to a later question, such as a button's, starts it again. An answer or a failure is late, and
 * dropped, once an answer or a refusal that was asked for later is shown. A newer question that is only on
 * its way makes nothing late: on a slow server nothing would be shown at all. Neither does another failure.
 */
export function follow<A>({ read, show, fail, every, sinceAnswer = false, goesOn = false }: Followed<A>): Following<A> {
  let asked = 0;
  let shown = 0;
  /** The number of the newest question that failed without being refused. */
  let failedAt = 0;
  /** The number of the newest question that was refused. */
  let refusedAt = -1;
  let on = goesOn;
  let left = false;
  let clock: ReturnType<typeof setInterval> | undefined;
  const beat = (anew = false) => {
    const run = !left && shown > refusedAt && (on || failedAt > shown);
    if (!run || anew) {
      clearInterval(clock);
      clock = undefined;
    }
    if (run) clock ??= setInterval(() => void ask(), every);
  };
  const take = (number: number, answer: A) => {
    if (left || number < shown || number < refusedAt) return;
    shown = number;
    on = show(answer);
    beat(sinceAnswer);
  };
  const ask = (failed = fail) => {
    const number = ++asked;
    return read().then(
      (answer) => take(number, answer),
      (err: Error) => {
        if (left || number <= shown) return;
        const again = asksAgain(err);
        if (again) failedAt = Math.max(failedAt, number);
        else refusedAt = Math.max(refusedAt, number);
        beat();
        // After a refusal the clock stands still, so the page isn't told of a failure that says it goes on.
        // A button still is told of its own.
        if (!again || shown > refusedAt || failed !== fail) failed(err);
      },
    );
  };
  beat();
  return {
    ask,
    put: (answer) => take(++asked, answer),
    stop: () => {
      left = true;
      beat();
    },
  };
}
