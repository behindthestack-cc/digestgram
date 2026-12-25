/**
 * Loaded into the server process with `--import`: the last conversion does its work and then stands still,
 * before anything is committed, so that a test can kill the process in the middle of a conversion.
 */
import fs from 'node:fs';
import { conversions } from '../../src/server/conversions.js';

const last = conversions.length - 1;
const conversion = conversions[last]!;
conversions[last] = {
  ...conversion,
  apply(d) {
    conversion.apply(d);
    fs.writeFileSync(process.env.HANG_MARK!, 'there');
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);
  },
};
