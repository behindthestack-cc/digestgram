// Refreshing a collection (#161): the plan the user sees before the start, and the chain of steps.

import type { Id, ModelSource } from './types.js';

/** What something is the refresh of. Kept as it was at that moment; the original may be deleted. */
export interface RefreshOf {
  id: Id;
  /** Its name then; null where it had none of its own. */
  name: string | null;
  createdAt: string;
  /** The walk read the channels of the earlier walk, so depth and “found through” are that walk's. */
  sameChannels?: boolean;
  /** Those before it in its line, the nearest first, so that the line holds when one in between is deleted. */
  before?: Id[];
  /** Collections before that one, and those of broken attempts, whose stored answers count too. */
  also?: Id[];
  /** It is still there. */
  there?: boolean;
  /** Where it isn't: the nearest before it that is. */
  nearest?: Id;
}

export type RefreshChannels = 'again' | 'same';
/**
 * The new window: as long as the old one and up to now, or from when the old one was read. That is the
 * start of the old reading: each channel was read a little later, and nothing in between may be lost.
 */
export type RefreshWindow = 'same' | 'since';
/** Where the recorded models are of another source than today's: today's model of each role, or the recorded ones (#182). */
export type RefreshModels = 'current' | 'original';

export interface RefreshChoice {
  channels: RefreshChannels;
  window: RefreshWindow;
  /** Absent means “current”. */
  models?: RefreshModels;
  /** The ids of the selections and analyses that are applied again; absent means all that can be. */
  ticked?: Id[];
  /** The ids of the selections whose comments are fetched again. */
  comments?: Id[];
}

export type StepKind = 'walk' | 'merge' | 'selection' | 'comments' | 'question' | 'digest';
export type StepState = 'waiting' | 'running' | 'asking' | 'done' | 'failed' | 'cancelled';
/** Going on, waiting for your answer, stopped, or done. */
export type RefreshState = 'running' | 'asking' | 'stopped' | 'done';

export interface Cost {
  /** Dollars; null when nobody knows. */
  most: number | null;
  /** What is expected, where that follows from the window; null when it doesn't. */
  expected: number | null;
  /** The same in tokens of the Claude subscription; absent where nothing is asked there. */
  mostTokens?: number;
  expectedTokens?: number;
}

export interface PlanLine {
  kind: StepKind;
  label: string;
  cost: Cost;
  /** From the old run; null when unknown. */
  seconds: number | null;
  /** What it asks of Telegram; '' for nothing. */
  telegram: string;
  /** Dollars of the most that the check beside it takes (#148); absent when none starts. */
  checkUsd?: number;
}

export interface PlanAnalysis {
  id: Id;
  kind: 'question' | 'digest';
  label: string;
  /** Why it can't be done again; null when it can. */
  why: string | null;
  /** It read comments, so it needs the comments of its selection. */
  needsComments: boolean;
}

export interface PlanSelection {
  id: Id;
  label: string;
  /** The walk makes it, whatever is ticked. */
  byWalk: boolean;
  why: string | null;
  analyses: PlanAnalysis[];
  /** The settings of its last comment set; null when it had none. */
  comments: { words: string } | null;
}

export interface Assumed {
  what: string;
  used: string;
  from: string;
}

/** The two ways to repeat results whose models are of another source than today's, with what each costs. */
export interface RefreshSources {
  current: { total: Cost; /** A question is read again in full by another reader model. */ otherReader: boolean };
  /** `models` as they are called; `why` they can't be asked now, null when they can. */
  original: { models: string[]; total: Cost; why: string | null };
}

export interface RefreshPreview {
  choice: RefreshChoice;
  /** Where the switch in Settings sends the chat models now. The start sends it back, so that nothing starts at other amounts than were shown. */
  source: ModelSource;
  /** Absent where every recorded model is of today's source, so there is nothing to choose. */
  sources?: RefreshSources;
  selections: PlanSelection[];
  lines: PlanLine[];
  /** `seconds` are those that are known, and `untimed` is how many lines say none. */
  total: Cost & { seconds: number; untimed: number };
  /** The numbers the estimate comes from. */
  basis: string;
  /** `perChannel`: at most so many posts of a channel are read, the newest, so that not every day need be there. */
  window: { fromMs: number; untilMs: number; perChannel: number };
  /** What will be missing, for reasons known now, in sentences. */
  missing: string[];
  /** Values the old collection didn't record, with what is used instead. */
  assumed: Assumed[];
  blocked: string | null;
  /** Why the questions and digests can't be asked now, where the usage stop or a reached limit holds their models; the refresh can start all the same. */
  held?: string;
  /**
   * Where the collection began with other seed channels than the project has today, and it is known which (#172):
   * how many it began with, how many the project has, and how many of the former aren't among the latter.
   */
  otherSeeds?: { began: number; today: number; notToday: number };
  /** The project of the collection, where its walk, or a part's, didn't finish: it is warned about (#165). */
  incompleteOf?: Id;
}

export interface RefreshStepView {
  number: number;
  kind: StepKind;
  label: string;
  state: StepState;
  runId: Id | null;
  /** The collection, selection or analysis it made. */
  result: { kind: 'collection' | 'selection' | 'analysis' | 'digest' | 'commentSet'; id: Id } | null;
  error: string | null;
  /** While it asks: what was shown before the start and what it costs now; null is unknown. */
  price: { shownUsd: number | null; nowUsd: number | null; nowHighUsd: number | null } | null;
  notes: string[];
  /** A walk that stopped before it was done, which can be walked again or taken as it is. */
  walkBrokeOff?: true;
}

export interface RefreshView {
  id: Id;
  projectId: Id;
  /** Absent where the project is gone. */
  projectName?: string;
  of: RefreshOf;
  state: RefreshState;
  choice: RefreshChoice;
  steps: RefreshStepView[];
  createdAt: string;
}

export interface CollectionLine {
  of: RefreshOf | null;
  /** The collections made as its refresh, or as that of a deleted one between, oldest first. */
  next: Id[];
  refreshes: { id: Id; state: RefreshState; createdAt: string }[];
}
