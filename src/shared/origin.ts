// The origin of a post (#162): the sides of a combined selection that kept it, or the parts of a merged
// collection that had it. It is worked out by code and is never part of a model's answer.

/** A filter's and a count's value for a post that has no origin, as one that no side of a combination kept. */
export const NO_ORIGIN = 'none';

/** One choice of the filter by origin; `value` is the place of the name, or `NO_ORIGIN`. */
export interface OriginCount {
  value: string;
  name: string;
  count: number;
}

export const originValue = (place: number): string => String(place);

/** Whether a post with these places has the origin that a filter asks for. */
export const hasOrigin = (places: readonly number[], value: string): boolean =>
  value === NO_ORIGIN ? places.length === 0 : places.includes(Number(value));

/** A share of an origin's own posts is shown from this many of them on; below it the counts stand alone. */
export const SHARE_FROM = 20;
export const TOO_FEW = 'too few to compare';
export function shareWords(part: number, whole: number): string {
  if (whole < SHARE_FROM) return TOO_FEW;
  const percent = (part / whole) * 100;
  // Rounded to 0 or 100 it would say none or all.
  if (part > 0 && percent < 1) return 'under 1 %';
  if (part < whole && percent > 99) return 'over 99 %';
  return `${Math.round(percent)} %`;
}

/** What one origin had of the posts a question asked. */
export interface OriginAsked {
  posts: number;
  channels: number;
  /** How many of its posts have another origin too. */
  shared: number;
}

/**
 * Posts that were left out as repeats of a post that only another origin has, counted for each origin
 * of a merged collection; `unknown` is how many repeats have no post that can be found again.
 */
export interface OriginRepeats {
  taken: number[];
  unknown: number;
}

/** What an analysis says of the origins of its posts, on its page and in its export. */
export interface OriginsView {
  of: 'sides' | 'parts';
  names: string[];
  /** Whether the models were told nothing of them. */
  hidden: boolean;
  /** What was asked of each origin, and how many of those posts were read; `read` is absent where that isn't known (#210). */
  asked: OriginAsked[];
  read?: number[];
  /** Posts asked that are of none; absent where there are none. */
  none?: number;
  /** The places of those that are incomplete: posts of them may be missing. */
  incomplete?: number[];
  /** Of merged collections: how much of their time all of them cover, and whether that is little (#159). */
  sharedTime?: number | null;
  uneven?: boolean;
  repeats?: OriginRepeats;
}

/** The app's column; a column of the user's own with this name stays, and the app's says what it is. */
export const originColumnName = (columns: { name: string }[]): string =>
  columns.some((c) => c.name.trim().toLowerCase() === 'origin') ? 'Origin (added by the app)' : 'Origin';

export interface Counted {
  origins?: number[];
  postId: number | null;
  channelId: string | null;
  comment?: { msgId: number };
  verified: boolean;
  excluded: boolean;
}

/** Whether an answer may rest on it. */
const counts = (f: Counted): boolean => f.verified && !f.excluded && f.postId !== null;

/** The findings of one origin that an answer may rest on; a finding of a post with several counts under each. */
export function originNumbers(findings: readonly Counted[], place: number) {
  const own = findings.filter((f) => counts(f) && f.origins?.includes(place));
  const posts = own.filter((f) => !f.comment);
  const comments = own.filter((f) => f.comment);
  return {
    findings: posts.length,
    posts: new Set(posts.map((f) => f.postId)).size,
    channels: new Set(posts.map((f) => f.channelId)).size,
    comments: new Set(comments.map((f) => `${f.postId}:${f.comment!.msgId}`)).size,
    underPosts: new Set(comments.map((f) => f.postId)).size,
  };
}

/**
 * The numbers of the findings of one origin that a statement rests on, where a part of it may rest on
 * one origin alone; none where all its findings are of the same, for the counts say that already.
 */
export function ownNumbers(cited: readonly (Counted & { number: number })[], place: number): number[] {
  const all = cited.filter(counts);
  if (new Set(all.map((f) => String(f.origins))).size < 2) return [];
  return all.filter((f) => f.origins?.includes(place)).map((f) => f.number);
}

/** What a digest of a combined selection says of one side's posts. */
export interface DigestOriginCounts {
  full: number;
  gists: number;
  leftOut: number;
  /** Posts that no reader read, and the writer therefore didn't have. */
  unread: number;
  cited: number;
}
