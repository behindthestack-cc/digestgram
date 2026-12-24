/** Loaded into the server process with `--import`: the backup is written, then the disk gives up. */
import { StatementSync } from 'node:sqlite';

const run = StatementSync.prototype.run;
StatementSync.prototype.run = function (this: StatementSync, ...args: unknown[]) {
  const result = run.apply(this, args as Parameters<typeof run>);
  if (this.sourceSQL.startsWith('VACUUM INTO')) throw new Error('no space left on device');
  return result;
} as typeof run;
