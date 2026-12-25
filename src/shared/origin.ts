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
