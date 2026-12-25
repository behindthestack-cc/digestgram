import { beforeEach, describe, expect, it, vi } from 'vitest';

/** The second reader of unclear posts and the numbers that compare it with the strong model. */

const chat = vi.hoisted(() => vi.fn());
vi.mock('../src/server/llm.js', async (importOriginal) => ({ ...(await importOriginal<typeof import('../src/server/llm.js')>()), chat }));

const { questionFromBrief, readerPrompt, readPosts, readReply } = await import('../src/server/pipeline/secondReader.js');
const { agreement, calledPerRelevant, counts, falseAlarms, isBelow, isUnclear, missed, sameVerdict, trialSet } = await import('../scripts/cheapJudge/score.js');

const brief = { topicStatement: 'Baking bread at home', coverage: ['Sourdough', 'Ovens'], filterRules: ['Drop posts that sell flour'] };
const question = questionFromBrief(brief);
const posts = ['a', 'b', 'c'].map((key) => ({ key, channel: 'Bakers', text: `post ${key}` }));
const usage = { inputTokens: 10, outputTokens: 5, costUsd: 0.001 };
const reply = (value: unknown) => ({ text: typeof value === 'string' ? value : JSON.stringify(value), model: 'test/reader', usage });
const settings = { model: 'test/reader', effort: 'none' as const, postsPerRequest: 2, concurrency: 1 };

beforeEach(() => chat.mockReset());

describe('readerPrompt', () => {
  it('asks what Jev is asked, once for all posts of the request', () => {
    const { system, user } = readerPrompt(posts, question);
    expect(system).toContain('Baking bread at home Covers: Sourdough; Ovens');
    expect(system).toContain('Drop posts that sell flour');
    expect(system).toContain('Does the post carry substantive information that belongs in a digest about `digest_topic`?');
    expect(system).not.toContain('p0 in `posts`');
    expect(JSON.parse(user).map((p: { id: string }) => p.id)).toEqual(['p0', 'p1', 'p2']);
  });

  it('gives the model the whole post, up to what Telegram allows', () => {
    const { user } = readerPrompt([{ key: 'a', channel: 'Bakers', text: 'x'.repeat(5000) }], question);
    expect(JSON.parse(user)[0].text.length).toBeGreaterThan(4000);
    expect(JSON.parse(user)[0].text.length).toBeLessThanOrEqual(4097);
  });
});

describe('readReply', () => {
  it('takes true and false however they are written, and nothing else', () => {
    expect([...readReply({ p0: 'true', p1: 0, p2: 'maybe' }, posts)]).toEqual([['a', true], ['b', false]]);
  });

  it('leaves a post without an answer when the model skipped it', () => {
    expect([...readReply({ p1: true }, posts)]).toEqual([['b', true]]);
  });
});

describe('readPosts', () => {
  it('asks in groups and sends thinking off', async () => {
    chat.mockResolvedValueOnce(reply({ p0: true, p1: false })).mockResolvedValueOnce(reply({ p0: true }));
    const out = await readPosts(posts, question, settings);
    expect([...out.verdicts]).toEqual([['a', true], ['b', false], ['c', true]]);
    expect(out.usage.costUsd).toBeCloseTo(0.002);
    expect(chat.mock.calls[0]![0]).toMatchObject({ noThinking: true, model: 'test/reader' });
  });

  it('goes on after a request that fails, and counts what an unreadable one cost', async () => {
    chat.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(reply('no JSON here'));
    const out = await readPosts(posts, question, settings);
    expect(out.verdicts.size).toBe(0);
    expect(out.requests.map((r) => [r.posts, r.answered, r.error])).toEqual([[2, 0, 'offline'], [1, 0, 'unreadable answer']]);
    expect(out.usage.costUsd).toBeCloseTo(0.001);
  });
});

describe('the numbers', () => {
  const post = (key: string, weight: number, relevant: boolean, a: boolean | null, b: boolean | null = a, unclear = true) => ({ key, weight, relevant, unclear, stored: 0.3, arms: {}, answers: { a, b } });
  const items = [post('1', 3, true, true), post('2', 1, true, false), post('3', 2, false, true, false), post('4', 2, false, false), post('5', 5, true, null, true), post('6', 9, true, false, false, false)];

  it('weighs misses, false alarms and agreement over the unclear posts that got an answer', () => {
    expect(missed('a')(items)).toBeCloseTo(1 / 4);
    expect(falseAlarms('a')(items)).toBeCloseTo(2 / 4);
    expect(agreement('a')(items)).toBeCloseTo(5 / 8);
    expect(calledPerRelevant('a')(items)).toBeCloseTo(5 / 4);
  });

  it('counts posts, not weights, for the sets that stand for no population', () => {
    expect(counts(items, 'a')).toEqual({ relevant: 3, missed: 2, irrelevant: 2, falseAlarms: 1, unusable: 1 });
  });

  it('compares two runs on the posts both answered', () => {
    expect(sameVerdict(items, 'a', 'b')).toEqual({ same: 4, of: 5 });
  });

  it('calls a post unclear when either Jev was unsure, and below only when both were sure', () => {
    expect(isUnclear([0.1, 0.2])).toBe(true);
    expect(isUnclear([0.65])).toBe(true);
    expect(isUnclear([0.9, 0.1])).toBe(false);
    expect(isBelow([0.1, 0.14])).toBe(true);
    expect(isBelow([0.1, 0.9])).toBe(false);
  });

  it('draws the same trial every time, with more relevant posts than their share', () => {
    const many = Array.from({ length: 100 }, (_, i) => ({ key: `k${i}`, relevant: i < 20 }));
    const drawn = trialSet(many);
    expect(drawn).toEqual(trialSet([...many].reverse()));
    expect(drawn.filter((p) => p.relevant)).toHaveLength(12);
    expect(drawn).toHaveLength(30);
  });
});
