import { describe, expect, it } from 'vitest';
import { groupEstimate } from '../src/server/scopeCheck/estimate.js';
import { measurementOf } from '../src/server/scopeCheck/view.js';
import { costWords, newWordsCost } from '../src/client/scopeCheck/words.js';
import { exampleHeading, numbersSentence, rangeMeans, postsToRead, rareSentence, readingSentence, resultSentence, shownExamples, wideSentence } from '../src/shared/scopeCheckWords.js';
import { type GroupView, type ScopeMeasurement, type ScopeReading, type ScopeResult } from '../src/shared/scopeCheck.js';

/** What a check says (#145), from its numbers. */

/** Of each group its posts, how many were asked and how many of those match. */
function measurement(selected: [number, number, number], leftOut: [number, number, number], results: ScopeResult[] = []): ScopeMeasurement {
  const view = ([posts, asked, matching]: [number, number, number]): GroupView => ({ posts, asked, answered: asked, matching, refused: 0, ...groupEstimate(posts, asked, matching) });
  const [a, b] = [view(selected), view(leftOut)];
  const share = a.high + b.high === 0 ? null : { low: a.low / (a.low + b.high || 1), high: a.high / (a.high + b.low || 1), point: null };
  return { state: 'measured', selected: a, leftOut: b, share, results };
}

describe('what the button of a check says it costs', () => {
  it.each([
    ['Jev’s dollars and the tokens', { costUsd: 0.02, readsUpTo: 60, tokens: 30_000 }, 'at most $0.02 · about 30,000 tokens on your Claude subscription'],
    ['only the tokens where Jev is asked nothing', { costUsd: 0, readsUpTo: 60, tokens: 30_000 }, 'about 30,000 tokens on your Claude subscription'],
    ['that Jev’s price isn’t known, and the tokens', { costUsd: null, readsUpTo: 60, tokens: 30_000 }, 'cost unknown · about 30,000 tokens on your Claude subscription'],
    ['the dollars alone on OpenRouter', { costUsd: 0.02, readsUpTo: 60 }, 'at most $0.02'],
  ])('%s', (_name, estimate, words) => {
    expect(costWords(estimate)).toBe(words);
  });

  it('with other search words says that nothing is new to pay for only where the second model reads nothing either', () => {
    expect(newWordsCost({ costUsd: 0, readsUpTo: 0 })).toBe('nothing new to pay for');
    expect(newWordsCost({ costUsd: 0, readsUpTo: 60, tokens: 30_000 })).toBe('about 30,000 tokens on your Claude subscription');
  });
});

describe('the words of a check', () => {
  it('leads with the range when the check is not sure, and names what is left', () => {
    const m = measurement([360, 300, 180], [5000, 1200, 50]);
    const sentence = resultSentence({ ...m, results: ['fits', 'may_miss'] });
    expect(sentence).toMatch(/^Between \d+% and \d+% of the posts that matter are in the selection\. So either /);
    expect(sentence).not.toMatch(/not sure/i);
  });

  it('says only that it can’t tell where fits, may miss and other are all possible, with no share and no list', () => {
    const m = measurement([360, 300, 180], [5000, 1200, 50]);
    // The widest there is: a range that says nothing is not shown as a result.
    const open: ScopeMeasurement = { ...m, share: { low: 0, high: 1, point: null }, results: ['fits', 'may_miss', 'other'] };
    expect(resultSentence(open)).toBe('This check can’t tell whether the selection fits your question.');
    expect(resultSentence(open, 'criteria')).toBe('This check can’t tell whether the filter kept the posts that matter.');
    expect(resultSentence({ ...open, share: { low: 0.37, high: 1, point: null } })).not.toContain('%');
    expect(resultSentence({ ...open, results: ['fits', 'may_miss', 'other', 'too_little'] })).toBe(
      'This check can’t tell whether the selection fits your question. The collection may also have too little on this.',
    );
    // Nor does a sentence about the range stand without one.
    expect(wideSentence({ ...open, selected: { ...open.selected, low: 10, high: 40 } })).toBeNull();
    // Three without “fits”: it is known that posts are missing, or that there are few of them.
    const poor: ScopeMeasurement = { ...open, results: ['may_miss', 'other', 'too_little'] };
    expect(resultSentence(poor)).toBe('This check can’t tell which it is: the selection misses posts that matter, or the collection has too little on this.');
    expect(resultSentence(poor, 'criteria')).toBe('This check can’t tell which it is: the filter left out posts that matter, or the collection has too few of them.');
  });

  it('says first that posts are missing where only “may miss” and “made for something else” are left', () => {
    const m = measurement([360, 300, 180], [5000, 1200, 50]);
    const missing: ScopeMeasurement = { ...m, share: { low: 0.31, high: 0.76, point: null }, results: ['may_miss', 'other'] };
    expect(resultSentence(missing)).toBe('This selection misses posts that matter. Between 31% and 76% of them are in it.');
    expect(resultSentence(missing, 'criteria')).toBe('The filter left out posts that its criteria ask for. Between 31% and 76% of them are in the selection.');
    // With “fits” or “too little” among them it isn’t certain.
    expect(resultSentence({ ...missing, results: ['other', 'too_little'] })).toContain('So either it was made for something else or the collection has too little on this.');
    expect(resultSentence({ ...missing, results: ['fits', 'may_miss'] })).toContain('So either the question fits or the selection may miss some posts that matter.');
  });

  it('shows only the left-out posts the second model calls matching where it can’t tell, under one sentence that leads to them', () => {
    const m = measurement([360, 300, 180], [5000, 1200, 50]);
    const open: ScopeMeasurement = { ...m, results: ['fits', 'may_miss', 'other'] };
    const [yes, no] = [{ second: true }, { second: false }];
    expect(shownExamples(open, [yes, no])).toEqual([yes]);
    expect(exampleHeading([yes, yes], open).title).toBe('These left-out posts look as if they matter; read them yourself');
    expect(exampleHeading([yes], open).title).toBe('This left-out post looks as if it matters; read it yourself');
    expect(postsToRead(open, [yes, yes, no])).toBe(2);
    // Jev’s word alone is headed as Jev’s.
    expect(shownExamples(open, [no])).toEqual([no]);
    expect(exampleHeading([no], open).title).toBe('Left out, and Jev says these match');
    expect(postsToRead(open, [no])).toBeNull();
    const two: ScopeMeasurement = { ...open, results: ['may_miss', 'other'] };
    expect(shownExamples(two, [yes, no])).toEqual([yes, no]);
    expect(exampleHeading([yes], two).title).toBe('Left out, and a second model says these match');
    expect(postsToRead(two, [yes])).toBeNull();
  });

  it('says what is sure when nothing was found anywhere', () => {
    const m = measurement([74, 74, 0], [5500, 300, 0], ['other', 'too_little']);
    expect(resultSentence(m)).toContain('Jev found no post that matters: 0 among 74 selected posts and 0 among 300 left-out posts. There can still be up to 53 among the left-out posts.');
    // The same is not said twice.
    expect(numbersSentence(m)).toBeNull();
    expect(wideSentence(m)).toBeNull();
    expect(resultSentence(m)).toContain('either the collection has too little on this, or the selection misses them');
  });

  it('says neither what cannot be nor “0 among 0” when nothing was left out', () => {
    const none = resultSentence(measurement([10_000, 300, 0], [0, 0, 0], ['fits', 'too_little']));
    expect(none).toBe('Jev found no post that matters: 0 among 300 selected posts. There can still be up to 97 among the selected posts. So either the question fits or the collection has too little on this.');
    const few = resultSentence(measurement([1000, 300, 6], [0, 0, 0], ['fits', 'too_little']));
    expect(few).toBe('All of the posts that matter are in the selection. So either the question fits or the collection has too little on this.');
  });

  it('gives an upper end and not “about 0” for a selection in which nothing was found', () => {
    expect(numbersSentence(measurement([5000, 300, 0], [5000, 1200, 300]))).toMatch(/; the selection has at most \d+ of them\.$/);
  });

  it('explains the range only where there is one', () => {
    const sampled = measurement([360, 300, 180], [5000, 1200, 50]);
    expect(rangeMeans(sampled)).toContain('9 of 10');
    expect(rangeMeans(sampled)).toContain('hardest for a large selection with only a few posts that matter');
    // What Jev calls under 5% likely is hardly looked at, which the range's upper end rests on.
    expect(rangeMeans(sampled)).not.toContain('under 5%');
    expect(rangeMeans({ ...sampled, read: 60 })).toContain('under 5% likely are counted as not matching unless the second model finds one that does');
    const exact = measurement([20, 20, 18], [40, 40, 2]);
    expect(rangeMeans(exact)).toBeNull();
    // Every post was asked, but the second model read some of them only.
    expect(rangeMeans({ ...exact, read: 12, leftOut: { ...exact.leftOut, high: 5 } })).toContain('9 of 10');
    const refused = { ...exact, leftOut: { ...exact.leftOut, answered: 37, refused: 3, high: 5 } };
    expect(rangeMeans(refused)).toBe('Jev refused 3 posts. All of them may matter or none, and the ranges hold both.');
  });

  it('says how many were left out, with the range', () => {
    expect(numbersSentence(measurement([300, 300, 200], [5000, 1200, 50]))).toMatch(/^About 208 posts that matter were left out \(between \d+ and \d+\); the selection has 200 of them\./);
    expect(numbersSentence(measurement([20, 20, 18], [40, 40, 2]))).toBe('2 posts that matter were left out; the selection has 18 of them.');
    expect(numbersSentence(measurement([20, 20, 18], [40, 40, 1]))).toBe('1 post that matters was left out; the selection has 18 of them.');
  });

  it('says “post” where an estimate rounds to 1, and no “0 posts” where none was found anywhere', () => {
    const m = measurement([100, 100, 2], [200, 200, 1]);
    const one = { ...m, leftOut: { ...m.leftOut, point: 1.3, low: 0, high: 3 } };
    expect(numbersSentence(one)).toBe('About 1 post that matters was left out (between 0 and 3); the selection has 2 of them.');
    expect(numbersSentence(measurement([20, 20, 0], [40, 40, 0]))).toBe('No post that matters was found.');
    expect(numbersSentence(measurement([20, 20, 18], [40, 40, 0]))).toBe('No left-out post was found to matter; the selection has 18 posts that matter.');
    const few = measurement([20, 20, 18], [40, 40, 0]);
    const sampled = { ...few, selected: { ...few.selected, point: 18, low: 15, high: 20 } };
    // The range follows what it is a range of.
    expect(numbersSentence(sampled)).toBe('No left-out post was found to matter; the selection has about 18 posts that matter (between 15 and 20).');
  });

  it('says why the range is wide for a small selection', () => {
    expect(wideSentence(measurement([74, 74, 40], [5000, 1200, 3], ['fits', 'may_miss']))).toContain('because the selection has few posts that matter: a few more');
    expect(wideSentence(measurement([20, 20, 18], [40, 40, 2]))).toBeNull();
  });

  it('keeps measurementOf a pure function of a stored result', () => {
    const m = measurement([1, 1, 1], [0, 0, 0]);
    expect(measurementOf({ result: JSON.stringify(m) } as never)).toEqual(m);
  });
});

describe('the words about what the search knows (#146)', () => {
  const known = (selected: [number, number, number], leftOut: [number, number, number], k: number, missed: boolean, range?: [number, number]): ScopeMeasurement => {
    const m = measurement(selected, leftOut);
    return { ...m, leftOut: { ...m.leftOut, known: k, missed, ...(range ? { low: range[0], high: range[1] } : {}) } };
  };

  it('says that the subject is rare when the sample held none and the search found some', () => {
    const m = known([74, 74, 2], [5500, 1200, 0], 6, false, [2, 12]);
    expect(rareSentence(m)).toBe('This subject is rare: the random sample of the left-out posts held none of it, and only the search found these 6. The estimate can’t say exactly how many there are.');
    expect(numbersSentence(m)).toBe('Jev says that 6 left-out posts match (between 2 and 12 may matter); the selection has 2 posts that matter.');
    expect(resultSentence(m)).not.toContain('Jev found no post');
  });

  it('doesn’t say the sample held “only” as many as are known', () => {
    expect(rareSentence(known([74, 74, 2], [700, 700, 6], 6, true))).toBeNull();
  });

  it('doesn’t call a subject rare where no left-out post of the sample got an answer', () => {
    expect(rareSentence(known([74, 74, 2], [5500, 0, 0], 6, false, [6, 5500]))).toBeNull();
  });

  it('leads with what the models say when the sample was shown to be too low, and never as certain', () => {
    const m = { ...known([74, 74, 2], [5500, 1200, 1], 40, true, [31, 62]), read: 50 };
    expect(numbersSentence(m)).toMatch(/^The models say that 40 left-out posts match \(between 31 and 62 may matter\)/);
    expect(rareSentence(m)).toBe('The random sample of the left-out posts held only 1 of them, so the estimate is too low: the search found more than it allows for.');
  });

  it('keeps the usual words where the search adds nothing', () => {
    const m = known([360, 300, 180], [5000, 1200, 50], 30, false);
    expect(rareSentence(m)).toBeNull();
    expect(numbersSentence(m)).toContain('About 208 posts that matter were left out');
  });
});

describe('what a check says of its second model', () => {
  const reading = (over: Partial<ScopeReading> = {}): ScopeReading => ({
    model: 'test/reader',
    read: 110,
    planned: 110,
    note: null,
    limited: false,
    costKnown: true,
    underPosts: 0,
    underRead: 0,
    ...over,
  });

  it('says how many it read, once, and how far to trust its counts', () => {
    expect(readingSentence(reading())).toBe(
      'A second model read 110 of the posts that were asked. It is often wrong about a single post, and its count can be a third too high or too low; the ranges allow for that.',
    );
  });

  it('says why it read fewer', () => {
    expect(readingSentence(reading({ limited: true }))).toContain('It read fewer than it would have, because of the cost.');
    expect(readingSentence(reading({ limited: true, costKnown: false }))).toContain('Its price isn’t known, so it read only a few');
    expect(readingSentence(reading({ read: 100 }))).toContain('10 posts it was to read got no answer.');
  });

  it('names the limit in posts, and no cost, where the second model is on the Claude subscription', () => {
    const limited = (over: Partial<ScopeReading> = {}) => reading({ model: 'claude-subscription/claude-sonnet-5-5', read: 60, planned: 60, limited: true, ...over });
    expect(readingSentence(limited())).toContain('It read fewer than it would have, because of the limit in posts of a check on your Claude subscription.');
    expect(readingSentence(limited({ read: 0 }))).toContain('reached its limit in posts on your Claude subscription before a second model could read');
    // Its limit in posts is not why there is no result.
    expect(readingSentence(limited(), 'not_measured')).toBeNull();
  });

  it('says that requests failed also where the cost kept the reading short, not that the cost was all', () => {
    const words = readingSentence(reading({ read: 30, planned: 229, limited: true, why: 'the OpenRouter account has no credit' }))!;
    expect(words).toContain('It read fewer than it would have, because of the cost. Some of its requests failed (the OpenRouter account has no credit).');
    expect(readingSentence(reading({ limited: true }))).not.toContain('failed');
  });

  it('says that the numbers rest on Jev alone where it read nothing', () => {
    expect(readingSentence(reading({ read: 0, note: 'failed' }))).toBe('The second model couldn’t be asked, so the numbers rest on Jev’s answers alone and the ranges are wide.');
    // Another model than the one that stopped was to read the rest, and gave no answer either.
    expect(readingSentence(reading({ read: 0, note: 'stopped', why: 'no credit' }))).toContain('The second model couldn’t be asked (no credit)');
    expect(readingSentence(reading({ read: 0, planned: 0, note: 'off' }))).toBe('No second model reads after Jev here (it is switched off), so the ranges are wide.');
    expect(readingSentence(reading({ read: 0, planned: 0, limited: true }))).toContain('reached the limit of what it may cost before a second model could read');
    expect(readingSentence(null)).toBeNull();
  });

  it('says nothing of counts where nothing was measured, only why', () => {
    expect(readingSentence(reading(), 'not_measured')).toBeNull();
    expect(readingSentence(reading({ read: 0, planned: 0, limited: true }), 'not_measured')).toBe('The check reached the limit of what it may cost.');
  });

  it('keeps to what earlier checks had read when it couldn’t be asked about more', () => {
    const words = readingSentence(reading({ read: 80, note: 'failed' }))!;
    expect(words).toContain('A second model read 80 of the posts');
    expect(words).toContain('30 posts it was to read got no answer.');
  });

  it('says how many of the posts Jev called under 5% were looked at', () => {
    expect(readingSentence(reading({ underPosts: 1404, underRead: 20 }))).toContain('Of the 1,404 sampled posts that Jev called under 5% likely, it looked at 20.');
    expect(readingSentence(reading({ underPosts: 12, underRead: 0 }))).toContain('Nobody looked at the 12 sampled posts that Jev called under 5% likely.');
  });

  it('does not say Jev found none where the second model was asked too', () => {
    const m = { ...measurement([74, 74, 0], [5500, 300, 0], ['other', 'too_little']), read: 50 };
    expect(resultSentence(m)).toContain('No post that matters was found: ');
    expect(resultSentence(m)).not.toContain('Jev');
    const some = { ...measurement([360, 300, 180], [5000, 1200, 0]), read: 50 };
    expect(numbersSentence(some)).toMatch(/^None of the 1,200 left-out posts asked was found to match\./);
  });

  it('says of posts that a person rejected that they don’t matter, not that none was found (#167)', () => {
    const few: [number, number, number] = [360, 300, 180];
    const judged = (m: ScopeMeasurement): ScopeMeasurement => ({ ...m, read: 50, judged: 9 });
    expect(numbersSentence(judged(measurement(few, [5000, 61, 0])))).toMatch(/^By the models and the answers given by hand, none of the 61 left-out posts asked matters\. There can still be up to [\d,]+; the selection has /);
    expect(numbersSentence(judged(measurement([20, 20, 18], [40, 40, 0])))).toBe('By the models and the answers given by hand, no left-out post matters; the selection has 18 posts that matter.');
    expect(numbersSentence(judged(measurement([20, 20, 0], [40, 40, 0])))).toBe('By the models and the answers given by hand, no post matters.');
    expect(resultSentence(judged(measurement([74, 74, 0], [5500, 300, 0], ['other', 'too_little'])))).toContain('By the models and the answers given by hand, no post asked matters: 0 among 74 selected posts and 0 among 300 left-out posts. There can still be up to 53 among the left-out posts.');
    const m = measurement([74, 74, 2], [5500, 1200, 0]);
    expect(rareSentence(judged({ ...m, leftOut: { ...m.leftOut, known: 6 } }))).toMatch(/^This subject is rare: by the models and the answers given by hand, the random sample of the left-out posts held none of it, and only the search found these 6\./);
  });

  it('heads the missed posts with whose word it is, and never as confirmed', () => {
    const of = (...second: boolean[]) => exampleHeading(second.map((s) => ({ second: s })));
    expect(of(true, true).title).toBe('Left out, and a second model says these match');
    expect(of(true, false).title).toBe('Left out, and they seem to match');
    expect(of(false).title).toBe('Left out, and Jev says these match');
    expect(of(true).note).toContain('often wrong about a single post');
    expect(of(true, false).note).toContain('look for yourself');
    expect(of(false).note).toContain('wrong about a single post');
    for (const words of [of(true), of(true, false)]) expect(`${words.title} ${words.note}`).not.toMatch(/confirm/i);
  });
});
