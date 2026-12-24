// The saved prompts, and where prompts were used.

import { getDb, newId, nowIso, type Row } from '../sqlite.js';
import { fold } from '../../shared/columnCheck.js';
import type { PromptUse, PromptValues } from '../../shared/prompts.js';
import type { Id } from '../../shared/types.js';

export interface StoredPrompt {
  id: Id;
  name: string;
  values: PromptValues;
  updatedAt: string;
  copiedFrom: { id: string; wording: number } | null;
}

const promptOf = (row: Row): StoredPrompt => ({
  id: row.id as string,
  name: row.name as string,
  values: JSON.parse(row.values_json as string) as PromptValues,
  updatedAt: row.updated_at as string,
  copiedFrom: row.copied_from === null ? null : { id: row.copied_from as string, wording: Number(row.copied_wording) },
});

export function storedPrompts(): StoredPrompt[] {
  return (getDb().prepare('SELECT * FROM prompts ORDER BY name_key').all() as Row[]).map(promptOf);
}

export function storedPrompt(id: Id): StoredPrompt | null {
  const row = getDb().prepare('SELECT * FROM prompts WHERE id = ?').get(id) as Row | undefined;
  return row ? promptOf(row) : null;
}

/** Whether another prompt than `but` has the name. */
export function nameTaken(name: string, but?: Id): boolean {
  return getDb().prepare('SELECT 1 FROM prompts WHERE name_key = ? AND id IS NOT ?').get(fold(name), but ?? null) !== undefined;
}

export function insertPrompt(name: string, values: PromptValues, copiedFrom: StoredPrompt['copiedFrom']): Id {
  const id = newId('prm');
  const ts = nowIso();
  getDb()
    .prepare('INSERT INTO prompts (id, name, name_key, values_json, created_at, updated_at, copied_from, copied_wording) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, name, fold(name), JSON.stringify(values), ts, ts, copiedFrom?.id ?? null, copiedFrom?.wording ?? null);
  return id;
}

export function updatePrompt(id: Id, { name, values, copiedFrom }: Pick<StoredPrompt, 'name' | 'values' | 'copiedFrom'>): void {
  getDb()
    .prepare('UPDATE prompts SET name = ?, name_key = ?, values_json = ?, updated_at = ?, copied_from = ?, copied_wording = ? WHERE id = ?')
    .run(name, fold(name), JSON.stringify(values), nowIso(), copiedFrom?.id ?? null, copiedFrom?.wording ?? null, id);
}

export function deletePrompt(id: Id): void {
  getDb().prepare('DELETE FROM prompts WHERE id = ?').run(id);
}

/** The analyses asked from a prompt, the newest first. */
export function usesOfPrompt(id: string): PromptUse[] {
  const rows = getDb()
    .prepare(
      `SELECT id, created_at, json_extract(snapshot, '$.question.recorded') AS question FROM analyses
       WHERE kind = 'question' AND json_extract(snapshot, '$.prompt.recorded.id') = ? ORDER BY created_at DESC, rowid DESC`,
    )
    .all(id) as Row[];
  return rows.map((r) => ({ analysisId: r.id as string, question: r.question as string, createdAt: r.created_at as string }));
}
