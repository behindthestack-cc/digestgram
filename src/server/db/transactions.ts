import type { DatabaseSync } from 'node:sqlite';

/** How long to wait for another program to let go of the database before refusing. */
export const BUSY_MS = 2000;

export function isEmpty(d: DatabaseSync): boolean {
  return d.prepare('SELECT 1 FROM sqlite_schema LIMIT 1').get() === undefined;
}

/** The low byte of an SQLite result code is its kind: 5 busy, 6 locked, 26 not a database. */
export function kindOf(errcode: number | undefined): number {
  return errcode === undefined ? 0 : errcode & 0xff;
}

/** Whether SQLite gave up because another connection has the database. */
export function isHeld(errcode: number | undefined): boolean {
  return kindOf(errcode) === 5 || kindOf(errcode) === 6;
}

export function inOneTransaction(d: DatabaseSync, work: () => void): void {
  // Has no effect inside a transaction, so it is set here. Rebuilding tables needs it off.
  d.exec('PRAGMA foreign_keys = OFF');
  d.exec('BEGIN EXCLUSIVE');
  commitOrRollBack(d, work);
}

/** Do `work` in the transaction that has begun and commit it; if it throws, nothing of it stays. */
export function commitOrRollBack<T>(d: DatabaseSync, work: () => T): T {
  try {
    const result = work();
    d.exec('COMMIT');
    return result;
  } catch (err) {
    // After some errors, such as a full disk, SQLite has already rolled back.
    if (d.isTransaction) d.exec('ROLLBACK');
    throw err;
  }
}

/**
 * Exclusive use, kept until the commit is done: in this locking mode SQLite does not give the
 * lock back between transactions, so nobody can write between the backup and the conversion. It
 * is asked for after a first read, because only then can it be given back without a checkpoint.
 * This cannot find every other program: a connection in rollback mode holds no lock while it is
 * idle, nor does one that has not read yet. Neither can write until the lock is given back.
 */
export function takeSoleUse(d: DatabaseSync): void {
  d.exec('PRAGMA locking_mode = EXCLUSIVE');
  d.exec('BEGIN EXCLUSIVE');
  d.exec('ROLLBACK');
}

/** Give up exclusive use. SQLite drops the lock at the next access after the mode change. */
export function release(d: DatabaseSync): void {
  d.exec('PRAGMA locking_mode = NORMAL');
  isEmpty(d);
}

/**
 * Run `work`, in one transaction, if no other program has the database open, and say whether it
 * ran. Exclusive use is asked for as for a conversion and given back at once. `d` is a connection
 * from `openUpToDate`.
 */
export function withSoleUse(d: DatabaseSync, work: () => void): boolean {
  d.exec(`PRAGMA busy_timeout = ${BUSY_MS}`);
  // A connection whose first use of the write-ahead log is an exclusive one can't give it back
  // before it is closed. So it reads once before.
  isEmpty(d);
  try {
    d.exec('PRAGMA locking_mode = EXCLUSIVE');
    try {
      d.exec('BEGIN EXCLUSIVE');
    } catch (err) {
      if (isHeld((err as { errcode?: number }).errcode)) return false;
      throw err;
    }
    commitOrRollBack(d, work);
    return true;
  } finally {
    release(d);
    d.exec('PRAGMA busy_timeout = 5000');
  }
}
