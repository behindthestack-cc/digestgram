// Deleting a project, a collection or a selection: what goes with it, and what keeps it from being deleted.

import type { Id, RunSummary } from './types.js';
import type { MadeFromIt } from './madeFrom.js';
import type { MadeMerged } from './merge.js';

export type DeletableKind = 'project' | 'collection' | 'selection' | 'analysis' | 'comment_set';

/** Where the API has each kind: its list of what goes, and its deletion. */
export const DELETABLE_PATHS: Record<DeletableKind, string> = { project: 'projects', collection: 'collections', selection: 'selections', analysis: 'analyses', comment_set: 'comments' };
/** What each kind is called. */
export const DELETABLE_WORDS: Record<DeletableKind, string> = { project: 'project', collection: 'collection', selection: 'selection', analysis: 'question', comment_set: 'comment set' };

/**
 * Everything a deletion removes, and the runs that stay as a record. The dialog asks with exactly
 * this list, and the deletion takes exactly what is in it.
 */
export interface DeletionList {
  kind: DeletableKind;
  id: Id;
  name: string | null;
  /** How many collections go with a project. */
  collections?: number;
  /** The selections that go: a project's or a collection's all, or the one that is deleted. */
  selections: { id: Id; name: string | null; runId: Id | null; createdAt: string }[];
  digests: { id: Id; title: string }[];
  /** The questions asked of the selections that go, with their findings; absent when there are none. */
  analyses?: { id: Id; question: string; findings: number }[];
  /** The comment sets that go, with their comments; absent when there are none. */
  commentSets?: { id: Id; createdAt: string; comments: number }[];
  /** For an analysis: how many others were written from its findings. They stay. */
  writtenFromIt?: number;
  /** How many refreshes of what is deleted stay, also one of a deleted refresh between the two (#161). */
  refreshes?: number;
  /** How many analyses that stay took findings over from what goes (#161). */
  tookOver?: number;
  /** How many written answers to what changed go with the analyses that are deleted (#164). */
  changeAnswers?: number;
  /** How many of analyses that stay were compared with one that goes; they stay. */
  comparedWith?: number;
  /** Merged collections that were made from what goes and stay (#159). */
  mergedInto?: MadeMerged[];
  /** Later selections and questions that were made from what goes and stay (#113). */
  builtOn?: MadeFromIt[];
  /** Set for a selection chosen from findings, which holds no answers of Jev (#113). */
  chosenFromFindings?: true;
  /** Set for a combined selection, which holds no answers of Jev of its own (#160). */
  combinedSelection?: true;
  /** Set for a group of a comparison, which holds no answers of Jev (#163). */
  comparisonGroup?: true;
  /** Set when a selection that stays without it is combined: see `onlyChosenStay`. */
  someCombinedStay?: true;
  /** Set when the selections that stay in the collection were all chosen from findings: none of them can be filtered again. */
  onlyChosenStay?: true;
  /**
   * How many trials of questions go: those of the selections, or those that read the comment set of
   * what is deleted and so hold its quotes (#125); absent when there are none.
   */
  trials?: number;
  /** How many scope checks go with them; absent when there are none. */
  scopeChecks?: number;
  /** Of a comment set: the analyses that read it and stay, with their quotes; absent when there are none. */
  quotedBy?: { id: Id; question: string }[];
  /** How many selections of the same collection stay when a selection goes; 0 for a collection. */
  otherSelections: number;
  /** How many posts go; 0 for a selection, whose posts stay in its collection. */
  posts: number;
  /** The runs of it. They stay as a record, except those of a project, which go with it. */
  runs: { id: Id; kind: RunSummary['kind']; createdAt: string }[];
}

/** The running job that uses what is to be deleted. */
export interface UsingJob {
  runId: Id;
  kind: RunSummary['kind'];
  /** A scope check that nobody started (#148). */
  byItself?: true;
}

const JOBS: Record<UsingJob['kind'], string> = {
  walk: 'A walk',
  selection: 'A job that makes a selection',
  digest: 'A job that writes a digest',
  question: 'A question about its posts',
  comments: 'A job that fetches or judges comments',
  trial: 'A trial of a question',
  scope_check: 'A scope check',
  merge: 'A merge of collections',
  combine: 'A combination of two selections',
};

/** Why nothing is deleted while this job runs, and what to do. */
export const inUseWords = (job: UsingJob): string =>
  job.byItself
    ? 'A scope check that started by itself is using it. It ends in about a minute: wait for it, or open the job and cancel it, and delete then.'
    : `${JOBS[job.kind]} is using it. Wait until it is done, or cancel it, and delete then.`;

export interface Deletion {
  list: DeletionList;
  /** Names the list; sent with the deletion, which is refused when the list is another by then. */
  token: string;
  inUse: UsingJob | null;
}
