// The posts of an analysis whose findings were taken over from an earlier one (#161).

import type { Id } from '../../shared/types.js';
import { getDb, type Row } from '../sqlite.js';
import { inTransaction } from './parts.js';

export interface TakenPost {
  postId: number;
  /** Its post in the analysis the findings come from. */
  oldPostId: number;
  fromAnalysisId: Id;
  fromName: string;
  readAt: string;
}

export function takenPosts(analysisId: Id): Map<number, Omit<TakenPost, 'oldPostId'>> {
  const rows = getDb().prepare('SELECT * FROM taken_over_posts WHERE analysis_id = ?').all(analysisId) as Row[];
  return new Map(
    rows.map((r) => [
      Number(r.post_id),
      { postId: Number(r.post_id), fromAnalysisId: r.from_analysis_id as string, fromName: r.from_name as string, readAt: r.read_at as string },
    ]),
  );
}

/** Of how many posts the findings were taken over, by where and when they were really read. */
export function takenOverSummary(analysisId: Id): { posts: number; from: string; readAt: string }[] {
  const rows = getDb()
    .prepare('SELECT count(*) AS n, from_name, read_at FROM taken_over_posts WHERE analysis_id = ? GROUP BY from_analysis_id ORDER BY read_at')
    .all(analysisId) as Row[];
  return rows.map((r) => ({ posts: Number(r.n), from: r.from_name as string, readAt: r.read_at as string }));
}

/**
 * Stores what an analysis takes over, with the findings of these posts and their exclusions.
 * `withoutPost` also takes the findings that name no post, which is right only when everything the
 * old analysis read is taken over. They get part 0, so that they stand before those newly read, and
 * keep their order; those of a second analysis stand after those of the first.
 */
export function takeOver(analysisId: Id, fromAnalysisId: Id, posts: TakenPost[], withoutPost: boolean): void {
  inTransaction(() => {
    const d = getDb();
    const insert = d.prepare('INSERT INTO taken_over_posts (analysis_id, post_id, from_analysis_id, from_name, read_at) VALUES (?, ?, ?, ?, ?)');
    for (const p of posts) insert.run(analysisId, p.postId, p.fromAnalysisId, p.fromName, p.readAt);
    const columns = (d.prepare("SELECT name FROM pragma_table_info('findings') WHERE name NOT IN ('id', 'analysis_id', 'part', 'position', 'post_id', 'number')").all() as Row[])
      .map((c) => c.name as string)
      .join(', ');
    const rows = d.prepare('SELECT id, post_id FROM findings WHERE analysis_id = ? ORDER BY part, position').all(fromAnalysisId) as Row[];
    const copy = d.prepare(
      `INSERT INTO findings (analysis_id, part, position, post_id, number, ${columns}) SELECT ?, 0, ?, ?, ?, ${columns} FROM findings WHERE id = ?`,
    );
    const to = new Map(posts.map((p) => [p.oldPostId, p.postId]));
    let position = Number((d.prepare('SELECT count(*) AS n FROM findings WHERE analysis_id = ?').get(analysisId) as Row).n);
    for (const r of rows) {
      const postId = r.post_id === null ? null : to.get(Number(r.post_id));
      if (postId === undefined || (postId === null && !withoutPost)) continue;
      position++;
      copy.run(analysisId, position, postId, position, Number(r.id));
    }
  });
}

/** How many analyses hold findings taken over from these and aren't among them. */
export function tookOverFrom(analysisIds: Id[]): number {
  const list = JSON.stringify(analysisIds);
  const row = getDb()
    .prepare(
      `SELECT count(DISTINCT analysis_id) AS n FROM taken_over_posts
       WHERE from_analysis_id IN (SELECT value FROM json_each(?1)) AND analysis_id NOT IN (SELECT value FROM json_each(?1))`,
    )
    .get(list) as Row;
  return Number(row.n);
}
