// What the Compare page asks for: two selections of one collection.

import type { SelectionSnapshot } from '../server/snapshot.js';
import type { PartState } from './collections.js';
import type { GroupCounts, StageCounts } from './postPages.js';
import type { FieldComparison } from './snapshotCompare.js';
import type { Id } from './types.js';

export interface ComparedSelection {
  id: Id;
  /** Given or made from what was changed; null for the one a walk made. */
  name: string | null;
  status: PartState;
  /** As in `SelectionSummary`. */
  brokeOff?: boolean;
  stages?: StageCounts;
  createdAt: string;
  /** The run that made it; null when none did. */
  runId: Id | null;
  snapshot: SelectionSnapshot | null;
}

export interface Comparison {
  projectId: Id;
  projectName: string;
  collectionId: Id;
  first: ComparedSelection;
  second: ComparedSelection;
  /** Every post of the collection is in exactly one of the five. */
  groups: GroupCounts;
  /** Every value of the two snapshots, and whether it differs. */
  fields: FieldComparison[];
}
