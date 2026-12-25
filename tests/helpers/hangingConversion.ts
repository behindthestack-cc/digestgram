/**
 * A process that opens the database it is given, as the start of the server does, and stands still in the
 * last conversion before anything is committed, so that a test can kill it there. It says HANGS then.
 */
import fs from 'node:fs';
import { conversions } from '../../src/server/db/conversions.js';
import { openUpToDate } from '../../src/server/db/open.js';

const last = conversions.length - 1;
const conversion = conversions[last]!;
conversions[last] = {
  ...conversion,
  apply(d) {
    conversion.apply(d);
    // A small cache makes SQLite write pages out before the commit, as a large conversion does.
    d.exec('PRAGMA cache_size = 1; CREATE TABLE half_done (x); INSERT INTO half_done VALUES (zeroblob(500000))');
    fs.writeSync(1, 'HANGS');
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);
  },
};
openUpToDate(process.argv[2]!);
