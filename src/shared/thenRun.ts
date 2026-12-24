// What “Run now” runs on the selection it makes: nothing, the digest, or a supplied or saved prompt.

import type { Id } from './types.js';

export const NOTHING = 'nothing';
export const DIGEST = 'digest';

/** What a project without the choice does, which is every project from before it (ADR 0001 adds no field). */
export const UNSET_CHOICE = DIGEST;

/**
 * What a run runs on its selection, kept in its stats. A run without it ran the digest. `choice` is
 * `nothing` or a prompt's id; `runId` and `analysisId` are those of the question it started.
 */
export interface RunThen {
  choice: string;
  /** The prompt's name when the run was started. */
  name?: string;
  runId?: Id;
  analysisId?: Id;
}
