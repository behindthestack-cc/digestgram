// What a refresh stores: its plan and its steps, each with all it needs to be done, so that a change of
// the project or the config changes nothing of it.

import type { CommentChoice } from '../../shared/comments.js';
import type { DigestSnapshot, QuestionSnapshot } from '../snapshot.js';
import type { SelectionSettings } from '../../shared/selectionSettings.js';
import type { RefreshChoice, RefreshOf, RefreshStepView, StepKind, StepState } from '../../shared/refresh.js';
import type { RunPlan } from '../pipeline/runPlan.js';
import type { OldChannel } from './sameChannels.js';
import type { Id } from '../../shared/types.js';

export interface StoredPlan {
  of: RefreshOf;
  choice: RefreshChoice;
}

export type StepSpec =
  | {
      kind: 'walk';
      of: RefreshOf;
      plan: RunPlan;
      /** “The same channels”: these and their edges; null walks again. */
      channels: { list: OldChannel[]; edges: { from: string; to: string }[] } | null;
      /** The selections of the old walk, whose counterparts this walk makes. */
      walkSelectionId: Id | null;
      criteriaSelectionId: Id | null;
    }
  | { kind: 'merge'; of: RefreshOf; sources: { step: number; shortName: string }[] }
  | { kind: 'selection'; of: RefreshOf; fromOldId: Id | null; settings: SelectionSettings; name: string | null }
  | { kind: 'comments'; oldSelectionId: Id; choice: CommentChoice; markedMessages: string[] }
  | { kind: 'question'; of: RefreshOf; oldSelectionId: Id; snapshot: QuestionSnapshot }
  | { kind: 'digest'; of: RefreshOf; oldSelectionId: Id; snapshot: DigestSnapshot | null; length: 'short' | 'medium' | 'long' };

export interface StoredStep {
  kind: StepKind;
  label: string;
  state: StepState;
  spec: StepSpec;
  runId: Id | null;
  result: RefreshStepView['result'];
  /** The new selections it made, by the old ones' ids. */
  made: Record<Id, Id>;
  error: string | null;
  notes: string[];
  /** The upper end that was shown before the start, and what was said “go on” to. */
  shownHighUsd: number | null;
  shownUsd: number | null;
  asked: { nowUsd: number | null; nowHighUsd: number | null } | null;
  approved: { highUsd: number | null } | null;
}
