// What the preview of a new selection answers, and what starting one answers with.

import type { Id } from './types.js';
import type { WalkTopic } from './walkTopic.js';
import type { KnownSettings, SelectionSettings, SettingOrigins } from './selectionSettings.js';

/** The value being moved, which the examples are chosen by. */
export const MOVABLE = ['relevanceThreshold', 'minSignal', 'promotion', 'off_topic'] as const;
export type Movable = (typeof MOVABLE)[number];

/** A post near the line. */
export interface PreviewPost {
  channel: string;
  date: number;
  url: string;
  text: string;
  relevance: number;
  signal: number;
  kind: string | null;
  keep: boolean;
  reason: string | null;
}

export interface ChannelPreview {
  tgId: string;
  title: string;
  /** Surviving posts with the settings asked about. */
  kept: number;
  /** Surviving posts in the selection that is started from. */
  before: number;
}

/** What asking Jev will take, when a new selection needs answers. */
export interface AskEstimate {
  /** Posts Jev is asked about. */
  posts: number;
  requests: number;
  /** Posts whose stored answer is used again. */
  reused: number;
  /** Of those to ask, posts Jev refused before and may refuse again. */
  refusedBefore: number;
  /** Null when the model's price isn't known. */
  costUsd: number | null;
  seconds: number;
  /** Why answers that are there can't be used; null otherwise. */
  why: string | null;
  /** What stands in the way of asking, such as a missing key; null when nothing does. */
  blocked: string | null;
}

export interface SelectionPreview {
  settings: SelectionSettings;
  /** What the form starts with, and which of it is known. A value nobody knows is the config's. */
  start: SelectionSettings;
  origins: SettingOrigins;
  known: KnownSettings;
  /** Jev was switched off: every post is kept without having been asked, so no scores mean anything. */
  jevOff: boolean;
  /** False when Jev was asked without the question for the kind of post, so dropping kinds decides nothing. */
  kindsAsked: boolean;
  collectionStatus: 'finished' | 'incomplete' | 'being_made';
  /** The walk topic of the collection while the criteria differ from it; null when they don't or nobody knows it. */
  walkTopic: WalkTopic | null;
  posts: { total: number; kept: number; withoutAnswer: number };
  channels: { total: number; kept: number; perChannel: ChannelPreview[] };
  /** The selection that is started from. */
  before: { posts: number; channels: number };
  /** What Jev would be asked; null when the change needs no question to it. */
  ask: AskEstimate | null;
  /** What differs from the selection that is started from, in words. */
  differences: string[];
  /** Surviving posts that the one started from doesn't have, and those of it that are gone. */
  added: number;
  removed: number;
  /** The name the selection gets without one of its own. */
  madeName: string;
  examples: { above: PreviewPost[]; below: PreviewPost[] };
}

export interface StartedSelection {
  runId: Id;
  selectionId: Id;
}
