// What was made from what (#113): a question on only the posts a result cites, a selection chosen
// from findings, and the list of what was made from a result.

import type { Id } from './types.js';
import type { Combination } from './combine.js';
import type { FromChanges } from './changes.js';
import type { SelectionSnapshot } from '../server/snapshot.js';
import { countWords } from './words.js';
import { valueOf } from './snapshotValue.js';

/** A result that cites posts: a question's analysis, or a digest. */
export type ResultKind = 'analysis' | 'digest';
export interface ResultRef {
  kind: ResultKind;
  id: Id;
}

/** `repeat`: the same posts as that analysis was asked about, whatever the result that cited them says now. */
export interface OnlyRequest {
  kind: ResultKind | 'repeat';
  id: Id;
}

/** Stored in an analysis's snapshot: it read only these posts, and where the choice came from. */
export interface OnlyPosts {
  madeFrom: ResultRef & { name: string };
  /** Row ids of the collection's posts. */
  posts: number[];
}

/** The `only` of an analysis as the pages show it. */
export interface OnlyView extends ResultRef {
  name: string;
  posts: number;
  deleted: boolean;
}

/** `startedFrom` of a selection chosen from findings. */
export interface FromFindings {
  selectionId: Id;
  analysisId: Id;
  question: string;
  chosen: 'marked' | 'filtered';
  /** The filter as the page's address has it; empty without one, and for marked findings. */
  filter: string;
  /** The same in words, for the pages. */
  filterWords: string;
  /** The findings that were taken. */
  findings: number;
  posts: number;
  /** Findings that name no post, so that they couldn't be taken. */
  withoutPost: number;
  excludedLeftOut: number;
}

/** The selection a selection was made from; null for a walk's, for a combined one (made from two) and where nobody knows. */
export function sourceSelectionId(snapshot: SelectionSnapshot | null | undefined): Id | null {
  const from = valueOf(snapshot?.startedFrom);
  if (typeof from === 'string') return from;
  return from && 'selectionId' in from ? from.selectionId : null;
}

export function fromFindingsOf(snapshot: SelectionSnapshot | null | undefined): FromFindings | null {
  const from = valueOf(snapshot?.startedFrom);
  return typeof from === 'object' && from !== null && 'analysisId' in from ? from : null;
}

/** What a combined selection was combined from (#160); null for any other. */
export function combinationOf(snapshot: SelectionSnapshot | null | undefined): Combination | null {
  const from = valueOf(snapshot?.startedFrom);
  return typeof from === 'object' && from !== null && 'sides' in from ? from : null;
}

/** What a selection made of a group of two collections compared (#163) was made of; null for any other. */
export function changesOf(snapshot: SelectionSnapshot | null | undefined): FromChanges | null {
  const from = valueOf(snapshot?.startedFrom);
  return typeof from === 'object' && from !== null && 'kind' in from && from.kind === 'changes' ? from : null;
}

/** Why a selection has no criteria of its own: chosen from findings, combined from two others, or a group of a comparison. */
export const hasNoCriteria = (snapshot: SelectionSnapshot | null | undefined): boolean => Boolean(fromFindingsOf(snapshot) ?? combinationOf(snapshot) ?? changesOf(snapshot));

/** Why no new selection is made from a selection chosen from findings by moving a value. */
export const CHOSEN_HAS_NO_THRESHOLDS =
  'This selection was chosen from findings, so it has no thresholds or criteria to change. For other values, make a new selection from the one the findings came from.';

/** The later thing made from a result or a selection. */
export interface MadeFromIt {
  kind: 'selection' | 'analysis';
  id: Id;
  /** The selection's name, or the question. */
  name: string;
}

/** What a selection chosen from findings was chosen from, up to the question's name. */
export const chosenFromWords = (from: Pick<FromFindings, 'findings' | 'chosen'>): string =>
  `The posts of ${countWords(from.findings, from.chosen === 'marked' ? 'marked finding' : 'finding')} of the question `;

/** What of them wasn't taken, one sentence each. */
export const leftOutWords = (from: Pick<FromFindings, 'excludedLeftOut' | 'withoutPost'>): string[] => [
  ...(from.excludedLeftOut > 0 ? [`${countWords(from.excludedLeftOut, 'excluded finding was', 'excluded findings were')} left out.`] : []),
  ...(from.withoutPost > 0 ? [`${countWords(from.withoutPost, 'finding', 'findings')} named no post and ${from.withoutPost === 1 ? 'was' : 'were'} left out.`] : []),
];

export const NOTHING_ASKED = 'No model was asked; it cost nothing.';
