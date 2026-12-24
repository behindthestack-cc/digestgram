/** Loaded into the server process with `--import`: the disk looks full. */
import fs from 'node:fs';

fs.statfsSync = (() => ({ bavail: 100, bsize: 4096 })) as unknown as typeof fs.statfsSync;
