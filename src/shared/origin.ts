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
export const shareWords = (part: number, whole: number): string => (whole < SHARE_FROM ? TOO_FEW : `${Math.round((part / whole) * 100)} %`);

/** What one origin had of the posts a question asked. */
export interface OriginAsked {
  posts: number;
  channels: number;
  /** How many of its posts have another origin too. */
  shared: number;
}
