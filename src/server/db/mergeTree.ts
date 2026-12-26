// What a merge reads of its collections and writes: the tree of its parts, and each post once.

import type { PartState } from '../../shared/collections.js';
import type { ChannelRecord, Id } from '../../shared/types.js';
import type { Reading } from './readings.js';

/** What one walk did: its channels and edges. */
export interface Walk {
  channels: ChannelRecord[];
  edges: { from: string; to: string }[];
  readings: Reading[];
}

/** A collection in the tree of what a merge is made of; one that was itself merged has its parts. */
export interface Node {
  sourceId: Id;
  /** The given name, or that of a merged collection; '' where its date and window name it. */
  name: string;
  shortName: string;
  status: PartState;
  snapshot: string | null;
  /** When its walk ended, as an ISO time. */
  readAt: string;
  createdAt: string;
  parts: Node[];
  /** Only of one without parts. */
  walk: Walk | null;
}

export interface PartPost {
  id: number;
  channel: string;
  msgId: number;
  text: string;
  /** The parts without parts that had it. */
  origins: Node[];
  /** The one whose reading the stored row holds. */
  version: Node;
  edited: boolean;
}

export interface Read {
  node: Node;
  /** In the order in which they are stored. */
  posts: PartPost[];
}

export interface MergedPost {
  /** The stored row of a part's collection whose reading counts. */
  sourcePostId: number;
  channel: string;
  msgId: number;
  version: Node;
  origins: Set<Node>;
  /** The texts that were read of it differ. */
  edited: boolean;
}

export interface Merged {
  /** In the order in which they are stored. */
  posts: MergedPost[];
  channels: ChannelRecord[];
  edges: { from: string; to: string }[];
}
