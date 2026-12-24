/** Loaded into the server process with `--import`: a second conversion that writes and then fails. */
import { conversions } from '../../src/server/conversions.js';

conversions.push({
  apply(d) {
    d.exec('CREATE TABLE added (x)');
    throw new Error('the next conversion failed');
  },
});
