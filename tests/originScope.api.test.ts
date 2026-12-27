import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { combineWorld, rec, snapshotAbout, type CombineWorld } from './helpers/combineWorld.js';
import { appOf } from './helpers/appOf.js';

/** The scope check and the trial of a question on a combined selection (#162): samples of every origin. */

let w: CombineWorld;
/** The texts of the posts the check asked about. */
const asked: string[] = [];

beforeAll(async () => {
  w = await combineWorld(async () => {
    const { registerAnalyses } = await import('../src/server/analyses/routes.js');
    const { registerTrials } = await import('../src/server/questions/trialRoutes.js');
    const { registerScopeChecks } = await import('../src/server/scopeCheck/routes.js');
    const { registerCombine } = await import('../src/server/combined/routes.js');
    return appOf(registerAnalyses, registerTrials, registerScopeChecks, registerCombine);
  });
  (await import('../src/server/secrets.js')).setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
  const llm = await import('../src/server/llm.js');
  vi.mocked(llm.decide).mockImplementation(async (opts: any) => {
    asked.push(...opts.state.posts.map((p: any) => p.text));
    const answers = Object.fromEntries(opts.state.posts.map((p: any) => [`help_${p.id}`, { type: 'noul', noul: 0.9 }]));
    return { answers, model: 'typesafe/jev-1.16', usage: { inputTokens: 400, outputTokens: 10, costUsd: 0.0001 } };
  });
  // The readers of a question find nothing; a digest is written as in every test.
  const writing = vi.mocked(llm.chat).getMockImplementation()!;
  vi.mocked(llm.chat).mockImplementation(async (opts: any) =>
    String(opts.user).includes('"answerLanguage"')
      ? ({ text: '{"findings":[]}', usage: { inputTokens: 100, outputTokens: 20, costUsd: 0.0001 }, model: opts.model } as never)
      : writing(opts),
  );
});
afterAll(() => w.close());

/** Which side keeps a post is said by its channel: 1 the first alone, 2 both, 3 the second alone, 4 neither, 5 dropped by both prefilters. */
const SIZES = { '1': 30, '2': 10, '3': 10, '4': 20, '5': 2 };
const posts = Object.entries(SIZES).flatMap(([channel, n]) => Array.from({ length: n }, (_, i) => ({ channel, msgId: i + 1, text: `c${channel} post ${i + 1} about the pier` })));
const keys = (...channels: string[]) => posts.filter((p) => channels.includes(p.channel)).map((p) => `${p.channel}:${p.msgId}`);

async function combined() {
  const project = w.project();
  const collection = w.collection(project, { posts });
  const judged = { criteria: { topicStatement: rec('The pier.'), coverage: rec([]), filterRules: rec([]) } };
  const first = w.select(collection, 'fuel', { kept: keys('1', '2'), dropped: keys('5') }, { ...snapshotAbout('Fuel.'), ...judged });
  const second = w.select(collection, 'ships', { kept: keys('2', '3'), dropped: keys('5') });
  return (await w.combine(first, second, 'either')).id;
}

const channelsIn = (texts: string[]) => texts.reduce<Record<string, number>>((n, t) => ({ ...n, [t[1]!]: (n[t[1]!] ?? 0) + 1 }), {});

async function check(selectionId: string, selected: number) {
  asked.length = 0;
  const res = await w.call('POST', `/api/selections/${selectionId}/scope-checks`, { question: 'Who speaks of the pier?', columns: [], seed: 7, selected, leftOut: 5 });
  expect(res.status, res.body.error).toBeLessThan(300);
  await w.waitRun(res.body.runId);
  return { id: res.body.checkId as string, texts: [...asked] };
}

describe('the check of a question on a combined selection', () => {
  it('samples every origin in proportion, and a larger sample holds the smaller', async () => {
    const id = await combined();
    const small = await check(id, 10);
    expect(channelsIn(small.texts.filter((t) => !t.startsWith('c4')))).toEqual({ '1': 6, '2': 2, '3': 2 });
    const view = (await w.call('GET', `/api/scope-checks/${small.id}`)).body.check;
    expect(view.notSampled.total).toBe(2);
    expect(view.measurement.selected.posts).toBe(50);
    expect(view.measurement.leftOut.posts).toBe(20);
    // Of the second side alone, of the first alone and of both: a post of both counts under each.
    expect(view.origins).toEqual({ names: ['A', 'B'], selected: [8, 4], both: 2, leftOut: 5 });
    const large = await check(id, 25);
    const selected = (texts: string[]) => texts.filter((t) => !t.startsWith('c4'));
    expect(channelsIn(selected(large.texts))).toEqual({ '1': 9, '2': 3, '3': 3 });
  });

  it('is offered and estimated, while a check of criteria it doesn’t have is not', async () => {
    const id = await combined();
    const res = await w.call('POST', `/api/selections/${id}/scope-checks/estimate`, { question: 'Who?', columns: [] });
    expect(res.status, res.body.error).toBe(200);
    await w.call('POST', '/api/scope-check/settings', { automatic: true });
    const digest = await w.call('POST', `/api/selections/${id}/digests`, {});
    const run = await w.waitRun(digest.body.runId);
    expect(run.status, run.error ?? undefined).toBe('done');
    await vi.waitFor(async () => {
      const said = (await w.call('GET', `/api/digests/${run.digestId}/scope-check`)).body;
      expect(said.why).toBe('This selection was combined, so it has no criteria of its own to check.');
    });
  });

  it('draws the posts of a trial in the same proportion', async () => {
    const id = await combined();
    const res = await w.call('POST', `/api/selections/${id}/trials`, { question: 'Who?', columns: [], draw: 3 });
    expect(res.status, res.body.error).toBeLessThan(300);
    await w.waitRun(res.body.runId);
    const llm = await import('../src/server/llm.js');
    const sent = vi.mocked(llm.chat).mock.calls.map(([c]) => c.user).filter((u) => u.includes('"posts":['));
    const texts = JSON.parse(sent.at(-1)!).posts.map((p: any) => p.text) as string[];
    expect(channelsIn(texts)).toEqual({ '1': 12, '2': 4, '3': 4 });
  });

  it('says the origins of the posts a trial read, with a finding or without', async () => {
    const llm = await import('../src/server/llm.js');
    // One finding: of the first post that both sides kept.
    vi.mocked(llm.chat).mockImplementationOnce(async (opts: any) => {
      const both = JSON.parse(opts.user).posts.find((p: any) => p.text.startsWith('c2'));
      return { text: JSON.stringify({ findings: [{ post: both.post, quote: both.text, translation: both.text, values: {} }] }), usage: { inputTokens: 100, outputTokens: 20, costUsd: 0.0001 }, model: opts.model } as never;
    });
    const res = await w.call('POST', `/api/selections/${await combined()}/trials`, { question: 'Who?', columns: [], draw: 3 });
    await w.waitRun(res.body.runId);
    const { trial } = (await w.call('GET', `/api/trials/${res.body.trialId}`)).body;
    expect(trial.origins).toEqual(['A', 'B']);
    expect(trial.findings.map((f: any) => f.origins)).toEqual([[0, 1]]);
    const said: Record<string, string[]> = { '1': ['A'], '2': ['A', 'B'], '3': ['B'] };
    expect(trial.silent).toHaveLength(19);
    for (const post of trial.silent) expect(post.origins, post.text).toEqual(said[post.text[1]]);
  });
});
