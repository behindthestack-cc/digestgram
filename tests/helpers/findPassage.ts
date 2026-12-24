import { passageFinder, type Passage } from '../../src/server/readers/closest.js';

/** The search for a quote in a post, run to its end. */
export function findPassage(text: string, quote: string): Passage | null {
  const search = passageFinder(text)(quote);
  for (;;) {
    const step = search.next();
    if (step.done) return step.value;
  }
}
