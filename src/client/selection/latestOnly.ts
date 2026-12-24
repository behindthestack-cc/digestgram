/**
 * Asks after a short pause since the last question, and shows only the answer to the newest one, so
 * that a late answer never replaces a newer one.
 */
export function latestOnly<Q, A>(
  fetch: (question: Q) => Promise<A>,
  show: (answer: A) => void,
  fail: (err: Error) => void,
  pause: number,
) {
  let newest = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    ask(question: Q) {
      const asked = ++newest;
      clearTimeout(timer);
      timer = setTimeout(() => {
        fetch(question).then(
          (answer) => asked === newest && show(answer),
          (err: Error) => asked === newest && fail(err),
        );
      }, pause);
    },
    stop() {
      newest++;
      clearTimeout(timer);
    },
  };
}
