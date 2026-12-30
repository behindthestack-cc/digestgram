// The way out of a result of the scope check (#149): which one a card offers. Code decides it from
// the result and from what the question is about; opening it asks, makes and saves nothing.

import type { ScopeMeasurement, ScopeResult } from './scopeCheck.js';
import type { Column } from './questions.js';
import type { ByRole } from './questionForm.js';
import type { Criteria, SelectionSettings } from './selectionSettings.js';
import type { Id } from './types.js';

/** `question`: the user's own question; `criteria`: the selection's criteria, asked as a question (#148). */
export type CheckAbout = 'question' | 'criteria';

export type Way = 'thresholds' | 'wider' | 'narrower' | 'collection';

export interface WayChoice {
  way: Way | null;
  /** The check isn't sure: the larger sample comes first and the way out is a quiet link. */
  quiet: boolean;
}

const BADNESS: ScopeResult[] = ['fits', 'may_miss', 'other', 'too_little'];

function wayFor(result: ScopeResult, about: CheckAbout): Way | null {
  if (result === 'fits') return null;
  if (result === 'too_little') return 'collection';
  return about === 'criteria' ? 'thresholds' : 'wider';
}

export function chooseWay(m: Pick<ScopeMeasurement, 'state' | 'results'>, about: CheckAbout): WayChoice {
  if (m.state !== 'measured' || m.results.length === 0) return { way: null, quiet: false };
  const worst = [...m.results].sort((a, b) => BADNESS.indexOf(b) - BADNESS.indexOf(a))[0]!;
  return { way: wayFor(worst, about), quiet: m.results.length > 1 };
}

/** Less than this share of the selection's posts, at the upper end, is a small part of it. */
export const NARROW_SHARE = 0.1;
/** A smaller selection saves nothing worth naming. */
export const NARROW_FROM = 300;

/** Whether a question that fits may be asked of much fewer posts; the costs are compared apart. */
export function mayNarrow(
  m: Pick<ScopeMeasurement, 'state' | 'results'> & { selected: { posts: number; high: number } },
  about: CheckAbout,
): boolean {
  const { posts, high } = m.selected;
  return about === 'question' && m.state === 'measured' && m.results.length === 1 && m.results[0] === 'fits' && posts >= NARROW_FROM && high < NARROW_SHARE * posts;
}

/**
 * Whether a narrower selection would cost less than asking the question of the whole one: Jev is asked
 * for it, and then its own posts are read, about as many as match at most. Not where a price isn't known.
 */
export const narrowerSaves = ({ analysisUsd, jevUsd, posts, high }: { analysisUsd: number | null; jevUsd: number | null; posts: number; high: number }): boolean =>
  analysisUsd !== null && jevUsd !== null && analysisUsd * (1 - high / posts) > jevUsd;

/** What a card shows of the way out of its check. */
export interface WayOut extends WayChoice {
  selectionId: Id;
  /** Said beside the button, made by code; null where the button says enough. With `thresholds` it says why they alone can't do it. */
  sentence: string | null;
}

/** How the form of a new selection is filled in. Nothing of it was asked or saved. */
export interface SelectionPrefill {
  way: 'thresholds' | 'wider' | 'narrower';
  selectionId: Id;
  question: string;
  settings: SelectionSettings;
  /** The selection doesn't know its thresholds: these are applied even where they equal what the form starts with. */
  apply: boolean;
  /** The lines of the criteria that are new. */
  added: string[];
  note: string | null;
  /** Asking a model for the criteria, with what it would cost at most, null where the price isn't known. Null where no model is needed. */
  suggest: { costUsd: number | null; tokens?: number } | null;
}

export interface SeedWithMatches {
  tgId: string;
  username: string;
  title: string;
  participants: number | null;
  /** The posts of this channel that seem to match. */
  matching: number;
}

export interface NewCollectionPrefill {
  way: 'collection';
  question: string;
  name: string;
  /** The walk topic made by code from the question; the user edits it. */
  topicStatement: string;
  seeds: SeedWithMatches[];
}

export interface CriteriaSuggestion {
  criteria: Criteria;
  added: string[];
  costUsd: number;
  subscriptionTokens?: number;
  /** Set when the model's answer couldn't stand and the code's criteria are given. */
  note: string | null;
}

/** What a new selection was made for: the question to ask of it. */
export interface MadeFor {
  question: string;
  columns: Column[];
  /** Left out where the check asked the sentence that code made. */
  postQuestion?: string;
  language?: string;
  models?: Partial<ByRole>;
  /** Made from the way out of a check of criteria (#148): there is no question to ask. */
  about?: 'criteria';
}
