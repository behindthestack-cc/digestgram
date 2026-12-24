// The user's own questions: those of a comment set, and those a project remembers for the next form.

import { sameQuestion, valuesOf, type QuestionDraft, type SetQuestion } from '../../shared/commentQuestions.js';
import type { Id } from '../../shared/types.js';
import { getDb, json, newId, type Row } from '../sqlite.js';

/**
 * The questions of a set in their order, each with the values it can be answered with. Whoever shows,
 * counts or filters by a set's questions takes them from here.
 */
export function questionsOfSet(setId: Id): SetQuestion[] {
  const rows = getDb().prepare('SELECT id, kind, words, options FROM comment_questions WHERE set_id = ? ORDER BY position').all(setId) as Row[];
  return rows.map((r) => {
    const question = { id: r.id as string, kind: r.kind as SetQuestion['kind'], words: r.words as string, options: json<string[]>(r.options, []) };
    return { ...question, values: valuesOf(question) };
  });
}

/** Puts questions behind those the set has. Call inside a transaction. */
export function insertQuestions(setId: Id, drafts: readonly QuestionDraft[]): void {
  const db = getDb();
  const { n } = db.prepare('SELECT coalesce(max(position) + 1, 0) AS n FROM comment_questions WHERE set_id = ?').get(setId) as Row;
  const insert = db.prepare('INSERT INTO comment_questions (set_id, id, position, kind, words, options) VALUES (?, ?, ?, ?, ?, ?)');
  drafts.forEach((q, i) => insert.run(setId, newId('cq'), Number(n) + i, q.kind, q.words, JSON.stringify(q.options)));
}

/** The question of the set that asks what `draft` asks, if one does. */
export const questionLike = (setId: Id, draft: QuestionDraft): SetQuestion | undefined => questionsOfSet(setId).find((q) => sameQuestion(q, draft));

const asDraft = ({ kind, words, options }: QuestionDraft): QuestionDraft => ({ kind, words, options });

/** Keeps the questions as those the project asked last; none empties what was kept. */
export function rememberQuestions(selectionId: Id, drafts: readonly QuestionDraft[]): void {
  getDb()
    .prepare(
      `UPDATE projects SET comment_questions = ?
       WHERE id = (SELECT c.project_id FROM selections s JOIN collections c ON c.id = s.collection_id WHERE s.id = ?)`,
    )
    .run(drafts.length ? JSON.stringify(drafts.map(asDraft)) : null, selectionId);
}

export function rememberedQuestions(selectionId: Id): QuestionDraft[] {
  const row = getDb()
    .prepare(
      `SELECT p.comment_questions FROM selections s JOIN collections c ON c.id = s.collection_id JOIN projects p ON p.id = c.project_id
       WHERE s.id = ?`,
    )
    .get(selectionId) as Row | undefined;
  return json<QuestionDraft[]>(row?.comment_questions, []);
}
