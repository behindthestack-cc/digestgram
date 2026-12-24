/** Loaded before every test file: nothing in it reaches another machine, and whoever tries fails. */
import { afterAll, afterEach } from 'vitest';
import { takeAttempts } from './onlyThisMachine.mjs';

const failOnAttempts = () => {
  const attempts = [...new Set(takeAttempts())];
  if (attempts.length > 0) throw new Error(attempts.join('\n'));
};
afterEach(failOnAttempts);
// What was tried outside a test, such as in a `beforeAll` of a file whose tests are all skipped.
afterAll(failOnAttempts);
