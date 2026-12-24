// The selection that another one is made from: what it holds, and the values its form starts with.

import { getConfig } from '../config.js';
import * as db from '../db.js';
import type { SelectionSnapshot } from '../snapshot.js';
import type { Id } from '../../shared/types.js';
import { settingsOfSnapshot, type SnapshotSettings } from '../../shared/selectionSettings.js';
import { jevWasOff } from '../../shared/verdicts.js';

export interface Source {
  selectionId: Id;
  collectionId: Id;
  projectId: Id;
  status: db.PartStatus;
  snapshot: SelectionSnapshot | null;
  /** What the form starts with: the snapshot's values, and the config's where nobody knows them. */
  start: SnapshotSettings;
  /** Jev was switched off when the posts were selected, so they have no scores to judge. */
  jevOff: boolean;
}

/** Null when there is no such selection. */
export function readSource(selectionId: Id): Source | null {
  const row = db.selectionRecord(selectionId);
  if (!row) return null;
  const snapshot = db.selectionSnapshot(selectionId);
  return {
    selectionId,
    ...row,
    snapshot,
    start: settingsOfSnapshot(snapshot, getConfig().selection),
    jevOff: jevWasOff(snapshot),
  };
}
