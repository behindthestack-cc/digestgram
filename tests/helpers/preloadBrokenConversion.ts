/**
 * Loaded into the server process with `--import`: the real conversion runs and then, before it is
 * compared, the SQL in `break.sql` of the home directory spoils what it wrote.
 */
import fs from 'node:fs';
import path from 'node:path';
import { conversions } from '../../src/server/conversions.js';

const real = conversions[0]!;
conversions[0] = {
  ...real,
  apply(d) {
    real.apply(d);
    d.exec(fs.readFileSync(path.join(process.env.HOME!, 'break.sql'), 'utf8'));
  },
};
