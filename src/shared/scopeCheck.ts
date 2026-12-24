// The scope check (#145): what the server and the pages share. No model decides on a result: it is
// worked out from numbers.

/** A post matches when Jev's probability is at least this. */
export const MATCHES_FROM = 0.5;
export const isMatch = (probability: number): boolean => probability >= MATCHES_FROM;

export type ScopeResult = 'fits' | 'may_miss' | 'other' | 'too_little';

/** The borders between the results; #148 makes them settings of a project. */
export interface ScopeLimits {
  /** The selection has at least this share of the matching posts: the question fits. */
  fitsShare: number;
  /** At least this share: it may miss some. Less: made for something else. */
  mayMissShare: number;
  /** Fewer matching posts than this in the whole collection: too little. */
  tooLittle: number;
}

export const DEFAULT_LIMITS: ScopeLimits = { fitsShare: 0.8, mayMissShare: 0.5, tooLittle: 20 };

/** How many posts of each group are asked when nothing else is asked for. */
export const DEFAULT_SIZES = { selected: 300, leftOut: 1200 };
export const MAX_SAMPLE = 100_000;
