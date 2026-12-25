// The search of a scope check (#146): the words that look for a rare subject, what they found and the
// best left-out posts as examples. What the server and the pages share.

/** A word that matches more than this share of the collection says nothing; it isn't asked about. */
export const TOO_COMMON_SHARE = 0.2;
/** The most left-out matches a check asks about. */
export const MAX_MATCHES = 100;
export const MAX_SUGGESTED_WORDS = 40;
export const MAX_OWN_WORDS = 100;
export const MAX_WORD_LENGTH = 100;
/** The examples on the details page; the card on the form shows the first three. */
export const MAX_EXAMPLES = 12;
export const CARD_EXAMPLES = 3;

export interface SearchWordView {
  word: string;
  /** Suggested by the model; otherwise the user's own. */
  suggested: boolean;
  /** How many posts hold it: selected, left out, dropped by the prefilter. */
  selected: number;
  leftOut: number;
  dropped: number;
  /** It matches so many posts that it isn't asked about, unless the user brought it back. */
  tooCommon: boolean;
}

export interface SearchView {
  words: SearchWordView[];
  /** Words the user brought back although they are too common. */
  commonToo: string[];
  /** Why there is no search, in one sentence; null when there is one. */
  note: string | null;
  /** The different left-out posts that hold one of the words asked about, and those of them that Jev answered for. */
  found: number;
  answered: number;
}

export interface ScopeExample {
  postId: number;
  channel: string;
  /** Unix seconds. */
  date: number;
  url: string | null;
  probability: number;
  /** A second model read it and says it matches (#147). */
  second: boolean;
  /** The post's own text, cut to a few lines around the word that was found, which is marked. */
  parts: { text: string; mark: boolean }[];
  cutBefore: boolean;
  cutAfter: boolean;
}
