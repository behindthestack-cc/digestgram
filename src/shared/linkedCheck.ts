// The check of a question or a digest, as its page and its method note show it (#148).

import type { ScopeCheckView } from './scopeCheck.js';

export type CheckNote = Pick<
  ScopeCheckView,
  'id' | 'runId' | 'status' | 'about' | 'error' | 'postQuestion' | 'ownQuestion' | 'model' | 'limits' | 'costUsd' | 'subscriptionTokens' | 'createdAt' | 'measurement' | 'reading' | 'smaller'
> & {
  /** Of a check that can’t tell: how many left-out posts its page shows to be read (#151). */
  toRead?: number;
};

/** What the button of a digest’s check says of its cost. */
export interface DigestOffer {
  limitUsd: number;
  /** Expected on the Claude subscription, with how many posts the second model reads at most. */
  tokens?: number;
  readsUpTo?: number;
}

export interface LinkedCheck {
  /** False for a result of a version without the check. */
  known: boolean;
  check: CheckNote | null;
  /** Why none was made. */
  why: string | null;
  /** Of a digest whose check can be started by its button, with the most it may cost; 0 where it asks nothing (#151). */
  offer?: DigestOffer;
  /** Of a digest written with the user's own instructions, which the check isn't about. */
  ownWriter?: true;
}

/** What the form of a question is told about the check of its selection. */
export interface CheckSwitch {
  /** False when the app or the project has the start by itself off. */
  automatic: boolean;
  /** Jev is off in the config: then there is no check at all, and no button. */
  jevOff: boolean;
  /** Why this selection gets no check; null when it can. */
  skipped: string | null;
  /** The most a check of this project may cost. */
  limitUsd: number;
  /** The chat models are on the Claude subscription, so that the button says the tokens too. */
  subscription?: true;
}
