// Which warnings hold for a selection, and what they say. Every limit is here.

import type { CheckNote } from './linkedCheck.js';
import { resultSentence } from './scopeCheckWords.js';
import { countWords } from './words.js';

export const LIMITS = {
  /** Under this share of the posts read, or under `keptFew` posts, a selection keeps almost nothing. */
  keptShareFew: 0.01,
  keptFew: 10,
  /**
   * Over this share of the posts read, it keeps almost everything. The lower thresholds of 0.6.0
   * don't bring a selection near it: measured, they kept 34 to 41 of 100 posts that Jev judged.
   */
  keptShareMany: 0.6,
  /**
   * Over this share of the posts that got past the prefilter, many are without an answer. Below it
   * the gap is one that a few failed requests leave, and what was kept still shows what the posts
   * are about; above it, whole stretches of a channel or a topic can be missing.
   */
  noAnswerShare: 0.05,
  /**
   * Over this share of an analysis's findings, and from `unverifiedFew` of them, many are
   * unverified. In the real runs 0 to 8 % were, so one in five is far from usual.
   */
  unverifiedShare: 0.2,
  unverifiedFew: 5,
  /** A trial is judged from this many posts read on: under it, chance explains any share. */
  trialPosts: 10,
  /**
   * From this share of the read posts that gave a finding, almost every post did. Good questions on
   * a selection made for the same topic reached 91 to 97 % in the real runs, so it is high, and the
   * words say that it can be right.
   */
  trialAllShare: 0.95,
  /** Under this share of the time that any part covers being covered by all, a comparison of them is lopsided (#159). */
  sharedTimeShare: 0.8,
  /** Over this many times the posts of another, one part or side is far larger (#165). */
  sizeTimes: 10,
  /** From this share of the posts of both being the same, a combination is nearly its original (#165). */
  nearlySameShare: 0.95,
} as const;

export interface AnswerCounts {
  read: number;
  droppedByPrefilter: number;
  withoutAnswer: number;
}

export interface WarningInput extends AnswerCounts {
  kept: number;
  /** The filtering didn't run to its end: cancelled, failed or stopped. */
  brokeOff: boolean;
  collectionIncomplete: boolean;
  /** Of a merged collection that is incomplete (#159): the short names of the parts that were. */
  incompleteParts?: string[];
  /** Jev was off, so thresholds change nothing. */
  jevOff?: boolean;
  /** Where it is known: at 0 there is nothing left to lower. */
  relevanceThreshold?: number;
}

export type WarningKind =
  | 'broke_off'
  | 'no_answer'
  | 'keeps_few'
  | 'keeps_many'
  | 'incomplete_collection'
  | 'incomplete_input'
  | 'many_unverified'
  | 'trial_nothing'
  | 'trial_all'
  | 'scope_bad';
/** What the warning's button does. */
export type WarningStep = 'ask_again' | 'looser' | 'stricter' | 'new_selection' | 'walk_again' | 'open_selection';

/** What is unusual and what to try; a warning about a result has no button of its own. */
export interface Advice {
  kind: WarningKind;
  title: string;
  unusual: string;
  tryThis: string;
}

export interface Warning extends Advice {
  meaning: string;
  button: string;
  step: WarningStep;
}

/** The share of the posts Jev was to judge that have no answer. */
export const noAnswerShare = (c: AnswerCounts): number => c.withoutAnswer / Math.max(1, c.read - c.droppedByPrefilter);

export const hasManyWithoutAnswer = (c: AnswerCounts): boolean => noAnswerShare(c) > LIMITS.noAnswerShare;

/** A few posts without an answer in a filtering that ran to its end: worth a word, not a warning. */
export const isQuiet = (c: AnswerCounts & { brokeOff: boolean }): boolean => c.withoutAnswer > 0 && !c.brokeOff && !hasManyWithoutAnswer(c);

const percent = (share: number) => `${Math.round(share * 100)}%`;

/** What lets a selection keep more. */
function loosening(s: WarningInput): Pick<Warning, 'step' | 'tryThis' | 'button'> {
  if (s.jevOff) return { step: 'new_selection', tryThis: 'Loosen the prefilter’s rules.', button: 'Change the rules' };
  if (s.relevanceThreshold === 0) {
    return { step: 'new_selection', tryThis: 'The relevance threshold is at 0 already: lower the signal threshold, or make the topic wider.', button: 'Change the settings' };
  }
  return { step: 'looser', tryThis: 'Lower the relevance threshold and read the posts near the line.', button: 'Lower the threshold' };
}

/** Where a merged collection's parts aren't named: its row in the project's table (#162). */
export const MERGED_OF_INCOMPLETE = 'The merging is finished, but a part it was made of was incomplete.';

/** Why a merged collection is incomplete (#159): which of its parts were. */
export const incompletePartsWords = (names: string[]): string =>
  `The merging is finished, but ${names.length === 1 ? 'the part' : 'the parts'} ${names.map((n) => `“${n}”`).join(' and ')} ${names.length === 1 ? 'was' : 'were'} incomplete when merged: ${names.length === 1 ? 'its walk' : 'their walks'} ended before ${names.length === 1 ? 'it was' : 'they were'} done (cancelled, failed or interrupted).`;

export function warningsFor(s: WarningInput): Warning[] {
  const warnings: Warning[] = [];
  const many = hasManyWithoutAnswer(s);
  if (many) {
    warnings.push({
      kind: 'no_answer',
      step: 'ask_again',
      title: 'Many posts without an answer',
      unusual: `Jev gave no answer for ${countWords(s.withoutAnswer, 'post')}, more than ${percent(LIMITS.noAnswerShare)} of those it was to judge.`,
      meaning: `A request failed, Jev refused, or the filtering ended early. They are not drops, but above ${percent(LIMITS.noAnswerShare)} whole parts of what was read can be missing from the result.`,
      tryThis: 'Ask again: only the posts without an answer are asked.',
      button: 'Ask again',
    });
  } else if (s.brokeOff && s.withoutAnswer > 0) {
    warnings.push({
      kind: 'broke_off',
      step: 'ask_again',
      title: 'This selection is incomplete',
      unusual: 'The filtering didn’t run to its end.',
      meaning: 'Posts it never judged are without an answer, not dropped, so what was kept may be only a part.',
      tryThis: 'Ask again: only the posts without an answer are asked.',
      button: 'Ask again',
    });
  } else if (s.brokeOff && s.read > 0 && !s.collectionIncomplete) {
    // Nothing to ask again about. Where the walk broke off, the collection's warning says what to do.
    warnings.push({
      kind: 'broke_off',
      step: 'new_selection',
      title: 'This selection is incomplete',
      unusual: 'The filtering ended before it was done, although every post read was judged.',
      meaning: 'Nothing is known to be missing from what was kept.',
      tryThis: 'Read it as it is, or make it once more with the same settings to have a finished one.',
      button: 'Make it once more',
    });
  }
  // With many posts unjudged, how much is kept says nothing about the criteria.
  if (!many && !s.brokeOff && s.read > 0) {
    const share = s.kept / s.read;
    if (share > LIMITS.keptShareMany) {
      warnings.push({
        kind: 'keeps_many',
        step: s.jevOff ? 'new_selection' : 'stricter',
        title: 'Almost everything is kept',
        unusual: `${s.kept.toLocaleString('en-US')} of ${countWords(s.read, 'post')} read ${s.kept === 1 ? 'is' : 'are'} kept, more than ${percent(LIMITS.keptShareMany)}.`,
        meaning: 'The filter may hardly filter: a topic this broad lets through posts you didn’t mean.',
        tryThis: s.jevOff ? 'Switch Jev on, or tighten the prefilter’s rules.' : 'Raise the relevance threshold, or make the topic narrower.',
        button: s.jevOff ? 'Change the rules' : 'Raise the threshold',
      });
    } else if (s.kept < LIMITS.keptFew || share < LIMITS.keptShareFew) {
      warnings.push({
        kind: 'keeps_few',
        title: 'Almost nothing is kept',
        unusual: `${s.kept.toLocaleString('en-US')} of ${countWords(s.read, 'post')} read ${s.kept === 1 ? 'is' : 'are'} kept.`,
        meaning: 'The thresholds or the criteria may be too narrow, and relevant posts are dropped.',
        ...loosening(s),
      });
    }
  }
  if (s.collectionIncomplete) {
    warnings.push({
      kind: 'incomplete_collection',
      step: 'walk_again',
      title: 'The collection is incomplete',
      unusual: s.incompleteParts?.length ? incompletePartsWords(s.incompleteParts) : 'The walk ended before it was done: it was cancelled, failed or interrupted.',
      meaning: 'There may be posts and channels it never read, so nothing here says they don’t exist.',
      tryThis: s.incompleteParts?.length
        ? 'Walk the project again with the settings of that part, then merge the new collection with the others.'
        : 'Walk again from the project. Its settings are filled in already.',
      button: 'Open the project',
    });
  }
  return warnings;
}

/** `inForm` where the form of the question stands above it, as a trial's does. */
export function unverifiedWarning({ findings, unverified, comments }: { findings: number; unverified: number; comments?: object }, inForm = false): Advice | null {
  if (unverified < LIMITS.unverifiedFew || unverified / findings <= LIMITS.unverifiedShare) return null;
  return {
    kind: 'many_unverified',
    title: 'Many findings are unverified',
    unusual: `${unverified.toLocaleString('en-US')} of ${countWords(findings, 'finding')} are marked “unverified”: the reader didn’t quote the ${comments ? 'words of the post or comment it named' : 'post’s words'}, or named a post it wasn’t given.`,
    tryThis: `Don’t rely on a marked finding. Another reader model may quote better: ${inForm ? 'choose one under “More” and try again' : 'choose “Ask again with changes”, the model is under “More”'}.`,
  };
}

/** A check that says the selection isn't right for the question (#148); one that fits or isn't sure is quiet. */
export function scopeWarning({ status, about, measurement }: Pick<CheckNote, 'status' | 'about' | 'measurement'>): Advice | null {
  const { results } = measurement;
  if (status !== 'done' || results.length !== 1 || results[0] === 'fits') return null;
  return {
    kind: 'scope_bad',
    title: 'The scope check found a problem',
    unusual: resultSentence(measurement, about),
    tryThis:
      results[0] === 'too_little'
        ? 'Look at the check: it shows what was found and how to collect new posts.'
        : 'Look at the check: it shows the posts that were left out and how to make a better selection.',
  };
}

export function trialWarning({ postsRead, postsWithFindings, running, comments }: { postsRead: number; postsWithFindings: number; running: boolean; comments?: object }): Advice | null {
  if (running || postsRead < LIMITS.trialPosts) return null;
  const read = `the ${countWords(postsRead, 'post')} read`;
  if (postsWithFindings === 0) {
    return {
      kind: 'trial_nothing',
      title: 'The trial found nothing',
      unusual: `None of ${read} gave a finding${comments ? ', nor did a comment under them' : ''}.`,
      tryThis: 'Widen the question or its columns, or try 20 other posts; if the posts are about something else, make a selection for this topic.',
    };
  }
  // With its comments a post has many texts, so that nearly every one gives a finding says nothing.
  if (comments || postsWithFindings / postsRead < LIMITS.trialAllShare) return null;
  return {
    kind: 'trial_all',
    title: 'Almost every post gives a finding',
    unusual: `${postsWithFindings.toLocaleString('en-US')} of ${read} gave a finding.`,
    tryThis: 'That is right where every post is about the question; if you meant to pick out only some, make the question or its columns narrower.',
  };
}

/** How far the button of a warning about how much is kept moves the relevance threshold. */
const STEP = 0.15;

export function shifted<T extends { relevanceThreshold: number }>(settings: T, step: 'looser' | 'stricter'): T {
  const moved = settings.relevanceThreshold + (step === 'looser' ? -STEP : STEP);
  return { ...settings, relevanceThreshold: Math.round(Math.min(1, Math.max(0, moved)) * 100) / 100 };
}
