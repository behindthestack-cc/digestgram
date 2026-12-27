import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { appOf } from './helpers/appOf.js';

// The sample paragraph through the HTTP API, with the gateway and Telegram mocked (spec #38, #55).
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-sample-'));
const real = fs.readFileSync(path.join(process.cwd(), 'config', 'config.yaml'), 'utf8');
process.env.CONFIG_PATH = path.join(tmp, 'config.yaml');
fs.writeFileSync(
  process.env.CONFIG_PATH,
  real
    .replace('./data/digestgram.sqlite', path.join(tmp, 'test.sqlite'))
    .replace('./data/telegram.session', path.join(tmp, 'telegram.session')),
);

const chatMock = vi.fn();
vi.mock('../src/server/llm.js', async (orig) => ({ ...(await orig<typeof import('../src/server/llm.js')>()), chat: chatMock }));

const tgState = { authorized: true };
const resolveChannel = vi.fn(async (handle: string) => ({
  tgId: `id-${handle}`,
  username: handle,
  title: `Title ${handle}`,
  participants: 1000,
  verified: false,
  about: null,
  entity: { handle },
}));
const topics: Record<string, string> = {
  'a-top': 'parliament approved new income tax brackets for households after a long debate',
  'a-mid': 'customs officers seized a shipment of counterfeit electronics at the northern port',
  'a-low': 'the central bank held its benchmark interest rate steady for the third meeting',
  'b-top': 'engineers finished repairs on the main bridge ahead of the planned schedule',
  'b-mid': 'regional hospitals reported fewer seasonal infections than in previous winters',
  'b-low': 'a local football club announced the signing of two new midfield players',
};
const body = (label: string) => `${label}: ${topics[label]}`;
const postsBySeed: Record<string, { text: string; views: number }[]> = {};
const fetchPosts = vi.fn(async (ch: { username: string }, _o: unknown) =>
  (postsBySeed[ch.username] ?? []).map((p, i) => ({
    channelTgId: `id-${ch.username}`, msgId: i + 1, date: 1_700_000_000 + i, text: p.text, views: p.views,
    forwards: 0, isForward: false, hasMedia: false, links: [],
  })),
);
vi.mock('../src/server/telegram.js', () => ({
  status: async () => ({ hasCredentials: true, authorized: tgState.authorized, user: null, pendingAuth: false }),
  resolveChannel,
  fetchPosts,
}));

const { registerPlanner } = await import('../src/server/api/planner.js');
const { registerProjects } = await import('../src/server/api/projects.js');
const { getConfig, loadConfig } = await import('../src/server/config.js');

const seeds = [
  { tgId: 'id-alpha', username: 'alpha', title: 'Alpha', participants: 10 },
  { tgId: 'id-beta', username: 'beta', title: 'Beta', participants: 20 },
];
const brief = {
  description: 'SECRET-DESCRIPTION about budgets',
  answers: [{ questionId: 'q', question: 'Q?', answer: 'SECRET-ANSWER' }],
  keywords: ['SECRET-KEYWORD'],
  topicStatement: 'Budget news from the ministry.',
  coverage: ['Taxes', 'Spending'],
  sections: ['Taxes', 'Spending', 'Outlook'],
  filterRules: ['Drop posts that SECRET-RULE'],
  sourceNote: 'The channels are state outlets.',
};
const writerReply = (paragraph: string, cost = 0.02) => ({
  text: JSON.stringify({ paragraph }),
  model: 'writer-m',
  usage: { inputTokens: 10, outputTokens: 5, costUsd: cost },
});
const proofReply = (paragraph: string, cost = 0.001) => ({
  text: JSON.stringify({ title: '', subtitle: '', summary: '', themes: [], sections: [{ id: 'sample', heading: '', blocks: [{ type: 'paragraph', text: paragraph }] }], notable: [] }),
  model: 'proof-m',
  usage: { inputTokens: 10, outputTokens: 5, costUsd: cost },
});

describe('POST /api/planner/sample', () => {
  let app: FastifyInstance;
  const post = async (payload: Record<string, unknown> = {}) =>
    app.inject({ method: 'POST', url: '/api/planner/sample', payload: { brief, seeds, language: 'en', reasoningEffort: 'medium', ...payload } });

  beforeAll(async () => {
    loadConfig();
    app = appOf(registerPlanner, registerProjects);
    await app.ready();
  });
  afterAll(() => app.close());
  beforeEach(() => {
    chatMock.mockReset();
    resolveChannel.mockClear();
    fetchPosts.mockClear();
    tgState.authorized = true;
    getConfig().llm.proofread = true;
    for (const k of Object.keys(postsBySeed)) delete postsBySeed[k];
    postsBySeed.alpha = [
      { text: body('a-low'), views: 10 },
      { text: body('a-top'), views: 500 },
      { text: body('a-mid'), views: 300 },
      { text: 'short', views: 9999 },
    ];
    postsBySeed.beta = [
      { text: body('b-top'), views: 100 },
      { text: body('b-mid'), views: 90 },
      { text: body('b-low'), views: 5 },
    ];
  });

  it('returns the proofread paragraph, the summed cost of both calls and the posts used', async () => {
    chatMock.mockResolvedValueOnce(writerReply('Teh budget rose.')).mockResolvedValueOnce(proofReply('The budget rose.'));
    const res = await post();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ paragraph: 'The budget rose.', postsUsed: 5 });
    expect(res.json().costUsd).toBeCloseTo(0.021, 6);
    expect(chatMock).toHaveBeenCalledTimes(2);
  });

  it('reads the last 20 posts of each seed and picks each seed\'s most-viewed first, then by views', async () => {
    chatMock.mockResolvedValueOnce(writerReply('The budget rose today.')).mockResolvedValueOnce(proofReply('The budget rose today.'));
    await post();
    expect(fetchPosts.mock.calls.map((c) => (c[1] as { limit: number }).limit)).toEqual([20, 20]);
    const user: string = chatMock.mock.calls[0]![0].user;
    const order = ['a-top', 'b-top', 'a-mid', 'b-mid', 'a-low'].map((l) => user.indexOf(`${l}:`));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((x, y) => x - y)); // in the expected order
    expect(user).not.toContain('b-low:'); // the sixth
    expect(user).not.toContain('short'); // dropped by the prefilter, despite its views
  });

  it('sends the writer system prompt and only the brief fields the writer sees, at the chosen effort', async () => {
    chatMock.mockResolvedValueOnce(writerReply('The budget rose today.')).mockResolvedValueOnce(proofReply('The budget rose today.'));
    await post({ language: 'de', reasoningEffort: 'high' });
    const req = chatMock.mock.calls[0]![0];
    expect(req.system).toContain('Schreibe');
    expect(req.system).toMatch(/one paragraph/i);
    expect(req.reasoningEffort).toBe('high');
    expect(req.model).toBe(getConfig().llm.writerModel);
    expect(req.user).toContain('Budget news from the ministry.');
    expect(req.user).toContain('Taxes');
    expect(req.user).toContain('The channels are state outlets.');
    const all = `${req.system}\n${req.user}`;
    for (const secret of ['SECRET-DESCRIPTION', 'SECRET-ANSWER', 'SECRET-KEYWORD', 'SECRET-RULE']) expect(all).not.toContain(secret);
    // The proofreader thinks no harder than low (#130).
    expect(chatMock.mock.calls[1]![0].reasoningEffort).toBe('low');
  });

  it('leaves the digest-only rules out of the sample prompt', async () => {
    chatMock.mockResolvedValueOnce(writerReply('The budget rose today.')).mockResolvedValueOnce(proofReply('The budget rose today.'));
    await post();
    const system: string = chatMock.mock.calls[0]![0].system;
    expect(system).not.toContain('Cover the 5-7');
    expect(system).not.toContain('length budget');
    expect(system).toMatch(/exactly one paragraph/);
  });

  it('skips the proofreading pass when llm.proofread is off', async () => {
    getConfig().llm.proofread = false;
    chatMock.mockResolvedValueOnce(writerReply('Teh budget rose.'));
    const res = await post();
    expect(res.json()).toMatchObject({ paragraph: 'Teh budget rose.' });
    expect(res.json().costUsd).toBeCloseTo(0.02, 6);
    expect(chatMock).toHaveBeenCalledTimes(1);
  });

  it('keeps the original paragraph when proofreading fails or changes a number', async () => {
    chatMock.mockResolvedValueOnce(writerReply('Budget rose 5 percent.')).mockResolvedValueOnce(proofReply('Budget rose 6 percent.'));
    expect((await post()).json().paragraph).toBe('Budget rose 5 percent.');
    chatMock.mockReset();
    chatMock.mockResolvedValueOnce(writerReply('Budget rose.')).mockRejectedValueOnce(new Error('down'));
    const res = await post();
    expect(res.statusCode).toBe(200);
    expect(res.json().paragraph).toBe('Budget rose.');
  });

  it('counts the cost of a failed proofreading call when its usage is known', async () => {
    chatMock
      .mockResolvedValueOnce(writerReply('Budget rose today.'))
      .mockResolvedValueOnce({ text: 'not json at all', model: 'proof-m', usage: { inputTokens: 1, outputTokens: 1, costUsd: 0.004 } });
    const res = await post();
    expect(res.statusCode).toBe(200);
    expect(res.json().paragraph).toBe('Budget rose today.');
    expect(res.json().costUsd).toBeCloseTo(0.024, 6);
  });

  it('repairs a writer reply that is not valid JSON, and sums both calls', async () => {
    getConfig().llm.proofread = false;
    chatMock
      .mockResolvedValueOnce({ text: 'Sure! Here you go', model: 'writer-m', usage: { inputTokens: 1, outputTokens: 1, costUsd: 0.01 } })
      .mockResolvedValueOnce(writerReply('Budget rose today.', 0.02));
    const res = await post();
    expect(res.statusCode).toBe(200);
    expect(res.json().paragraph).toBe('Budget rose today.');
    expect(res.json().costUsd).toBeCloseTo(0.03, 6);
    expect(chatMock.mock.calls[1]![0].user).toMatch(/rejected/);
  });

  it('answers with the planner error shape when the reply is still bad after the repair', async () => {
    const bad = { text: 'nope', model: 'writer-m', usage: { inputTokens: 1, outputTokens: 1, costUsd: 0.01 } };
    chatMock.mockResolvedValueOnce(bad).mockResolvedValueOnce(bad);
    const res = await post();
    expect(res.statusCode).toBe(502);
    expect(res.json().error).toMatch(/sample paragraph/);
    expect(res.json().costUsd).toBeCloseTo(0.02, 6); // both answers were paid for
    expect(chatMock).toHaveBeenCalledTimes(2);
  });

  it('counts attempts that came back empty, from the proofreader and from the writer (#63)', async () => {
    const paid = (costUsd: number) => Object.assign(new Error('empty response'), { usage: { inputTokens: 1, outputTokens: 1, costUsd } });
    chatMock.mockResolvedValueOnce(writerReply('Budget rose today.', 0.02)).mockRejectedValueOnce(paid(0.005));
    expect((await post()).json().costUsd).toBeCloseTo(0.025, 6);
    chatMock.mockRejectedValueOnce(paid(0.24));
    const res = await post();
    expect(res.statusCode).toBe(502);
    expect(res.json().costUsd).toBeCloseTo(0.24, 6);
  });

  it('is skipped with a note when Telegram is not connected', async () => {
    tgState.authorized = false;
    const res = await post();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ paragraph: '', costUsd: 0, postsUsed: 0 });
    expect(res.json().note).toMatch(/Telegram is not connected/);
    expect(chatMock).not.toHaveBeenCalled();
  });

  it('is skipped with a note when the seeds have no posts', async () => {
    for (const k of Object.keys(postsBySeed)) postsBySeed[k] = [];
    const res = await post();
    expect(res.json()).toMatchObject({ paragraph: '', costUsd: 0, postsUsed: 0 });
    expect(res.json().note).toMatch(/no posts/i);
    expect(chatMock).not.toHaveBeenCalled();
  });

  it('stores nothing', async () => {
    chatMock.mockResolvedValueOnce(writerReply('The budget rose today.')).mockResolvedValueOnce(proofReply('The budget rose today.'));
    await post();
    expect((await app.inject({ method: 'GET', url: '/api/projects' })).json().projects).toEqual([]);
  });

  it('rejects an invalid request', async () => {
    expect((await post({ seeds: [] })).statusCode).toBe(400);
  });
});

describe('a sample paragraph whose answer is cut off (#99)', () => {
  it('says that the answer was too long and which setting to raise', async () => {
    getConfig().llm.proofread = false;
    postsBySeed.alpha = [{ text: body('a-top'), views: 500 }];
    chatMock.mockReset();
    chatMock.mockResolvedValue({ ...writerReply('x'), text: '{"parag', cutOff: { maxTokens: 32000 } });
    const app = appOf(registerPlanner, registerProjects);
    const res = await app.inject({ method: 'POST', url: '/api/planner/sample', payload: { brief, seeds, language: 'en' } });
    expect(res.json().error).toMatch(/longer than the limit of 32,000 tokens.*llm\.writerMaxTokens/s);
    await app.close();
  });
});
