// How the estimate of a check takes what a person says of a left-out post (#167). The answer replaces
// the second model's, in the band the post stands in, and the allowance for its wrong “yes” counts only
// for the part of its “yes” that nobody judged: with all judged there is none. What it may have missed,
// and chance in the sample, stay allowed for. Without an answer nothing here changes a number. Pure
// numbers.

/** Of the posts the second model read in a band: what a person said of them. */
export interface Judged {
  /** How many of the model's “yes” a person has answered for. */
  of: number;
  /** How many more match by the person's answers than by the model's; less when negative. */
  change: number;
}

interface Read {
  confirmed: number;
  judged?: Judged;
}

/** The band with the person's answers in place of the model's. */
export const asJudged = <T extends Read>(band: T): T => (band.judged ? { ...band, confirmed: band.confirmed + band.judged.change } : band);

/** The part of a group's “yes” that nobody judged, of the model's own “yes”; 1 where there are none. */
export function openIn({ bands }: { bands: Read[] }): number {
  const yes = bands.reduce((n, b) => n + b.confirmed, 0);
  return yes > 0 ? (yes - bands.reduce((n, b) => n + (b.judged?.of ?? 0), 0)) / yes : 1;
}

/**
 * The part of a band's “yes” that nobody judged, of the model's own “yes”. A band without any, or in
 * which a person left none, goes by the whole group's: the allowance is taken out of the whole group, and
 * it goes from there as the group is judged, not with the one band (else a “doesn't matter” could lower
 * the share). A group judged throughout holds none at all.
 */
export function openShare(group: { bands: Read[] }): (band: Read) => number {
  const all = openIn(group);
  return (band) => (band.confirmed > 0 && asJudged(band).confirmed > 0 ? (band.confirmed - (band.judged?.of ?? 0)) / band.confirmed : all);
}

/** `allowed`: the count with the wrong “yes” taken out; `counted`: as it stands. Only the open part is taken out. */
export const onlyOpen = (counted: number, allowed: number, open: number): number => (open === 1 ? allowed : counted - open * (counted - allowed));

interface Said {
  read: number;
  confirmed: number;
  judged?: number;
}

/** The posts of a band without those a person has answered for, and the model's reading with them. */
export function unjudged<T extends Said>(band: T): T {
  const { judged = 0, read, confirmed } = band;
  if (judged === 0) return band;
  // The wrong “yes” can only be among those left open: so is their share of the read posts.
  return { ...band, read: (read * (confirmed - judged)) / confirmed, confirmed: confirmed - judged };
}
