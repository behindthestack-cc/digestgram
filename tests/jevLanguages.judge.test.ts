import { beforeEach, describe, expect, it, vi } from 'vitest';

/** The strong model's side of the Jev language measurement: what it is asked and how its answer is read. */

const chat = vi.hoisted(() => vi.fn());
vi.mock('../src/server/llm.js', async (importOriginal) => ({ ...(await importOriginal<typeof import('../src/server/llm.js')>()), chat }));

const { briefLanguage, judgePost, judgePrompt, translateBrief, translatePost } = await import('../scripts/jevLanguages/judge.js');

const brief = { topicStatement: 'Baking bread at home', coverage: ['Sourdough', 'Ovens'], filterRules: ['Drop posts that sell flour'] };
const usage = { inputTokens: 10, outputTokens: 5, costUsd: 0.001 };
const reply = (value: unknown) => ({ text: JSON.stringify(value), model: 'test/judge', usage });

beforeEach(() => chat.mockReset());

describe('judgePrompt', () => {
  it('holds the criteria Jev gets, word for word', () => {
    const { system } = judgePrompt({ channel: 'Bakers', text: 'New oven' }, brief);
    expect(system).toContain('Baking bread at home Covers: Sourdough; Ovens');
    expect(system).toContain('Drop posts that sell flour');
    expect(system).toContain('carry substantive information that belongs in a digest about `digest_topic`');
    expect(system).toContain('Weak: a passing mention or a minor update.');
    expect(system).toContain('Advertising, selling, sponsoring, a giveaway or recruiting.');
  });

  it('tells the model not to take news after its training for fiction', () => {
    expect(judgePrompt({ channel: 'Bakers', text: 'New oven' }, brief).system).toMatch(/newer than your training data/);
  });

  it('gives the model one post and reads past the point where Jev is cut off', () => {
    const { user } = judgePrompt({ channel: 'Bakers', text: `${'a'.repeat(1500)}END` }, brief);
    expect(JSON.parse(user)).toEqual({ id: 'p0', channel: 'Bakers', text: `${'a'.repeat(1500)}END` });
  });

  it('shares the system prompt between posts, so that the provider can cache it', () => {
    expect(judgePrompt({ channel: 'A', text: 'one' }, brief).system).toBe(judgePrompt({ channel: 'B', text: 'two' }, brief).system);
  });
});

describe('judgePost', () => {
  const answer = { why: 'about ovens', relevant: true, excluded: false, signal: 2, kind: 'news' };

  it('returns the verdict and what it cost', async () => {
    chat.mockResolvedValueOnce(reply(answer));
    const res = await judgePost({ channel: 'Bakers', text: 'New oven' }, brief, { model: 'test/judge', effort: 'low' });
    expect(res).toEqual({ verdict: answer, costUsd: 0.001 });
    expect(chat.mock.calls[0]![0]).toMatchObject({ model: 'test/judge', reasoningEffort: 'low', temperature: 0 });
  });

  it('asks once more after an unusable answer, then gives up and still says what it cost', async () => {
    chat.mockResolvedValue(reply({ relevant: 'maybe' }));
    const res = await judgePost({ channel: 'Bakers', text: 'New oven' }, brief, { model: 'test/judge', effort: null });
    expect(res).toEqual({ verdict: null, costUsd: 0.002 });
    expect(chat).toHaveBeenCalledTimes(2);
  });
});

describe('the criteria in two languages', () => {
  it('knows the language of a brief', () => {
    expect(briefLanguage({ topicStatement: 'The digest is about the baking of bread and it covers ovens', coverage: [], filterRules: [] })).toBe('en');
    expect(briefLanguage({ topicStatement: 'Дайджест про выпечку хлеба', coverage: [], filterRules: [] })).toBe('ru');
  });

  it('translates a post as far as Jev reads it', async () => {
    chat.mockResolvedValueOnce({ text: ' The oven is hot. ', model: 'test/translator', usage });
    expect(await translatePost(`${'a'.repeat(1000)}`, 'test/translator')).toEqual({ text: 'The oven is hot.', costUsd: 0.001 });
    expect(chat.mock.calls[0]![0].user).toBe(`${'a'.repeat(899)}…`);
  });

  it('translates the fields Jev reads and refuses a translation that lost an item', async () => {
    const ru = { topicStatement: 'Домашний хлеб', coverage: ['Закваска', 'Печи'], filterRules: ['Отбрасывать продажу муки'] };
    chat.mockResolvedValueOnce(reply(ru));
    expect(await translateBrief(brief, 'ru', 'test/judge')).toEqual({ brief: ru, costUsd: 0.001 });
    expect(chat.mock.calls[0]![0].user).toContain('Russian');

    chat.mockResolvedValueOnce(reply({ ...ru, coverage: ['Закваска'] }));
    await expect(translateBrief(brief, 'ru', 'test/judge')).rejects.toThrow(/translation/i);
  });
});
