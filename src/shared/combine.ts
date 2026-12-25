// Combining two selections (#160): what can be made of them, what is recorded of it, and the words for it.

import type { Value } from '../server/snapshot.js';
import { countWords } from './words.js';
import type { FromFindings } from './madeFrom.js';
import { fromChangesWords, type FromChanges } from './changes.js';
import { valueOf } from './snapshotValue.js';
import type { Id } from './types.js';

/**
 * The three operations are plain sets of what each selection kept; a post without an answer counts
 * as not kept. The other four are groups of the compare page, which leave such posts out of
 * “only in one” ("both" is the same in both readings).
 */
export const OPERATIONS = ['either', 'both', 'first_not_second'] as const;
export const GROUP_OPERATIONS = ['only_first', 'only_second', 'no_answer', 'neither'] as const;
export const COMBINE_OPERATIONS = [...OPERATIONS, ...GROUP_OPERATIONS] as const;
export type CombineOperation = (typeof COMBINE_OPERATIONS)[number];

/** What one side says of a post: `never` is a post its collection never had, so that nobody judged it there. */
export type SideState = 'kept' | 'left_out' | 'unanswered' | 'never';

/** Whether a post is in the result. */
export function isIn(operation: CombineOperation, a: SideState, b: SideState): boolean {
  switch (operation) {
    case 'either':
      return a === 'kept' || b === 'kept';
    case 'both':
      return a === 'kept' && b === 'kept';
    case 'first_not_second':
      return a === 'kept' && b !== 'kept';
    case 'only_first':
      return a === 'kept' && b === 'left_out';
    case 'only_second':
      return a === 'left_out' && b === 'kept';
    case 'no_answer':
      return a === 'unanswered' || b === 'unanswered';
    case 'neither':
      return a === 'left_out' && b === 'left_out';
  }
}

/** What a side was made by, kept so that it can be written when the side is gone. */
export type SideMadeBy =
  | {
      kind: 'criteria';
      topicStatement: Value<string>;
      coverage: Value<string[]>;
      filterRules: Value<string[]>;
      relevanceThreshold: Value<number>;
      minSignal: Value<number>;
      jevEnabled: Value<boolean>;
      jevModel: Value<string>;
    }
  | { kind: 'findings'; from: FromFindings }
  | { kind: 'changes'; from: FromChanges }
  | { kind: 'combined'; combination: Combination };

/** Whether Jev was off for a side: every post its prefilter kept has a score of 1.00 that nobody gave. */
export const jevWasOffFor = (by: SideMadeBy): boolean => by.kind === 'criteria' && valueOf(by.jevEnabled) === false;

export interface CombinedSideRecord {
  id: Id;
  name: string;
  shortName: string;
  collection: { id: Id; name: string };
  /** Posts it kept. */
  kept: number;
  /** Posts it has no answer for. */
  unanswered: number;
  /** Posts of the combined selection that its collection never had. */
  neverHad: number;
  /** Its filtering didn't finish. */
  incomplete: boolean;
  madeBy: SideMadeBy;
}

/** `startedFrom` of a combined selection. */
export interface Combination {
  operation: CombineOperation;
  sides: [CombinedSideRecord, CombinedSideRecord];
}

/** A combination as the pages show it: whether each side is still there. */
export type CombinationView = Omit<Combination, 'sides'> & {
  sides: [CombinedSideRecord & SideNow, CombinedSideRecord & SideNow];
};
export interface SideNow {
  exists: boolean;
  /** Comment sets of the side, where it is still there. */
  commentSets: number;
}

/** What one side says of one post, stored with the combined selection. */
export interface SideVerdict {
  name: string;
  state: SideState;
  /** The prefilter's or Jev's reason; null where the side kept it or nothing says why. */
  reason: string | null;
  jev: { relevance: number; signal: number } | null;
  /** The side judged another text of the post than the one stored here. */
  otherText?: true;
  /** Of a side that is combined itself. */
  sides?: SideVerdict[];
}

// ---------------------------------------------------------------- words

const quoted = (name: string) => `“${name}”`;

/**
 * “(A or B), but not C”: the names of the sides, and of the sides of a combined side in brackets. It
 * can begin with a name, so it stands behind a word: a line that begins with a Persian name runs from
 * the right, and “A”, but not “B” would be read as the opposite.
 */
export function formula(c: Combination): string {
  const [a, b] = c.sides.map((s) => (s.madeBy.kind === 'combined' ? `(${formula(s.madeBy.combination)})` : quoted(s.shortName)));
  switch (c.operation) {
    case 'either':
      return `${a} or ${b}`;
    case 'both':
      return `${a} and ${b}`;
    case 'first_not_second':
      return `${a}, but not ${b}`;
    case 'only_first':
      return `kept by ${a}, left out by ${b}`;
    case 'only_second':
      return `kept by ${b}, left out by ${a}`;
    case 'no_answer':
      return `without an answer in ${a} or ${b}`;
    case 'neither':
      return `left out by both ${a} and ${b}`;
  }
}

/** The name of a combined selection that the user didn't name. */
export function madeName(c: Combination): string {
  const words = formula(c);
  return (OPERATIONS as readonly string[]).includes(c.operation) ? `In ${words}` : words[0]!.toUpperCase() + words.slice(1);
}

/** The sentence of each choice, with the two short names. */
export function operationSentence(operation: CombineOperation, [a, b]: [string, string]): string {
  switch (operation) {
    case 'either':
      return 'In at least one of them';
    case 'both':
      return 'In both';
    case 'first_not_second':
      return `Only in ${quoted(a)}, not in ${quoted(b)}`;
    case 'only_first':
      return `Kept by ${quoted(a)}, left out by ${quoted(b)}`;
    case 'only_second':
      return `Kept by ${quoted(b)}, left out by ${quoted(a)}`;
    case 'no_answer':
      return 'Without an answer in at least one';
    case 'neither':
      return 'In neither';
  }
}

export const EXAMPLE: Record<CombineOperation, string> = {
  either: 'To read everything that either filter found, such as two related subjects together.',
  both: 'To read what meets both, such as posts about fuel that also name the harbour.',
  first_not_second: 'To see what one filter found and the other didn’t, such as fuel news without the price reports.',
  only_first: 'Posts both judged, where only the first kept it. Posts without an answer in one are left out.',
  only_second: 'Posts both judged, where only the second kept it. Posts without an answer in one are left out.',
  no_answer: 'Posts one of the two gave no answer for, to read what may be missing.',
  neither: 'Posts both left out, to check what the two filters miss.',
};

const NO_ANSWER_ISNT_KEPT = 'A post without an answer in one of the two doesn’t count as kept there.';

/** What each holds, when the result is made or described: what counts and what doesn't. */
export function holdsSentence(c: Combination): string {
  const [a, b] = c.sides.map((s) => quoted(s.shortName));
  switch (c.operation) {
    case 'either':
      return `The posts that ${a} or ${b} kept. ${NO_ANSWER_ISNT_KEPT}`;
    case 'both':
      return `The posts that ${a} and ${b} both kept. ${NO_ANSWER_ISNT_KEPT}`;
    case 'first_not_second':
      return `The posts that ${a} kept and ${b} didn’t. A post that ${b} has no answer for doesn’t count as kept there, so it is in.`;
    case 'only_first':
      return `The posts that ${a} kept and ${b} left out. Posts without an answer in one of the two are not in.`;
    case 'only_second':
      return `The posts that ${b} kept and ${a} left out. Posts without an answer in one of the two are not in.`;
    case 'no_answer':
      return `The posts that ${a} or ${b} has no answer for. Nobody can say whether the two agree on them.`;
    case 'neither':
      return `The posts that ${a} and ${b} both left out. Posts without an answer in one of the two are not in.`;
  }
}

/** A criteria value in words; a value nobody knows says so. */
const said = <T>(v: Value<T>, words: (t: T) => string): string =>
  v.origin === 'recorded' ? words(v.recorded) : v.origin === 'reconstructed' ? `${words(v.reconstructed)} (reconstructed)` : 'unknown';

const list = (items: string[]) => (items.length ? items.join('; ') : 'none');
const limit = (n: number) => n.toFixed(2);
/** A text the user wrote, so that a sentence can follow it. */
const ended = (text: string) => (/[.!?…؟]$/u.test(text.trim()) ? text.trim() : `${text.trim()}.`);

export const JEV_WAS_OFF = 'Jev was off: every post that passed the prefilter was kept without being judged.';

/** What one side was made by, in sentences. */
function madeByWords(by: SideMadeBy): string {
  if (by.kind === 'findings') return `Chosen from ${countWords(by.from.findings, 'finding')} of the question “${by.from.question}”.`;
  if (by.kind === 'changes') return fromChangesWords(by.from);
  if (by.kind === 'combined') return `Combined itself: ${formula(by.combination)}. ${by.combination.sides.map(sideWords).join(' ')}`;
  return [
    `Topic: ${ended(said(by.topicStatement, (t) => t))}`,
    `Coverage: ${ended(said(by.coverage, list))}`,
    `Posts to leave out: ${ended(said(by.filterRules, list))}`,
    jevWasOffFor(by) ? JEV_WAS_OFF : `Relevance from ${said(by.relevanceThreshold, limit)}, signal from ${said(by.minSignal, limit)}.`,
  ].join(' ');
}

/** A side with its numbers and what it was made by. */
export const sideWords = (s: CombinedSideRecord): string =>
  `${quoted(s.shortName)} is the selection ${quoted(s.name)} of the collection ${quoted(s.collection.name)}. It kept ${countWords(s.kept, 'post')}${
    s.unanswered ? ` and has no answer for ${countWords(s.unanswered, 'post')}` : ''
  }. ${madeByWords(s.madeBy)}`;

/** Which posts of the combination a side can't have left out, because its collection never had them; null when there are none. */
export const neverHadWords = (s: CombinedSideRecord): string | null =>
  s.neverHad
    ? `The collection of ${quoted(s.shortName)} never had ${countWords(s.neverHad, 'post')} of this combination, so nobody judged ${s.neverHad === 1 ? 'it' : 'them'} there.`
    : null;

const WRITER_TOPIC_START = 'Posts combined from two selections of the same project: ';

/** Whether a digest was written of a combined selection: its stored topic is then all the criteria it has. */
export const isCombinedTopic = (topic: string): boolean => topic.startsWith(WRITER_TOPIC_START);

/** Whether a selection that went into this one, at any depth, was incomplete. */
export const hasIncompleteSide = (c: Combination): boolean =>
  c.sides.some((s) => s.incomplete || (s.madeBy.kind === 'combined' && hasIncompleteSide(s.madeBy.combination)));

/** Beside a combined selection's “complete”, which is of the combining alone (#162). */
export const COMBINED_OF_INCOMPLETE = 'The combining is finished, but a selection it was made of was incomplete';

/** What the writer of a digest is told the posts are about: the operation and each side's own criteria. */
export const writerTopic = (c: Combination): string =>
  [`${WRITER_TOPIC_START}${formula(c)}.`, holdsSentence(c), ...c.sides.flatMap((s) => [sideWords(s), neverHadWords(s)])].filter(Boolean).join(' ');

export const COMBINED_HAS_NO_CRITERIA =
  'This selection was combined from two others, so it has no criteria or thresholds to change. Change one of the two and combine again.';
export const COMBINED_NO_CHECK = 'This selection was combined, so it has no criteria of its own to check.';
/** Why a choice that would hold no post can't be started. */
export const EMPTY_RESULT = 'This would hold no post, so there is nothing to make.';
