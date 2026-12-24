// What the preview of a new selection answers, and what starting one answers with.

import type { Id } from './types.js';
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
  posts: { total: number; kept: number; withoutAnswer: number };
  channels: { total: number; kept: number; perChannel: ChannelPreview[] };
  /** The selection that is started from. */
  before: { posts: number; channels: number };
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
