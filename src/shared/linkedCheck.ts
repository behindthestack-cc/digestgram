// The check of a question or a digest, as its page and its method note show it (#148).

import type { ScopeCheckView } from './scopeCheck.js';

export type CheckNote = Pick<
  ScopeCheckView,
  'id' | 'runId' | 'status' | 'error' | 'postQuestion' | 'ownQuestion' | 'model' | 'limits' | 'costUsd' | 'createdAt' | 'measurement' | 'smaller'
>;

export interface LinkedCheck {
  /** False for a result of a version without the check. */
  known: boolean;
  check: CheckNote | null;
  /** Why none was made. */
  why: string | null;
}
