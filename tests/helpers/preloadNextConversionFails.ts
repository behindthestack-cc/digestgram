/** Loaded into the server process with `--import`: one more conversion is missing; it writes and then fails. */
import { conversions } from '../../src/server/conversions.js';

conversions.push({
  apply(d) {
    d.exec('CREATE TABLE added (x)');
    throw new Error('the next conversion failed');
  },
});
