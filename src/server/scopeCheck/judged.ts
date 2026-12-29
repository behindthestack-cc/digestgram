// How the estimate of a check takes what a person says of a left-out post (#167). The answer replaces
// the second model's, in the band the post stands in, and the allowance for its wrong “yes” counts only
// for the part of its “yes” that nobody judged: with all judged there is none. What it may have missed
// and chance in the sample stay allowed for, and beside them a slip or two of the person. Without an
// answer nothing here changes a number. Pure numbers.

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

/**
 * How often an answer is a slip: 1 in 20. An assumption, not measured. Slips are single and independent,
 * unlike the model's wrong “yes”, which is one rate for all posts: among several “Matters” most stay.
 */
const SLIP = 0.05;

/** One answer on a left-out post, and the band it stands in where the estimate of the sample counts it. */
export interface Answer {
  matters: boolean;
  band: number | null;
}

/** The slips of one simulated collection. */
export interface Slips {
  /** The “Matters” taken as wrong, by band and last those in no band: for the ends that say fewer posts match. */
  fewer: number[];
  /** The same of the “Doesn’t matter”, for the ends that say more posts match. */
  more: number[];
  /** How many “Matters” are left. */
  left: number;
}

/** So many of these answers, chosen by chance, counted by band. */
function chosen(of: Answer[], n: number, bands: number, uniform: () => number): number[] {
  const counts = Array.from({ length: bands + 1 }, (): number => 0);
  const rest = [...of];
  for (let i = 0; i < n; i++) counts[rest.splice(Math.floor(uniform() * rest.length), 1)[0]!.band ?? bands]!++;
  return counts;
}

/** Each answer is a slip or not, by chance. As many as are slips then count against each of the two ends. */
export function slipsOf(answers: Answer[], bands: number, uniform: () => number): Slips {
  const slips = answers.filter(() => uniform() < SLIP).length;
  const [yes, no] = [answers.filter((a) => a.matters), answers.filter((a) => !a.matters)];
  const taken = Math.min(slips, yes.length);
  return {
    fewer: chosen(yes, taken, bands, uniform),
    more: chosen(no, Math.min(slips, no.length), bands, uniform),
    left: yes.length - taken,
  };
}
