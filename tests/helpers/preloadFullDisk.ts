/** Loaded into the server process with `--import`: the conversion needs more room than the disk has. */
import { conversions } from '../../src/server/conversions.js';

conversions[0] = {
  apply(d) {
    // SQLite reports a full disk and a file at its page limit with the same error.
    d.exec('PRAGMA max_page_count = 40; CREATE TABLE large (x); INSERT INTO large VALUES (zeroblob(500000))');
  },
};
