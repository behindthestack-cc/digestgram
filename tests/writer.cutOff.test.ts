import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { noWaiting } from './helpers/noWaiting.js';
import { fixedChannels, fixedWindow, writerPosts } from './helpers/realProjectsOracle.js';

/** A writer's answer that reaches the output limit (#99), with the real gateway and a fake OpenRouter. */

const { writeDigest } = await import('../src/server/pipeline/writer.js');
const { UnusableAnswer } = await import('../src/server/structuredChat.js');
const { loadConfig } = await import('../src/server/config.js');

process.env.OPENROUTER_API_KEY = 'sk-or-test';

const input = {
  projectName: 'Bubble',
  topic: 'Topic',
  coverage: [],
  sections: [],
  sourceNote: '',
  language: 'en',
  ...fixedWindow,
  channels: fixedChannels,
  posts: writerPosts(['A post about markets.']),
};

const doc = {
  title: 'Markets',
  subtitle: '',
  summary: 'A quiet week on the markets.',
  themes: [],
  sections: [{ id: 'what_happened', heading: 'What happened', blocks: [{ type: 'paragraph', text: 'Rates held.' }] }],
  notable: [],
};

const whole = JSON.stringify(doc);
const half = whole.slice(0, 60);

const reply = (content: string, finish = 'stop', completion = 100) => ({
  choices: [{ finish_reason: finish, message: { content } }],
  usage: { prompt_tokens: 1000, completion_tokens: completion, cost: 0.08 },
  model: 'w/m',
});

let sent: { max_tokens?: number; messages: { role: string; content: string }[] }[];

function answers(...replies: ReturnType<typeof reply>[]) {
  sent = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: RequestInit) => {
      sent.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify(replies[Math.min(sent.length, replies.length) - 1]), { status: 200 });
    }),
  );
}

const limits = () => sent.map((s) => s.max_tokens);
const asked = () => sent.map((s) => s.messages.at(-1)!.content);
const failure = () => writeDigest(input as never).then(() => { throw new Error('it was written'); }, (e: Error & { usage: { costUsd: number } }) => e);

beforeEach(() => {
  loadConfig();
  noWaiting();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'info').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a digest whose answer is cut off', () => {
  it('is asked for again with twice the room and the same request, and written', async () => {
    answers(reply(half, 'length', 16000), reply(whole));
    const written = await writeDigest(input as never);
    expect(written.doc.title).toBe('Markets');
    expect(limits()).toEqual([16000, 32000]);
    expect(asked()[1]).toBe(asked()[0]);
    expect(written.usage.costUsd).toBeCloseTo(0.16, 10);
  });

  it('is used as it is when it is complete all the same', async () => {
    answers(reply(whole, 'length', 16000));
    await writeDigest(input as never);
    expect(sent).toHaveLength(1);
  });

  it('fails when cut off again, and says what to do and what it cost', async () => {
    answers(reply(half, 'length', 16000), reply(half, 'length', 32000));
    const err = await failure();
    expect(limits()).toEqual([16000, 32000]);
    expect(err).toBeInstanceOf(UnusableAnswer);
    expect(err.message).toContain('longer than the limit of 32,000 tokens');
    expect(err.message).toContain('even after asking again with more room');
    expect(err.message).toContain('llm.writerMaxTokens in config.yaml above 32,000 (it is 16,000 now;');
    expect(err.message).toContain('Settings → Tuning');
    expect(err.message).toContain('cost $0.16');
    expect(err.message).toContain('“Write digest”');
    expect(err.message).not.toContain('Markets');
    expect(err.usage.costUsd).toBeCloseTo(0.16, 10);
  });

  it('still gets its repair round when the longer answer is complete but wrong', async () => {
    answers(reply(half, 'length', 16000), reply('{"title":"Markets"}'), reply(whole));
    const written = await writeDigest(input as never);
    expect(written.repaired).toBe(true);
    expect(limits()).toEqual([16000, 32000, 32000]);
    expect(asked()[1]).toBe(asked()[0]);
    expect(asked()[2]).toContain('Your previous answer was rejected');
    expect(written.usage.costUsd).toBeCloseTo(0.24, 10);
  });

  it('when the answer is empty and cut off, grows the limit as before, and says the same after three', async () => {
    answers(reply('', 'length', 16000));
    const err = await failure();
    expect(limits()).toEqual([16000, 32000, 32000]);
    expect(err.message).toContain("The writer's answer was longer than the limit of 32,000 tokens");
    expect(err.message).toContain('cost $0.24');
    expect(err.usage.costUsd).toBeCloseTo(0.24, 10);
  });

  it('counts every call when a cut answer is followed by empty ones', async () => {
    answers(reply(half, 'length', 16000), reply('', 'length', 32000));
    const err = await failure();
    expect(limits()).toEqual([16000, 32000, 32000, 32000]);
    expect(err.message).toContain('cost $0.32');
    expect(err.usage.costUsd).toBeCloseTo(0.32, 10);
  });

  it('says that it asked again when an empty answer had taken the limit higher already', async () => {
    answers(reply('', 'length', 16000), reply(half, 'length', 32000));
    const err = await failure();
    expect(limits()).toEqual([16000, 32000]);
    expect(err.message).toContain('even after asking again with more room');
  });

  it('keeps the message about an empty answer that was not cut off', async () => {
    answers(reply('', 'stop', 0));
    expect((await failure()).message).toContain('empty response');
  });
});

describe('a writerMaxTokens of 32,000 or more', () => {
  it('is never asked for less, and fails at once', async () => {
    loadConfig().llm.writerMaxTokens = 40_000;
    answers(reply(half, 'length', 40000));
    const err = await failure();
    expect(limits()).toEqual([40000]);
    expect(err.message).toContain('longer than the limit of 40,000 tokens');
    expect(err.message).toContain('no more than 32,000');
    expect(err.message).toContain('above 40,000');
  });
});

describe('the other calls with the writer’s limit', () => {
  it('say in the proofreading warning that the answer was too long', async () => {
    const { proofreadDigest } = await import('../src/server/pipeline/proofread.js');
    answers(reply(half, 'length', 16000), reply(half, 'length', 32000));
    await expect(proofreadDigest(doc as never, { language: 'en' })).rejects.toThrow(
      /proofreading model's answer was longer than the limit of 32,000 tokens.*llm\.writerMaxTokens/s,
    );
    expect(limits()).toEqual([16000, 32000]);
  });
});

describe('a call without a limit of its own', () => {
  it('says in the warning about a digest reader’s part that the answer was too long', async () => {
    const { readParts } = await import('../src/server/readers/read.js');
    const { DIGEST_INSTRUCTIONS, digestTask } = await import('../src/server/pipeline/digestTask.js');
    answers(reply('{"items":[', 'length', 9000));
    const task = digestTask({
      model: 'test/reader', temperature: 0.1, reasoningEffort: null, instructions: DIGEST_INSTRUCTIONS, topicStatement: 'Markets', coverage: [], filterRules: [],
    });
    const errors: (string | null)[] = [];
    await readParts([[{ postId: 1, channelTgId: '1', msgId: 1, channel: 'Alpha', date: 1_700_000_000, text: 'A post about markets.' }]], task, 1, {
      cancelled: () => false, charge: () => {}, sentAgain: () => {}, done: (result) => errors.push(result.error),
    });
    expect({ limits: limits(), errors }).toEqual({
      limits: [16_000, 32_000],
      errors: ['The answer was longer than the limit of 32,000 tokens (thinking included).'],
    });
  });
});
