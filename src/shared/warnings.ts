// Which warnings hold for a selection, and what they say. Every limit is here.

import { countWords } from './words.js';

export const LIMITS = {
  /** Under this share of the posts read, or under `keptFew` posts, a selection keeps almost nothing. */
  keptShareFew: 0.01,
  keptFew: 10,
  /** Over this share of the posts read, it keeps almost everything. */
  keptShareMany: 0.6,
  /**
   * Over this share of the posts that got past the prefilter, many are without an answer. Below it
   * the gap is one that a few failed requests leave, and what was kept still shows what the posts
   * are about; above it, whole stretches of a channel or a topic can be missing.
   */
  noAnswerShare: 0.05,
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
  /** Jev was off, so thresholds change nothing. */
  jevOff?: boolean;
  /** Where it is known: at 0 there is nothing left to lower. */
  relevanceThreshold?: number;
}

export type WarningKind = 'broke_off' | 'no_answer' | 'keeps_few' | 'keeps_many' | 'incomplete_collection';
/** What the warning's button does. */
export type WarningStep = 'ask_again' | 'looser' | 'stricter' | 'new_selection' | 'walk_again';

export interface Warning {
  kind: WarningKind;
  title: string;
  unusual: string;
  meaning: string;
  tryThis: string;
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
      unusual: 'The walk ended before it was done: it was cancelled, failed or interrupted.',
      meaning: 'There may be posts and channels it never read, so nothing here says they don’t exist.',
      tryThis: 'Walk again from the project. Its settings are filled in already.',
      button: 'Open the project',
    });
  }
  return warnings;
}

/** How far the button of a warning about how much is kept moves the relevance threshold. */
const STEP = 0.15;

export function shifted<T extends { relevanceThreshold: number }>(settings: T, step: 'looser' | 'stricter'): T {
  const moved = settings.relevanceThreshold + (step === 'looser' ? -STEP : STEP);
  return { ...settings, relevanceThreshold: Math.round(Math.min(1, Math.max(0, moved)) * 100) / 100 };
}
