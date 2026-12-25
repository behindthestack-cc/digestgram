// What the preview of a new selection answers, and what starting one answers with.

import type { PartState } from './collections.js';
import type { Id } from './types.js';
import type { WalkTopic } from './walkTopic.js';
import type { KnownSettings, SelectionSettings, SettingOrigin, SettingOrigins } from './selectionSettings.js';
import type { RuleKey } from './prefilterSettings.js';
import type { Template } from './merge.js';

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

/** A post that a rule lets in or drops. */
export interface RulePost {
  channel: string;
  date: number;
  url: string;
  text: string;
}

export interface RuleEffect {
  /** The reason of the prefilter: for posts let in the one that dropped them, else the one that drops them now. */
  reason: string;
  count: number;
  examples: RulePost[];
}

export interface RuleEffects {
  letIn: RuleEffect[];
  dropped: RuleEffect[];
  /** Posts that pass now and have no answer yet: neither kept nor dropped. */
  wouldAsk: number;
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
  ruleOrigins: Record<RuleKey, SettingOrigin>;
  /** Where today's code can't do what a stored rule of the old selection says. */
  ruleNotes: string[];
  /** What other prefilter rules change; null while they are unchanged. */
  rules: RuleEffects | null;
  known: KnownSettings;
  /** Jev was switched off: every post is kept without having been asked, so no scores mean anything. */
  jevOff: boolean;
  /** False when Jev was asked without the question for the kind of post, so dropping kinds decides nothing. */
  kindsAsked: boolean;
  collectionStatus: PartState;
  /** Of a merged collection: the parts that were incomplete when merged (#159). */
  incompleteParts?: string[];
  /**
   * The walk topic of the collection while the criteria differ from it; null when they don't or
   * nobody knows it. `reconstructed` when a part of it was worked out later and not recorded.
   */
  walkTopic: (WalkTopic & { reconstructed?: true }) | null;
  posts: { total: number; kept: number; withoutAnswer: number; droppedByPrefilter?: number };
  channels: { total: number; kept: number; perChannel: ChannelPreview[] };
  /** The selection that is started from. */
  before: { posts: number; channels: number };
  /** What Jev would be asked; null when the change needs no question to it. */
  ask: AskEstimate | null;
  /** What differs from the selection that is started from, in words. */
  differences: string[];
  /** Only of the first selection of a merged collection, which starts from a part's settings (#159). */
  template?: Template;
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
