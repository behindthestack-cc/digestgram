// The written answers to what changed (#164). One is never overwritten: a newer one stands before it.

import type { ChangeAnswer } from '../../shared/findingNews.js';
import type { Id } from '../../shared/types.js';
import { getDb, type Row } from '../sqlite.js';

export function saveChangeAnswer(analysisId: Id, answer: ChangeAnswer): void {
  getDb()
    .prepare('INSERT INTO change_answers (analysis_id, since_id, answer, written_at) VALUES (?, ?, ?, ?)')
    .run(analysisId, answer.since.id, JSON.stringify(answer), answer.writtenAt);
}

/** The newest one for each earlier analysis. */
export function changeAnswers(analysisId: Id): ChangeAnswer[] {
  const rows = getDb()
    .prepare('SELECT answer FROM change_answers WHERE id IN (SELECT max(id) FROM change_answers WHERE analysis_id = ? GROUP BY since_id) ORDER BY id DESC')
    .all(analysisId) as Row[];
  return rows.map((r) => JSON.parse(r.answer as string) as ChangeAnswer);
}
