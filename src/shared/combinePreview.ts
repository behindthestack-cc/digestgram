// What the page is told before two selections are combined (#160).

import type { CombineOperation } from './combine.js';
import type { Id } from './types.js';

export interface PreviewSide {
  id: Id;
  name: string;
  /** To start with, different from the other's. */
  shortName: string;
  collection: { id: Id; name: string };
  kept: number;
  unanswered: number;
  incomplete: boolean;
  commentSets: number;
}

export interface Sizes {
  sizes: Record<CombineOperation, number>;
  /** The kept posts of the two: only the first's, both's, only the second's. */
  overlap: { onlyFirst: number; both: number; onlySecond: number };
  /** Of each side: its posts without an answer, and the kept posts of the other that its collection never had. */
  unanswered: [number, number];
  neverInOther: [number, number];
  /** Of those only the first kept, the second has no answer for so many; and the other way round. */
  unansweredInOther: [number, number];
  /** Posts both collections have with different texts. */
  edited: number;
}

export type CombinePreview = Sizes & {
  sides: [PreviewSide, PreviewSide];
  /** Null for two selections of one collection. */
  merge: null | {
    /** A new merged collection would be made first. */
    needed: boolean;
    /** One of the two holds the other as a part, and is used as it is. */
    held: boolean;
    /** Short names for the two collections, where a merge needs them. */
    shortNames: [string, string];
    uneven: boolean;
    sharedTime: number | null;
  };
};
