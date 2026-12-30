// What a refresh stores: its plan and its steps, each with all it needs to be done, so that a change of
// the project or the config changes nothing of it.

import type { CommentChoice } from '../../shared/comments.js';
import type { AnalysisSnapshot, QuestionSnapshot } from '../snapshot.js';
import type { SelectionSettings } from '../../shared/selectionSettings.js';
import type { Cost, RefreshChoice, RefreshOf, RefreshStepView, StepKind, StepState } from '../../shared/refresh.js';
import type { RunPlan } from '../pipeline/runPlan.js';
import type { DigestModels } from '../pipeline/digestLimits.js';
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
      walkSelection: RefreshOf | null;
      criteriaSelection: RefreshOf | null;
    }
  | { kind: 'merge'; of: RefreshOf; sources: { step: number; shortName: string }[] }
  | { kind: 'selection'; of: RefreshOf; fromOldId: Id | null; settings: SelectionSettings; name: string | null }
  | { kind: 'comments'; oldSelectionId: Id; choice: CommentChoice; markedMessages: string[] }
  /** The snapshot names the models that are asked, which a choice of the plan may have replaced. */
  | { kind: 'question'; of: RefreshOf; oldSelectionId: Id; snapshot: QuestionSnapshot }
  /** `models` are those that are asked; a refresh stored before #182 has none, and asks the recorded ones. */
  | { kind: 'digest'; of: RefreshOf; oldSelectionId: Id; snapshot: AnalysisSnapshot | null; models?: DigestModels };

export type SpecOf<K extends StepKind> = Extract<StepSpec, { kind: K }>;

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

export const newStep = (label: string, spec: StepSpec, shown: Cost): StoredStep => ({
  kind: spec.kind,
  label,
  state: 'waiting',
  spec,
  runId: null,
  result: null,
  made: {},
  error: null,
  notes: [],
  shownHighUsd: shown.most,
  shownUsd: shown.expected,
  asked: null,
  approved: null,
});
