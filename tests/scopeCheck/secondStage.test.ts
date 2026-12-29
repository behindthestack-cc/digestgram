import { describe, expect, it } from 'vitest';
import { estimateStages, planReading, randoms, surelyMatching, type SaidBand, type StageGroup } from '../../src/server/scopeCheck/secondStage.js';
import { largerSample } from '../../src/server/scopeCheck/larger.js';
import { withKnown, type KnownPosts } from '../../src/server/scopeCheck/estimate.js';
import { DEFAULT_LIMITS, type ScopeMeasurement } from '../../src/shared/scopeCheck.js';
import { resultSentence } from '../../src/shared/scopeCheckWords.js';

/** The numbers of a check's second stage (#147), one rule at a time; the oracle has them all together. */

const group = (posts: number, answered: number[], read: number[] = [], confirmed: number[] = []): StageGroup => ({
  posts,
  asked: answered.reduce((a, b) => a + b, 0),
  refused: 0,
  bands: answered.map((n, h) => ({ answered: n, read: read[h] ?? 0, confirmed: confirmed[h] ?? 0 })),
});
const unread = (g: StageGroup, ...bands: number[]): StageGroup => ({ ...g, bands: g.bands.map((b, h) => (bands.includes(h) ? { ...b, read: 0, confirmed: 0 } : b)) });
const estimate = (a: StageGroup, b: StageGroup, again = false) => estimateStages(a, b, DEFAULT_LIMITS, 2000, undefined, { again });

// A noisy subject: many left-out posts look as if they might match, and none does.
const SELECTED = group(360, [45, 30, 45, 50, 40, 40, 50], [10, 30, 45, 50, 40, 40, 20], [0, 5, 25, 35, 32, 33, 19]);
const LEFT = group(5140, [1010, 110, 36, 20, 10, 6, 8], [10, 30, 36, 20, 10, 6, 8], [0, 0, 1, 1, 1, 0, 1]);

describe('the plan of a reading', () => {
  const total = (plan: number[][]) => plan.flat().reduce((a, b) => a + b, 0);

  it('goes on where the reading of the sample before stopped: first to the band nobody has read', () => {
    const hundred = group(1000, [100, 100, 100, 100, 100, 100, 100]);
    const read = [[16, 16, 16, 16, 16, 16, 16], [16, 16, 16, 16, 0, 16, 16]];
    expect(planReading(hundred, hundred, 16, read)[1]![4]).toBe(16);
  });

  it('gives out the whole budget and never more', () => {
    for (let budget = 0; budget <= 420; budget += 7) {
      const plan = planReading(group(1015, [90, 70, 60, 40, 20, 10, 10]), group(4485, [400, 280, 240, 160, 80, 25, 15]), budget);
      expect(total(plan)).toBe(budget);
    }
  });
});

describe('the range of the second stage', () => {
  it('gets wider and never surely wrong where a band was not read', () => {
    const all = estimate(SELECTED, LEFT).share!;
    for (const h of [2, 3, 4, 5, 6]) {
      const without = estimate(unread(SELECTED, h), unread(LEFT, h)).share!;
      expect(without.high, `band ${h}`).toBeGreaterThanOrEqual(all.high - 0.01);
      expect(without.low, `band ${h}`).toBeLessThanOrEqual(all.low + 0.01);
    }
  });

  it('takes no post that Jev is sure of for matching where the reader read none of them', () => {
    const sure = group(400, [0, 0, 0, 0, 0, 0, 400]);
    expect(estimate(sure, group(400, [400, 0, 0, 0, 0, 0, 0], [10])).selected.high).toBeLessThan(400);
  });

  it('counts under 0.05 only the posts that were found as certain', () => {
    // 8 of the 10 posts read there were confirmed: of 5,000 posts that is no 4,000 for certain.
    const selected = group(6000, [5000, 0, 0, 0, 0, 100, 0], [10, 0, 0, 0, 0, 100], [8, 0, 0, 0, 0, 60]);
    expect(estimate(selected, group(1000, [100, 0, 0, 0, 0, 0, 0], [10])).share!.low).toBeLessThan(0.9);
  });

  it('never ends the share below where it begins, whatever a person’s answers raise it to', () => {
    const good = group(1000, [0, 0, 0, 0, 0, 100, 0], [0, 0, 0, 0, 0, 100], [0, 0, 0, 0, 0, 90]);
    const dismissed = estimateStages(good, good, DEFAULT_LIMITS, 2000, undefined, { shareFrom: 1 }).share!;
    expect(dismissed.low).toBeLessThanOrEqual(dismissed.high);
    // And 50 posts a person says matter, beside 100 selected ones.
    const known: KnownPosts = { matching: 50, found: 50, foundMatching: 50, foundOpen: 0, byHand: 50, rest: { answered: 50, matching: 0, refused: 0 } };
    const all = group(100, [0, 0, 0, 0, 0, 100, 0], [0, 0, 0, 0, 0, 100], [0, 0, 0, 0, 0, 100]);
    const both = estimateStages(all, group(100, [100, 0, 0, 0, 0, 0, 0], [100]), DEFAULT_LIMITS, 2000, known, { shareFrom: 1 }).share!;
    expect(both.low).toBeLessThanOrEqual(both.high);
  });

  it('says nothing for certain after the first request', () => {
    const one = (g: StageGroup): StageGroup => ({ ...g, bands: g.bands.map((b, h) => ({ ...b, read: h % 2, confirmed: 0 })) });
    const { results } = estimate(one(SELECTED), one(LEFT));
    expect(results.length).toBeGreaterThan(1);
    expect(results).toContain('fits');
  });

  it('allows for the reader’s wrong “yes” among the selected posts too', () => {
    // 4,000 selected posts, most of them off the subject: what is confirmed there may be the reader’s mistake.
    const selected = group(4000, [225, 30, 15, 12, 6, 5, 7], [10, 30, 15, 12, 6, 5, 7], [0, 1, 2, 3, 2, 2, 5]);
    const leftOut = group(1500, [1110, 40, 20, 12, 8, 5, 5], [10, 30, 20, 12, 8, 5, 5], [0, 0, 3, 8, 7, 5, 5]);
    const { share } = estimate(selected, leftOut);
    const counted = (13 / 300) * 4000 / ((13 / 300) * 4000 + (28 / 1200) * 1500);
    expect(share!.low).toBeLessThan(counted - 0.15);
  });

  it('takes one yes under 0.05 for the post it was said of, not for its whole band', () => {
    // 1,015 selected posts, most of them off the subject, and a share that is far from good.
    const selected = (low: number) => group(1015, [200, 40, 20, 12, 10, 8, 10], [10, 30, 20, 12, 10, 8, 10], [low, 0, 2, 3, 5, 5, 9]);
    const leftOut = (low: number) => group(4457, [1080, 60, 25, 15, 10, 5, 5], [10, 30, 25, 15, 10, 5, 5], [low, 0, 2, 3, 5, 3, 4]);
    const none = estimate(selected(0), leftOut(0));
    const among = { selected: estimate(selected(1), leftOut(0)), leftOut: estimate(selected(0), leftOut(1)) };
    // It stands for about 70 selected posts at the upper ends alone, and for 400 left-out ones.
    expect(among.selected.selected.low).toBeLessThanOrEqual(none.selected.low + 2);
    expect(among.selected.selected.high).toBeGreaterThan(none.selected.high + 50);
    expect(among.selected.share!.low).toBeLessThan(none.share!.low + 0.02);
    expect(among.selected.results).toEqual(expect.arrayContaining(none.results));
    expect(among.leftOut.leftOut.low).toBeLessThanOrEqual(none.leftOut.low + 2);
    expect(among.leftOut.share!.high).toBeGreaterThan(none.share!.high - 0.02);
    expect(among.leftOut.share!.low).toBeLessThan(none.share!.low - 0.05);
  });

  it('knows that the reader is wrong by chance, also where every post was asked and read', () => {
    const all = (posts: number, yes: number) => group(posts, [0, 0, 0, 0, 0, posts, 0], [0, 0, 0, 0, 0, posts, 0], [0, 0, 0, 0, 0, yes, 0]);
    const { share } = estimate(all(100, 60), all(60, 30));
    expect(share!.high - share!.low).toBeGreaterThan(0.1);
  });

  it('is no result when fewer than half of a sample got an answer', () => {
    const answered = (n: number) => estimateStages(SELECTED, { ...group(5140, [n, 0, 0, 0, 0, 0, 0], [10]), asked: 1200 }, DEFAULT_LIMITS, 200);
    expect(answered(599)).toMatchObject({ state: 'not_measured', share: null, results: [] });
    expect(answered(600).state).toBe('measured');
  });

  it('does not say that the question fits when Jev refused as many posts as would change that', () => {
    const selected = group(300, [0, 0, 0, 0, 0, 0, 300], [0, 0, 0, 0, 0, 0, 60], [0, 0, 0, 0, 0, 0, 60]);
    const refusing = (refused: number) => estimate(selected, { ...group(400, [400 - refused, 0, 0, 0, 0, 0, 0], [20]), asked: 400, refused }).results;
    expect(refusing(0)).toEqual(['fits']);
    expect(refusing(150)).toEqual(['fits', 'may_miss']);
  });

  it('knows nothing for certain when the reader says yes to what never was relevant', () => {
    const yes = (g: StageGroup): StageGroup => ({ ...g, bands: g.bands.map((b) => ({ ...b, confirmed: b.read })) });
    const { results, share } = estimate(yes(SELECTED), yes(LEFT));
    expect(results.length).toBeGreaterThan(1);
    expect(share).toEqual({ low: 0, high: 1 });
  });

  it('doesn’t surely find too little when the reader says no to every post Jev is sure of', () => {
    const no = (g: StageGroup): StageGroup => ({ ...g, bands: g.bands.map((b) => ({ ...b, confirmed: 0 })) });
    const small = group(74, [30, 4, 5, 8, 7, 6, 14], [10, 4, 5, 8, 7, 6, 14]);
    const { selected, results } = estimate(small, no(LEFT));
    expect(selected.high).toBeGreaterThanOrEqual(14);
    expect(results).toContain('fits');
    expect(results).toContain('too_little');
    // One or two such posts are a mistake of Jev's as it makes them.
    const off = group(74, [60, 6, 3, 1, 1, 1, 2], [10, 6, 3, 1, 1, 1, 2]);
    expect(estimate(off, group(700, [690, 8, 1, 1, 0, 0, 0], [10, 8, 1, 1, 0, 0, 0])).results).toEqual(['too_little']);
  });

  it('keeps more outside only for another look, not for a large first one', () => {
    const large = (g: StageGroup, times: number): StageGroup => ({ ...g, asked: g.asked * times, bands: g.bands.map((b) => ({ ...b, answered: b.answered * times })) });
    const [a, b] = [large({ ...SELECTED, posts: 1015 }, 3), large(LEFT, 4)];
    const first = estimate(a, b).share!;
    const again = estimate(a, b, true).share!;
    expect(again.low).toBeLessThan(first.low);
    expect(again.high).toBeGreaterThanOrEqual(first.high);
    // The tail follows from what is given alone: without `again` it is the usual one at any size.
    expect(estimateStages(a, b, DEFAULT_LIMITS, 2000).share).toEqual(first);
  });
});

describe('what is known to match when models can be wrong', () => {
  const said = (bands: Partial<Record<number, SaidBand>>): SaidBand[] => Array.from({ length: 7 }, (_, h) => bands[h] ?? { read: 0, confirmed: 0, jevYes: 0 });

  it('takes a few yes among many posts read for none', () => {
    expect(surelyMatching(said({ 2: { read: 60, confirmed: 7, jevYes: 0 }, 3: { read: 40, confirmed: 5, jevYes: 0 } }))).toBe(0);
    expect(surelyMatching(said({ 3: { read: 1, confirmed: 1, jevYes: 0 } }))).toBe(0);
  });

  it('takes many for a find, and never for more than was said', () => {
    const many = surelyMatching(said({ 3: { read: 40, confirmed: 35, jevYes: 0 }, 6: { read: 0, confirmed: 0, jevYes: 20 } }));
    expect(many).toBeGreaterThan(30);
    expect(many).toBeLessThan(55);
  });

  const known = (matching: number, surely: number): KnownPosts => ({ matching, surely, found: 100, foundMatching: matching, foundOpen: 0, rest: { answered: 1100, matching: 0, refused: 0 } });

  it('calls the sample wrong only when more surely match than it allows for', () => {
    expect(withKnown(3423, { low: 0, high: 11 }, known(13, 1))).toMatchObject({ low: 1, missed: false });
    expect(withKnown(3423, { low: 0, high: 11 }, known(13, 1)).high).toBeGreaterThanOrEqual(13);
    expect(withKnown(3423, { low: 0, high: 11 }, known(40, 30))).toMatchObject({ low: 30, missed: true });
  });

  // With the rates measured in #151 the real try itself may also miss some; the range isn't shaped around it.
  it('lets a few wrong yes of a search change nothing on the real try', () => {
    const selected = group(2073, [237, 36, 14, 3, 4, 5, 1], [10, 30, 14, 3, 4, 5, 1], [0, 0, 1, 2, 1, 3, 1]);
    const leftOut = group(3423, [1167, 25, 7, 1, 0, 0, 0], [10, 25, 7, 1, 0, 0, 0], [0, 1, 0, 0, 0, 0, 0]);
    const few = surelyMatching(said({ 1: { read: 25, confirmed: 1, jevYes: 0 }, 2: { read: 60, confirmed: 7, jevYes: 0 }, 3: { read: 35, confirmed: 5, jevYes: 0 } }));
    expect(few).toBeLessThanOrEqual(11);
    expect(estimateStages(selected, leftOut, DEFAULT_LIMITS, undefined, known(13, few)).results).toEqual(estimateStages(selected, leftOut, DEFAULT_LIMITS).results);
  });
});

describe('the rules of the second stage at their edges', () => {
  const sure = (read: number, confirmed: number) => group(1000, [0, 0, 0, 0, 0, 0, 1000], [0, 0, 0, 0, 0, 0, read], [0, 0, 0, 0, 0, 0, confirmed]);
  const none = group(0, [0, 0, 0, 0, 0, 0, 0]);
  const read = group(400, [40, 40, 40, 40, 40, 40, 40], [10, 30, 40, 40, 40, 40, 20], [0, 3, 10, 20, 30, 35, 19]);

  it('reads more of the selected posts than of as many left-out ones', () => {
    const [selected, leftOut] = planReading(sure(0, 0), sure(0, 0), 30);
    expect(selected![6]).toBeGreaterThan(leftOut![6]!);
  });

  it('never draws more posts than there are', () => {
    expect(randoms(1).binomial(30, 1)).toBe(30);
  });

  it('takes the measured share for the posts Jev is sure of where few of them were read', () => {
    expect(estimate(sure(4, 0), none).selected.high).toBeGreaterThan(200);
  });

  it('takes Jev’s answer for all it is sure of when the reader said no to five of them and yes to none', () => {
    expect(estimate(sure(5, 0), none).selected.high).toBe(1000);
  });

  it('counts nothing as certain when five posts under 0.05 were read and all confirmed', () => {
    const looks = group(1000, [900, 0, 0, 0, 0, 100, 0], [5, 0, 0, 0, 0, 100], [5, 0, 0, 0, 0, 90]);
    expect(estimate(looks, none).selected.low).toBe(0);
  });

  it('takes a slip of a person out of what is certain', () => {
    const judged = { ...read, bands: read.bands.map((b, h) => (h === 3 ? { ...b, judged: { of: 0, change: 10 } } : b)) };
    const answers = Array.from({ length: 10 }, () => ({ matters: true, band: 3 }));
    const low = (said: typeof answers) => estimateStages(read, judged, DEFAULT_LIMITS, 2000, undefined, { answers: said }).leftOut.low;
    expect(low(answers)).toBeLessThan(low([]));
  });

  it('ends the range no lower than what surely matches, not than what was said to', () => {
    const nothing = group(1000, [100, 0, 0, 0, 0, 0, 0], [10]);
    const known: KnownPosts = { matching: 40, surely: 10, found: 40, foundMatching: 40, foundOpen: 0, rest: { answered: 100, matching: 0, refused: 0 } };
    expect(estimateStages(read, nothing, DEFAULT_LIMITS, 2000, known).leftOut.low).toBe(10);
  });

  it('lowers the share to what the search leaves of it, where the sample was wrong about the left-out posts', () => {
    const kept = group(100, [0, 0, 0, 0, 0, 100, 0], [0, 0, 0, 0, 0, 100], [0, 0, 0, 0, 0, 100]);
    const nothing = group(2000, [100, 0, 0, 0, 0, 0, 0], [10]);
    const known: KnownPosts = { matching: 400, surely: 300, found: 400, foundMatching: 400, foundOpen: 0, rest: { answered: 100, matching: 0, refused: 0 } };
    const { share, leftOut } = estimateStages(kept, nothing, DEFAULT_LIMITS, 2000, known);
    expect(leftOut.missed).toBe(true);
    // 100 selected posts at most, beside 300 left-out ones at least.
    expect(share!.low).toBeLessThanOrEqual(0.25);
  });

  it('says a share also where no selected post matches and the one a person found may be a slip', () => {
    const one = { ...none, posts: 1, asked: 1, bands: none.bands.map((b, h) => (h === 5 ? { answered: 1, read: 1, confirmed: 0, judged: { of: 0, change: 1 } } : b)) };
    const known: KnownPosts = { matching: 1, surely: 1, byHand: 1, found: 0, foundMatching: 0, foundOpen: 0, rest: { answered: 1, matching: 1, refused: 0 } };
    const answers = [{ matters: true, band: 5 }];
    expect(estimateStages(none, one, DEFAULT_LIMITS, 2000, known, { answers }).share).toEqual({ low: 0, high: 0 });
  });

  it('gives no share of a collection without posts', () => {
    expect(estimate(none, none).share).toBeNull();
  });

  it('can’t tell for criteria that left out many doubted posts, where the second model may have missed some of them', () => {
    // It called 160 of the 200 selected posts matching, and 25 of the 100 doubted ones among 200 left out.
    const selected = group(800, [0, 0, 0, 0, 40, 60, 100], [0, 0, 0, 0, 40, 60, 100], [0, 0, 0, 0, 24, 44, 92]);
    const leftOut = group(1200, [100, 30, 30, 40, 0, 0, 0], [10, 30, 30, 40], [0, 3, 8, 14]);
    const of = estimateStages(selected, leftOut, DEFAULT_LIMITS, undefined, undefined, { byJev: true });
    const counted = { ...of, selected: { ...of.selected, posts: 800, asked: 200, answered: 200, matching: 160 }, leftOut: { ...of.leftOut, posts: 1200, asked: 200, answered: 200, matching: 25 } };
    expect(resultSentence(counted as ScopeMeasurement, 'criteria')).toBe('This check can’t tell whether the filter kept the posts that matter.');
  });

  it('counts a limit that the range just reaches as reached', () => {
    const half = group(1000, [0, 0, 0, 0, 0, 100, 0], [0, 0, 0, 0, 0, 100], [0, 0, 0, 0, 0, 50]);
    const { share } = estimate(half, half);
    const results = (limits: Partial<typeof DEFAULT_LIMITS>) => estimateStages(half, half, { fitsShare: 0.99, mayMissShare: 0.01, tooLittle: 0, ...limits }, 2000).results;
    expect(results({ fitsShare: share!.high })).toContain('fits');
    expect(results({ fitsShare: share!.low })).not.toContain('may_miss');
    expect(results({ mayMissShare: share!.low })).not.toContain('other');
  });

  it('counts as enough exactly as many matching posts as “too little” names', () => {
    // All 100 posts were read and confirmed: there are 100 at most.
    const full = group(100, [0, 0, 0, 0, 0, 100, 0], [0, 0, 0, 0, 0, 100], [0, 0, 0, 0, 0, 100]);
    expect(estimateStages(full, none, { ...DEFAULT_LIMITS, tooLittle: 100 }, 2000).results).toContain('fits');
    const known: KnownPosts = { matching: 0, byHand: 100, found: 0, foundMatching: 0, foundOpen: 0, rest: { answered: 0, matching: 0, refused: 0 } };
    expect(estimateStages(full, none, { ...DEFAULT_LIMITS, tooLittle: 100 }, 2000, known).results).not.toContain('too_little');
  });

  it('takes a group of which nothing was read for no certain part of the share', () => {
    const selected = group(1259, [0, 2, 375, 187, 0, 314, 3], [0, 2, 375, 0, 0, 1, 3], [0, 2, 260, 0, 0, 0, 3]);
    const leftOut = group(610, [0, 0, 197, 0, 190, 0, 223]);
    expect(estimateStages(selected, leftOut, DEFAULT_LIMITS, 200).share!.low).toBeGreaterThan(0.2);
  });

  it('does not call the sample wrong when as many surely match as its range allows', () => {
    const known: KnownPosts = { matching: 13, surely: 11, found: 100, foundMatching: 13, foundOpen: 0, rest: { answered: 1100, matching: 0, refused: 0 } };
    expect(withKnown(3423, { low: 0, high: 11 }, known).missed).toBe(false);
  });

  it('offers the first larger sample at which two of three likely outcomes would decide', async () => {
    const selected = group(300, [0, 0, 0, 0, 0, 40, 0]);
    const leftOut = group(200, [19, 0, 0, 0, 0, 1, 0]);
    expect(await largerSample({ selected, leftOut }, DEFAULT_LIMITS, 0)).toEqual({ selected: 40, leftOut: 45, all: false });
  });

  it('offers all posts where the next larger sample would hold exactly 80 % of them', async () => {
    // 46 of 75 were asked, so the next size is 60.
    const selected = group(60, [0, 0, 0, 0, 0, 60, 0]);
    const leftOut = group(75, [44, 0, 0, 0, 0, 2, 0]);
    expect(await largerSample({ selected, leftOut }, DEFAULT_LIMITS, 0)).toEqual({ selected: 60, leftOut: 75, all: true });
  });

  it('offers no larger sample where posts from 0.15 on that nobody read may as well match as not', async () => {
    const selected = group(100, [10, 0, 0, 0, 0, 30, 0], [0, 0, 0, 0, 0, 30], [0, 0, 0, 0, 0, 30]);
    const leftOut = group(200, [35, 0, 5, 0, 0, 0, 0]);
    expect(await largerSample({ selected, leftOut }, DEFAULT_LIMITS, 500)).toBeNull();
  });
});
