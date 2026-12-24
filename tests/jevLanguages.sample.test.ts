import { describe, expect, it } from 'vitest';
import { drawSample, postLanguage, scoreBin, usablePosts, type SourcePost } from '../scripts/jevLanguages/sample.js';

/** The Jev language measurement: which stored posts count, and the sample drawn from them. All texts are invented. */

const FA = 'این یک متن آزمایشی درباره‌ی پخت نان و گیاهان است';
const RU = 'Это выдуманный текст про выпечку хлеба и растения';

function post(channelTgId: string, msgId: number, relevance: number | null, over: Partial<SourcePost> = {}): SourcePost {
  return {
    channelTgId,
    channelTitle: `Channel ${channelTgId}`,
    msgId,
    text: `${RU} ${channelTgId}/${msgId}`,
    prefilter: 'keep',
    jev: relevance === null ? null : { relevance, signal: 0.5, kind: 'news', keep: relevance >= 0.55, reason: null },
    ...over,
  };
}

describe('postLanguage', () => {
  it('tells Persian, Russian and other posts apart', () => {
    expect(postLanguage(FA)).toBe('fa');
    expect(postLanguage(RU)).toBe('ru');
    expect(postLanguage('This is an invented text about the baking of bread and it is not real')).toBe('en');
  });

  it('does not take Arabic for Persian or Ukrainian for Russian', () => {
    expect(postLanguage('هذه رسالة تجريبية إلى القراء عن الخبز في المدينة')).toBeNull();
    expect(postLanguage('Це вигаданий текст про випікання хліба, її рецепти і їжу')).toBe('uk');
  });

  it('is not confused by a link in a Persian post', () => {
    expect(postLanguage(`${FA} https://example.com/a/very/long/path/that/has/many/latin/letters/in/it/and/goes/on`)).toBe('fa');
  });
});

describe('usablePosts', () => {
  const runs = [
    { id: 'new', projectId: 'p1' },
    { id: 'old', projectId: 'p1' },
    { id: 'other', projectId: 'p2' },
  ];

  it('uses a post once when several runs of a project hold it, with the answer of the first run given', () => {
    const posts: Record<string, SourcePost[]> = { new: [post('a', 1, 0.9)], old: [post('a', 1, 0.2), post('a', 2, 0.3)], other: [] };
    const usable = usablePosts(runs, (id) => posts[id]!, 'ru');
    expect(usable.map((p) => [p.key, p.stored.relevance])).toEqual([
      ['p1|a:1', 0.9],
      ['p1|a:2', 0.3],
    ]);
  });

  it('leaves out posts of another language, dropped by the prefilter, or without an answer from Jev', () => {
    const failed = { relevance: 0, signal: 0, kind: null, keep: false };
    const posts: Record<string, SourcePost[]> = {
      new: [
        post('a', 1, 0.9),
        post('a', 2, 0.9, { text: FA }),
        post('a', 3, 0.9, { prefilter: 'drop' }),
        post('a', 4, null),
        post('a', 5, 0, { jev: { ...failed, reason: 'jev_error' } }),
        post('a', 6, 0, { jev: { ...failed, reason: 'jev_refusal' } }),
      ],
      old: [],
      other: [],
    };
    expect(usablePosts(runs, (id) => posts[id]!, 'ru').map((p) => p.key)).toEqual(['p1|a:1']);
  });
});

describe('drawSample', () => {
  const stored = (relevance: number) => ({ relevance, signal: 0.5, kind: 'news', keep: false, reason: null });
  const many = (n: number, relevance: number, tag: string) =>
    Array.from({ length: n }, (_, i) => ({ key: `p|${tag}:${i}`, projectId: 'p', channel: 'c', text: 't', stored: stored(relevance) }));
  // 100 posts near 0, 20 near 0.45, 5 at 1.
  const population = [...many(100, 0.03, 'low'), ...many(20, 0.45, 'mid'), ...many(5, 1, 'top')];
  const count = (sample: { stored: { relevance: number } }[]) => [0, 4, 9].map((b) => sample.filter((p) => scoreBin(p.stored.relevance) === b).length);

  it('spreads the sample evenly over the relevance scores', () => {
    expect(count(drawSample(population, 15, 1))).toEqual([5, 5, 5]);
  });

  it('takes a small bin whole and gives the rest to the others', () => {
    expect(count(drawSample(population, 35, 1))).toEqual([15, 15, 5]);
    expect(count(drawSample(population, 65, 1))).toEqual([40, 20, 5]);
  });

  it('is the same sample every time, in any input order, and another one for another seed', () => {
    const keys = (seed: number, posts = population) => drawSample(posts, 30, seed).map((p) => p.key);
    expect(keys(1)).toEqual(keys(1, [...population].reverse()));
    expect(new Set(keys(1))).not.toEqual(new Set(keys(2)));
  });

  it('contains the smaller sample of the same seed, so a trial on 5 posts is not paid for twice', () => {
    const big = new Set(drawSample(population, 60, 1).map((p) => p.key));
    expect(drawSample(population, 5, 1).every((p) => big.has(p.key))).toBe(true);
  });

  it('returns every post when asked for more than there are', () => {
    expect(drawSample(population, 1000, 1)).toHaveLength(125);
  });
});
