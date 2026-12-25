// What the page is told before two selections are combined (#160).

import type { Sizes } from '../server/combined/sizes.js';
import type { Id } from './types.js';

export interface PreviewSide {
  id: Id;
  name: string;
  /** To start with, different from the other's. */
  shortName: string;
  collection: { id: Id; name: string };
  /** The posts of its collection. */
  posts: number;
  kept: number;
  unanswered: number;
  incomplete: boolean;
  commentSets: number;
}

export type CombinePreview = Sizes & {
  sides: [PreviewSide, PreviewSide];
  sameCollection: boolean;
  /** Only of two different collections. */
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
