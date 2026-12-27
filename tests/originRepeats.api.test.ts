import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { combineWorld, rec, snapshotAbout, type CombineWorld } from './helpers/combineWorld.js';
import { fakeGateway } from './helpers/fakeGateway.js';
import { unzip } from './helpers/unzip.js';
import { appOf, noCheck } from './helpers/appOf.js';

/** What the prefilter's removal of repeats took from each origin of a merged collection (#162). */

let w: CombineWorld;
const gateway = fakeGateway();

beforeAll(async () => {
  gateway.install();
  w = await combineWorld(async () => {
    const { registerQuestions } = await import('../src/server/questions/routes.js');
    const { registerExport } = await import('../src/server/export/routes.js');
    const { registerSelections } = await import('../src/server/selections/routes.js');
    const { registerMerge } = await import('../src/server/combine/routes.js');
    return appOf(registerQuestions(noCheck), registerExport, registerSelections, registerMerge);
  });
});
afterAll(() => w.close());

const post = (channel: string, msgId: number, text: string) => ({ channel, msgId, text });

async function setUp() {
  const project = w.project();
  const north = w.collection(project, {
    posts: [post('1', 1, 'The harbour opens again on Monday.'), post('2', 1, 'The harbour opens again on Monday!')],
  });
  const south = w.collection(project, {
    posts: [
      post('2', 1, 'The harbour opens again on Monday!'),
      post('3', 1, 'the harbour opens again on Monday'),
      post('3', 2, 'Fuel is scarce in the north.'),
      post('3', 3, 'Fuel is scarce in the north'),
    ],
  });
  return w.merge(project, [[north, 'North'], [south, 'South']]);
}

describe('a selection of a merged collection', () => {
  let selection: string;
  beforeAll(async () => {
    const merged = await setUp();
    // 2/1 is of both, 3/1 of South alone: both repeat 1/1 of North. 3/3 repeats 3/2 of its own side.
    selection = w.select(merged, 'harbour', { kept: ['1:1', '3:2'], repeats: ['2:1', '3:1', '3:3'] });
  });

  it('says for each origin how many of its posts repeat a post that only another origin has', async () => {
    const page = (await w.call('GET', `/api/selections/${selection}/posts`)).body;
    expect(page.counts.originRepeats).toEqual({ taken: [0, 2], unknown: 0 });
  });

  it('says so whatever the list is filtered by', async () => {
    const page = (await w.call('GET', `/api/selections/${selection}/posts?origin=0&stage=kept`)).body;
    expect(page.counts.originRepeats).toEqual({ taken: [0, 2], unknown: 0 });
  });
});

describe('the analysis of a selection of a merged collection', () => {
  const WORDS = ['North: 0 of its posts were left out as repeats of a post that only another origin has.', 'South: 2 of its posts were left out'];

  it('says it on its page and in its export, beside the shares', async () => {
    (await import('../src/server/secrets.js')).setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
    const llm = await import('../src/server/llm.js');
    vi.mocked(llm.chat).mockImplementation((async (request: { model: string; user: string }) => {
      const body = JSON.parse(request.user.split('\n\nYour previous')[0]!);
      const answer = Array.isArray(body.posts)
        ? { findings: body.posts.map((p: any) => ({ post: p.post, quote: p.text, translation: p.text, values: {} })) }
        : body.sets
          ? { sets: body.sets.map((s: any) => ({ set: s.set, same: [] })) }
          : body.findings
            ? { groups: [] }
            : { sections: [{ title: '', statements: [{ text: 'All of it.', findings: body.groups.flatMap((g: any) => g.findings) }] }] };
      return { model: request.model, usage: { inputTokens: 100, outputTokens: 50, costUsd: 0.001 }, text: JSON.stringify(answer) };
    }) as never);
    const id = w.select(await setUp(), 'harbour', { kept: ['1:1', '3:2'], repeats: ['2:1', '3:1', '3:3'] });
    const asked = await w.call('POST', `/api/selections/${id}/analyses`, { question: 'What about the harbour?', scopeCheck: false });
    await w.waitRun(asked.body.runId);
    const analysisId = asked.body.analysisId as string;
    expect((await w.call('GET', `/api/analyses/${analysisId}`)).body.analysis.origins.repeats).toEqual({ taken: [0, 2], unknown: 0 });
    const file = unzip((await w.app.inject({ method: 'GET', url: `/api/analyses/${analysisId}/export` })).rawPayload);
    for (const name of ['answer.md', 'method.md']) for (const words of WORDS) expect(file[name]!.replace(/\\/g, '').replace(/[\u2068\u2069]/g, '')).toContain(words);
  });
});

describe('a near repeat', () => {
  const long = (day: string) => `The harbour authority said that the northern pier will open again on ${day} after the long repair of its cranes and gates`;

  async function select(threshold: object) {
    const project = w.project();
    const north = w.collection(project, { posts: [post('1', 1, long('Monday'))] });
    const south = w.collection(project, { posts: [post('2', 1, long('Friday'))] });
    const merged = await w.merge(project, [[north, 'North'], [south, 'South']]);
    const id = w.select(merged, 'pier', { kept: ['1:1'], repeats: ['2:1'] }, { ...snapshotAbout('Posts about the pier.'), prefilter: { ...snapshotAbout('').prefilter, ...threshold } });
    w.db.getDb().prepare(`UPDATE selection_posts SET prefilter_reason = 'near_duplicate' WHERE selection_id = ? AND prefilter = 'drop'`).run(id);
    return (await w.call('GET', `/api/selections/${id}/posts`)).body.counts.originRepeats;
  }

  it('is found by the rule the selection was made with', async () => {
    expect(await select({ nearDuplicateThreshold: rec(0.7), simhashBits: rec(64) })).toEqual({ taken: [0, 1], unknown: 0 });
  });

  it('counts as unknown where that rule isn’t recorded', async () => {
    expect(await select({})).toEqual({ taken: [0, 0], unknown: 1 });
  });
});

describe('a selection that isn’t of a merged collection', () => {
  it('says nothing of repeats', async () => {
    const project = w.project();
    const collection = w.collection(project, { posts: [post('1', 1, 'One text.')] });
    const page = (await w.call('GET', `/api/selections/${w.select(collection, 'x', { kept: ['1:1'] })}/posts`)).body;
    expect(page.counts.originRepeats).toBeUndefined();
  });
});
