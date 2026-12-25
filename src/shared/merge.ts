// Merging collections of one project into a new one: what the pages ask and are told (#159).

import type { PartState } from './collections.js';
import type { Id } from './types.js';

/** The longest short name a part can have. */
export const MAX_SHORT_NAME = 40;

/**
 * Two collections are warned about when the time all of them cover is less than this share of the
 * time that any of them covers: a comparison of them would be lopsided.
 */
export const MIN_SHARED_TIME = 0.8;

export const SHARED_TIME_UNKNOWN = 'The window of one of them wasn’t recorded, so whether they cover the same time can’t be checked.';

/** One collection that is to be merged, as the overlap shows it. */
export interface MergePartOverview {
  id: Id;
  /** The name the collection goes by. */
  name: string;
  /** A short name to start with, different from the others'. */
  shortName: string;
  status: PartState;
  posts: number;
  channels: number;
  /** The time it covers in unix seconds; `from` is null when the window wasn't recorded. */
  from: number | null;
  to: number;
}

export interface Overlap {
  total: number;
  /** In two or more of them. */
  inSeveral: number;
  inAll: number;
}

export interface MergePreview {
  parts: MergePartOverview[];
  posts: Overlap;
  channels: Overlap;
  /** The share of the time any part covers that all cover; null when a window is unknown. */
  sharedTime: number | null;
  /** Under `MIN_SHARED_TIME`. */
  uneven: boolean;
  /** Comment sets of all of them and of what they were made from, each once. */
  commentSets: number;
  /** Merged collections that were made of exactly these, with their names. */
  sameParts: { id: Id; names: string[] }[];
}

/** A part of a merged collection, as its page shows it. */
export interface MergedPart {
  sourceId: Id;
  name: string;
  shortName: string;
  status: PartState;
  /** The source collection is still there. */
  exists: boolean;
  posts: number;
  channels: number;
  from: number | null;
  to: number;
  /** The short names of the parts of a part that was itself merged. */
  inside: string[];
}

export interface MergedInfo {
  parts: MergedPart[];
  postsInSeveral: number;
  editedPosts: number;
  sharedTime: number | null;
  uneven: boolean;
  /** Comment sets of the parts and of what they were made from, that are still there, each once. */
  commentSets: number;
}

/** A collection that was made from one, as its page lists it. */
export interface MadeMerged {
  id: Id;
  /** The short names of its parts. */
  names: string[];
}

/** The name of a merged collection that the user didn't name. */
export const mergedName = (names: string[]): string => `Merged: ${names.join(' + ')}`;

/** A selection of a part that the first selection of a merged collection can start from. */
export interface TemplateChoice {
  selectionId: Id;
  /** The part's short name. */
  part: string;
  name: string;
  createdAt: string;
}

/** Where the settings of such a form come from; null when the project's present criteria stand in. */
export interface Template {
  from: Id | null;
  part: string | null;
  choices: TemplateChoice[];
}
