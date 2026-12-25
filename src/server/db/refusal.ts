/**
 * The database cannot be used as it is. The message says why and what to do, and is all a user
 * needs to see: no stack trace.
 */
export class DatabaseRefusal extends Error {
  override name = 'DatabaseRefusal';
}

/**
 * The first step of every way back. A backup that is only copied over the database would read like
 * the database it replaced, because SQLite takes the old -wal file for its own. Moved together, the
 * files stay a database that can be put back.
 */
export const moveAside = (file: string): string =>
  `move ${file} into another folder, together with ${file}-wal and ${file}-shm if they are there`;
