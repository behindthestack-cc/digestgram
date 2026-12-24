// What a selection made from a way out of a scope check was made for (#149).

import { getDb, json, type Row } from '../sqlite.js';
import type { Column } from '../../shared/questions.js';
import type { ByRole } from '../../shared/questionForm.js';
import type { Id } from '../../shared/types.js';

export interface MadeForRecord {
  sourceSelectionId: Id;
  question: string;
  columns: Column[];
  postQuestion: string | null;
  language: string | null;
  models: Partial<ByRole> | null;
}

export function insertMadeFor(selectionId: Id, r: MadeForRecord): void {
  getDb()
    .prepare('INSERT INTO selection_made_for (selection_id, source_selection_id, question, columns_json, post_question, language, models_json) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(selectionId, r.sourceSelectionId, r.question, JSON.stringify(r.columns), r.postQuestion, r.language, r.models ? JSON.stringify(r.models) : null);
}

export function madeForRecord(selectionId: Id): MadeForRecord | null {
  const r = getDb().prepare('SELECT * FROM selection_made_for WHERE selection_id = ?').get(selectionId) as Row | undefined;
  if (!r) return null;
  return {
    sourceSelectionId: r.source_selection_id as string,
    question: r.question as string,
    columns: json<Column[]>(r.columns_json, []),
    postQuestion: (r.post_question as string | null) ?? null,
    language: (r.language as string | null) ?? null,
    models: json<Partial<ByRole> | null>(r.models_json, null),
  };
}
