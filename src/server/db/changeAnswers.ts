// The written answers to what changed (#164). One is never overwritten: a newer one stands before it.

import type { ChangeAnswer, ChangeRuns } from '../../shared/findingNews.js';
import type { Id } from '../../shared/types.js';
import { getDb, type Row } from '../sqlite.js';
import { tokensOf } from '../../shared/subscription.js';

export function saveChangeAnswer(analysisId: Id, answer: ChangeAnswer): void {
  getDb()
    .prepare('INSERT INTO change_answers (analysis_id, since_id, answer) VALUES (?, ?, ?)')
    .run(analysisId, answer.since.id, JSON.stringify(answer));
}

/** The newest one for each earlier analysis. */
export function changeAnswers(analysisId: Id): ChangeAnswer[] {
  const rows = getDb()
    .prepare('SELECT answer FROM change_answers WHERE id IN (SELECT max(id) FROM change_answers WHERE analysis_id = ? GROUP BY since_id) ORDER BY id DESC')
    .all(analysisId) as Row[];
  return rows.map((r) => JSON.parse(r.answer as string) as ChangeAnswer);
}

/** The runs that wrote, or tried to write, one of them; null where there was none. */
export function changeRuns(analysisId: Id): ChangeRuns | null {
  const rows = getDb()
    .prepare(
      `SELECT id, status, error, json_extract(stats_json, '$.cost.totalUsd') AS cost,
         json_extract(stats_json, '$.cost.subscriptionTokens') AS tokens FROM runs
       WHERE analysis_id = ? AND json_extract(stats_json, '$.changeAnswer') IS NOT NULL ORDER BY created_at DESC, rowid DESC`,
    )
    .all(analysisId) as Row[];
  const latest = rows[0];
  if (!latest) return null;
  return {
    id: latest.id as string,
    status: latest.status as ChangeRuns['status'],
    error: (latest.error as string | null) ?? null,
    costUsd: rows.reduce((sum, r) => sum + Number(r.cost ?? 0), 0),
    ...tokensOf({ subscriptionTokens: rows.reduce((sum, r) => sum + Number(r.tokens ?? 0), 0) }),
  };
}

/**
 * How many answers there are to read, one for each pair of analyses, that go with these analyses, and
 * how many of others that stay were compared with one of these.
 */
export function answersOfAndSince(analysisIds: Id[]): { of: number; since: number } {
  const gone = 'SELECT value FROM json_each(?1)';
  const count = (where: string) =>
    Number(
      (getDb().prepare(`SELECT count(*) AS n FROM (SELECT 1 FROM change_answers WHERE ${where} GROUP BY analysis_id, since_id)`).get(JSON.stringify(analysisIds)) as Row).n,
    );
  return { of: count(`analysis_id IN (${gone})`), since: count(`since_id IN (${gone}) AND analysis_id NOT IN (${gone})`) };
}
