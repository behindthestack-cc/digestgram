/** Loaded into the server process with `--import`: the conversion changes a lot, then fails. */
import { conversions } from '../../src/server/conversions.js';

conversions[0] = {
  apply(d) {
    // A small cache makes SQLite write pages out before the commit, as a large conversion does.
    d.exec('PRAGMA cache_size = 1');
    d.exec('CREATE TABLE half_done (x); INSERT INTO half_done VALUES (zeroblob(500000)); DELETE FROM run_posts');
  },
  check() {
    throw new Error('2 posts went in and 0 came out');
  },
};
