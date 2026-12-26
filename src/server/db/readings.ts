// How far each walk really read each channel (#163): to the start of the window or the first post, or
// only until a limit cut it. A walk from before this has nothing here.

import type { Id } from '../../shared/types.js';
import { getDb, type Row } from '../sqlite.js';

/** Whether a reading reached the start of its window or the first post, or a limit cut it (#163). */
export type Reach = 'whole' | 'cut';

export interface Reading {
  tgId: string;
  /** When the reading of the channel began, as an ISO time: a post published while it went on may be missing. */
  readAt: string;
  reach: Reach;
}

/** Notes what a walk's reading of a channel says of itself; nothing where it says nothing. */
export function noteReading(collectionId: Id, tgId: string, readAt: string, posts: unknown): void {
  const reach = (posts as { reach?: Reach }).reach;
  if (!reach) return;
  getDb()
    .prepare('INSERT OR REPLACE INTO channel_readings (collection_id, tg_id, read_at, reach) VALUES (?, ?, ?, ?)')
    .run(collectionId, tgId, readAt, reach);
}

const readingsOf = (rows: Row[]): Reading[] => rows.map((r) => ({ tgId: r.tg_id as string, readAt: r.read_at as string, reach: r.reach as Reach }));

export const readingsOfCollection = (id: Id): Reading[] => readingsOf(getDb().prepare('SELECT * FROM channel_readings WHERE collection_id = ?').all(id) as Row[]);

export const readingsOfPart = (partId: number): Reading[] => readingsOf(getDb().prepare('SELECT * FROM part_readings WHERE part_id = ?').all(partId) as Row[]);

export function writePartReadings(partId: number, readings: Reading[]): void {
  const add = getDb().prepare('INSERT INTO part_readings (part_id, tg_id, read_at, reach) VALUES (?, ?, ?, ?)');
  for (const r of readings) add.run(partId, r.tgId, r.readAt, r.reach);
}
