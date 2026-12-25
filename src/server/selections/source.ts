// The selection that another one is made from: what it holds, and the values its form starts with.

import { getConfig } from '../config.js';
import * as db from '../db.js';
import { topicForProject } from '../pipeline/brief.js';
import type { SelectionSnapshot } from '../snapshot.js';
import type { PartState } from '../../shared/collections.js';
import type { Template } from '../../shared/merge.js';
import type { Id } from '../../shared/types.js';
import { settingsOfSnapshot, type SnapshotSettings } from '../../shared/selectionSettings.js';
import { valueOf } from '../../shared/snapshotValue.js';
import { jevWasOff } from '../../shared/verdicts.js';
import { RULE_KEYS, type PrefilterSettings } from '../../shared/prefilterSettings.js';

export interface Source {
  selectionId: Id;
  collectionId: Id;
  projectId: Id;
  status: PartState;
  snapshot: SelectionSnapshot | null;
  /** What the form starts with: the snapshot's values, and the config's where nobody knows them. */
  start: SnapshotSettings;
  /** Jev was switched off when the posts were selected, so they have no scores to judge. */
  jevOff: boolean;
  /**
   * Set for the first selection of a merged collection (#159): `snapshot` and `start` are a
   * template only, `selectionId` may be '', and no post has a verdict yet.
   */
  fresh?: Template;
  /** The values of the form are applied even where they equal `start` (#149). */
  apply?: boolean;
  /** The snapshot's model, when it says one. */
  model: string | undefined;
}

/** What stands in for values that nobody knows: the config's thresholds and model, and the project's brief. */
export function defaultsFor(projectId: Id) {
  const config = getConfig();
  const project = db.getProject(projectId);
  const brief = project ? topicForProject(project) : null;
  return {
    ...config.selection,
    model: config.jev.model,
    prefilter: Object.fromEntries(RULE_KEYS.map((k) => [k, config.prefilter[k]])) as unknown as PrefilterSettings,
    ...(brief ? { criteria: { topicStatement: brief.topicStatement, coverage: brief.coverage, filterRules: brief.filterRules } } : {}),
  };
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
    start: settingsOfSnapshot(snapshot, defaultsFor(row.projectId)),
    jevOff: jevWasOff(snapshot),
    model: valueOf(snapshot?.jev.model),
  };
}
