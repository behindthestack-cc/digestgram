// What the pages of projects, collections and selections ask for.

import type { FromChanges } from './changes.js';
import type { CombinationView } from './combine.js';
import type { DigestLength } from './digestLength.js';
import type { CollectionSnapshot, SelectionSnapshot } from '../server/snapshot.js';
import type { ChannelRecord, Id } from './types.js';
import type { Seed } from './seeds.js';
import type { StageCounts } from './postPages.js';
import type { FromFindings, MadeFromIt } from './madeFrom.js';
import type { FieldComparison } from './snapshotCompare.js';
import type { MadeMerged, MergedInfo } from './merge.js';

/** `being_made` while it is written; `incomplete` when the making ended before everything was in it. */
export type PartState = 'being_made' | 'finished' | 'incomplete';

export interface DigestRef {
  id: Id;
  title: string;
  createdAt: string;
  posts: number | null;
  /** The chat cost of its run; null when nothing says what this digest cost on its own. */
  costUsd: number | null;
  /** The whole run's cost as the digest stored it; shown when `costUsd` is unknown. */
  runCostUsd: number | null;
  subscriptionTokens?: number;
  /** How long it was asked to be; absent in one from before the lengths (#112). */
  length?: DigestLength;
  /** The questions asked about only the posts it cites (#113); absent when there are none. */
  madeFromIt?: MadeFromIt[];
}

export interface SelectionSummary {
  id: Id;
  /** Given or made from what was changed; null for the one a walk made. */
  name: string | null;
  status: PartState;
  /** Of an incomplete one: the filtering didn't run to its end, rather than a request having failed. */
  brokeOff?: boolean;
  /** It holds the answers to a walk topic of its own, which is broader than the criteria on purpose. */
  ofWalkTopic?: true;
  createdAt: string;
  /** The run that made it; null when none did. */
  runId: Id | null;
  stages: StageCounts;
  /** Jev's cost of the run that made it; null when unknown. */
  costUsd: number | null;
  digests: DigestRef[];
  /** Of one that was chosen from findings (#113). */
  fromFindings?: FromFindings & { deleted: boolean };
  /** Of one combined from two others (#160). */
  combination?: CombinationView;
  /** Of one made of a group of two collections compared (#163), with whether they are still there. */
  fromChanges?: FromChanges & { deleted: { earlier: boolean; later: boolean } };
}

export interface CollectionSummary {
  id: Id;
  /** Given by the user; null for the made name, which is its date and window. */
  name: string | null;
  /** The short names of the parts of a merged collection (#159). */
  mergedOf?: string[];
  /** The collection this one is the refresh of, or the nearest before that one if it was deleted (#161). */
  refreshOf?: Id;
  status: PartState;
  createdAt: string;
  runId: Id | null;
  /** Posts read. */
  posts: number;
  /** Channels the walk reached, with those it ended before reading. */
  channelCount: number;
  /** When its window began, and how long it was. */
  window: CollectionSnapshot['window'] | null;
  /** The seed channels its walk began with, of a merged one those of its walks (#165); absent when unknown. */
  seeds?: Seed[];
  selections: SelectionSummary[];
}

export interface ProjectCollections {
  collections: CollectionSummary[];
  /** Digests of this project that are of no selection of it, mostly from old data. */
  digestsWithoutSelection: DigestRef[];
}

export interface CollectionCounts {
  read: number;
  /** Posts Telegram had no text for; a text tool can't see what is in them. */
  withoutText: number;
  /** The selection the next two are of: the one the walk made. Null when the collection has none. */
  selectionId: Id | null;
  droppedByPrefilter: number | null;
  /** Posts Jev answered about; 0 when Jev was off. */
  judged: number | null;
}

export interface CollectionDetail extends CollectionSummary {
  projectId: Id;
  projectName: string;
  snapshot: CollectionSnapshot | null;
  counts: CollectionCounts;
  channels: ChannelRecord[];
  /** What a merged collection was made from (#159). */
  merged?: MergedInfo;
  /** The merged collections that were made from this one. */
  mergedInto?: MadeMerged[];
}

export interface SelectionDetail extends SelectionSummary {
  projectId: Id;
  projectName: string;
  collection: { id: Id; name: string | null; mergedOf?: string[]; incompleteParts?: string[]; status: PartState; createdAt: string; window: CollectionSnapshot['window'] | null };
  snapshot: SelectionSnapshot | null;
  /** The snapshot names the selection this one was made from, and that one was deleted. */
  madeFromDeleted: boolean;
  /** It started with the settings of a selection of another collection (#159), so the two can't be compared. */
  startedElsewhere?: true;
  /** What it asked otherwise than the selection it was made from; none when that one isn't there. */
  changed?: FieldComparison[];
}
