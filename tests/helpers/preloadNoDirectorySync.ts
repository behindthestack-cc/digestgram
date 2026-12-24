/** Loaded into the server process with `--import`: a directory cannot be opened, as on Windows. */
import fs from 'node:fs';

const openSync = fs.openSync;
fs.openSync = ((file: fs.PathLike, ...rest: [fs.OpenMode, fs.Mode?]) => {
  if (fs.statSync(file, { throwIfNoEntry: false })?.isDirectory()) throw new Error('illegal operation on a directory');
  return openSync(file, ...rest);
}) as typeof fs.openSync;
