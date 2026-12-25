// The first selection of a merged collection has no selection to be made from, so it starts from the
// settings of a selection of one of its parts, or from the project's criteria when none is left (#159).
// From the second selection on everything is as for any collection.

import { getConfig } from '../config.js';
import * as db from '../db.js';
import { getDb } from '../db.js';
import { partsOf, topPartOf } from '../db/merged.js';
import { defaultsFor, type Source } from '../selections/source.js';
import { collectionRow } from './read.js';
import { fromFindingsOf } from '../../shared/madeFrom.js';
import type { TemplateChoice } from '../../shared/merge.js';
import { settingsOfSnapshot } from '../../shared/selectionSettings.js';
import { valueOf } from '../../shared/snapshotValue.js';
import type { Id } from '../../shared/types.js';

/** The selections of the parts whose settings can be started from, part by part, the newest first. */
function choicesOf(collectionId: Id): (TemplateChoice & { broad: boolean })[] {
  const parts = partsOf(collectionId);
  const tops = topPartOf(parts);
  const selections = getDb().prepare('SELECT id, name, status, created_at FROM selections WHERE collection_id = ? ORDER BY created_at DESC, rowid DESC');
  const walkTopic = getDb().prepare(
    `SELECT 1 FROM runs WHERE kind = 'walk' AND json_extract(stats_json, '$.walkTopic.selectionId') = ?`,
  );
  return parts
    .filter((p) => p.parentId === null)
    .sort((a, b) => a.place - b.place)
    .flatMap((top) => {
      const sources = [...new Set(parts.filter((p) => tops.get(p.id) === top).map((p) => p.sourceId))];
      return sources.flatMap((source) =>
        (selections.all(source) as Record<string, unknown>[])
          .filter((s) => s.status !== 'being_made' && !fromFindingsOf(db.selectionSnapshot(s.id as string)))
          .map((s) => ({
            selectionId: s.id as string,
            part: top.shortName,
            name: (s.name as string | null) ?? '',
            createdAt: s.created_at as string,
            broad: walkTopic.get(s.id as string) !== undefined,
          })),
      );
    });
}

export type TemplateResult = { ok: true; source: Source } | { ok: false; error: string; status: number };

/** `from` names a selection of a part; without it the first part's is taken. */
export function templateSource(collectionId: Id, from: Id | undefined): TemplateResult {
  const row = collectionRow(collectionId);
  if (!row) return { ok: false, error: 'Collection not found.', status: 404 };
  if (partsOf(collectionId).length === 0) {
    return { ok: false, error: 'Only a merged collection starts a selection from its parts; make a new one from one of its selections.', status: 400 };
  }
  if (row.status === 'being_made') return { ok: false, error: 'This collection is still being made.', status: 400 };
  const choices = choicesOf(collectionId);
  const chosen = from === undefined ? (choices.find((c) => !c.broad) ?? choices[0]) : choices.find((c) => c.selectionId === from);
  if (from !== undefined && !chosen) return { ok: false, error: 'That selection of a part is not there any more. Choose another.', status: 400 };
  const snapshot = chosen ? db.selectionSnapshot(chosen.selectionId) : null;
  return {
    ok: true,
    source: {
      selectionId: chosen?.selectionId ?? '',
      collectionId,
      projectId: row.projectId,
      status: 'finished',
      snapshot,
      start: settingsOfSnapshot(snapshot, defaultsFor(row.projectId)),
      jevOff: !getConfig().jev.enabled,
      model: valueOf(snapshot?.jev.model),
      fresh: {
        from: chosen?.selectionId ?? null,
        part: chosen?.part ?? null,
        choices: choices.map(({ broad: _broad, ...choice }) => choice),
      },
    },
  };
}
