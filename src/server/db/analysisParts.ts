// The parts of an analysis that reads a selection without findings: what a digest's readers did.

import type { PartResult } from '../readers/read.js';
import { getDb } from '../sqlite.js';
import type { Id } from '../../shared/types.js';

/** Every part not yet reached, with how many posts it holds. */
export function planParts(analysisId: Id, posts: number[]): void {
  const insert = getDb().prepare("INSERT INTO analysis_parts (analysis_id, number, posts, state) VALUES (?, ?, ?, 'not_reached')");
  posts.forEach((n, i) => insert.run(analysisId, i + 1, n));
}

/** What one part did. It has a row for each post that its answer didn't leave out. */
export function savePartState(analysisId: Id, { number, state, error, rows }: PartResult<unknown>): void {
  getDb().prepare('UPDATE analysis_parts SET state = ?, error = ?, read_posts = ? WHERE analysis_id = ? AND number = ?').run(state, error, rows.length, analysisId, number);
}
