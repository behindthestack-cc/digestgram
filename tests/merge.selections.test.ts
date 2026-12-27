import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { channel, loadPipeline, setWorld, waitForRun, type Pipeline, type World } from './fixtures/bubble.js';
import { appOf } from './helpers/appOf.js';

/** Selections of a merged collection (#159): the first one starts from a part's settings, and nothing judged is paid for twice. */
process.env.OPENROUTER_API_KEY = 'sk-or-invented-test-key-000000000000';

// Different enough that the prefilter takes none for a repost of another.
const post = (text: string) => ({ text, views: 100 });
const TEXTS = {
  alpha1: 'Alpha one. The harbour council voted to widen the northern quay before spring.',
  alpha2: 'Alpha two. Fishermen report unusually large catches of herring near the breakwater.',
  alpha3: 'Alpha three. A new ferry line to the islands starts selling tickets on Monday.',
  beta1: 'Beta one. Customs officers seized undeclared timber at the eastern container terminal.',
  beta2: 'Beta two. The lighthouse keeper retired after forty years of service to shipping.',
  both1: 'Shared one. Dredging contractors presented their estimates for the silted channel.',
  both2: 'Shared two. Mayor announces funding for repairs to the old stone warehouses.',
};
const world: World = {
  channels: { alpha: channel('1', 'alpha', 'Alpha'), beta: channel('2', 'beta', 'Beta'), both: channel('3', 'both', 'Both') },
  similar: {},
  posts: {
    alpha: [post(TEXTS.alpha1), post(TEXTS.alpha2), post(TEXTS.alpha3)],
    beta: [post(TEXTS.beta1), post(TEXTS.beta2)],
    both: [post(TEXTS.both1), post(TEXTS.both2)],
  },
};

let db: Pipeline['db'];
let startRun: Pipeline['startRun'];
let llm: Pipeline['llm'];
let app: FastifyInstance;
let originBlocks: typeof import('../src/server/export/note.js').originBlocks;

beforeAll(async () => {
  ({ db, startRun, llm } = await loadPipeline());
  ({ originBlocks } = await import('../src/server/export/note.js'));
  const { registerNewSelection } = await import('../src/server/api/newSelection.js');
  const { registerSelections } = await import('../src/server/selections/routes.js');
  const { registerMerge } = await import('../src/server/combine/routes.js');
  const { registerDeletion } = await import('../src/server/api/deletion.js');
  app = appOf(registerNewSelection, registerSelections, registerMerge, registerDeletion);
});
beforeEach(() => {
  setWorld(world);
  vi.mocked(llm.decide).mockClear();
});

const call = async <T = any>(method: 'GET' | 'POST' | 'DELETE', url: string, payload?: object) => {
  const res = await app.inject({ method, url, payload });
  return { status: res.statusCode, body: res.json() as T };
};

const seedsOf = (names: string[]) => names.map((n) => world.channels[n]!).map(({ tgId, username, title, participants }) => ({ tgId, username, title, participants }));

/** A project and the two walks of it, over the channels "alpha and both" and "beta and both". */
async function walkedTwice(changed: World = world) {
  const project = db.createProject({
    name: 'Harbour',
    brief: { description: 'd', answers: [], keywords: [], topicStatement: 'Life in the harbour', exclusions: [] },
    seeds: seedsOf(['alpha', 'both']),
    settings: { depth: 0, lookbackHours: 720, postsPerChannel: 50, maxChannelsTotal: 10, maxSimilarPerChannel: 5, language: 'en' },
  });
  setWorld(world);
  const first = await waitForRun(db, (await startRun(project.id)).runId);
  db.getDb().prepare('UPDATE projects SET seeds_json = ? WHERE id = ?').run(JSON.stringify(seedsOf(['beta', 'both'])), project.id);
  setWorld(changed);
  const second = await waitForRun(db, (await startRun(project.id)).runId);
  return { project: project.id, a: first, b: second };
}

async function merge(project: string, parts: [string, string][]) {
  const res = await call<{ runId: string }>('POST', `/api/projects/${project}/merge`, { collections: parts.map(([id, name]) => ({ id, name })) });
  return (await waitForRun(db, res.body.runId)).collectionId!;
}

const asked = () => vi.mocked(llm.decide).mock.calls.flatMap(([o]) => (o.state as { posts: { text: string }[] }).posts.map((p) => p.text.slice(0, 12)));

const preview = async (id: string, body: object = {}) => (await call('POST', `/api/collections/${id}/preview`, body)).body;
async function make(id: string, body: object = {}) {
  const p = (await preview(id, body)).preview;
  const res = await call('POST', `/api/collections/${id}/selections`, { ...p.settings, ...body, shownPosts: p.ask?.posts ?? 0 });
  expect(res.status, JSON.stringify(res.body)).toBe(202);
  await waitForRun(db, res.body.runId);
  return (await call<{ selection: any }>('GET', `/api/selections/${res.body.selectionId}`)).body.selection;
}

async function remove(kind: 'collections' | 'selections', id: string) {
  const { token } = (await call(`GET`, `/api/${kind}/${id}/deletion`)).body;
  expect((await call('DELETE', `/api/${kind}/${id}`, { token })).status).toBe(200);
}

describe('the first selection of a merged collection', () => {
  it('asks Jev nothing where both originals judged the same criteria, and keeps what they kept', async () => {
    const { project, a, b } = await walkedTwice();
    const merged = await merge(project, [[a.collectionId!, 'east'], [b.collectionId!, 'west']]);
    vi.mocked(llm.decide).mockClear();
    const { preview: p } = await preview(merged);
    expect(p.template.from).toBe(a.selectionId);
    expect([p.ask.posts, p.ask.reused]).toEqual([0, 7]);
    expect(p.posts).toMatchObject({ total: 7, kept: 7 });
    const selection = await make(merged);
    expect(asked()).toEqual([]);
    expect(selection.stages).toMatchObject({ read: 7, kept: 7 });
    expect(selection.collection.mergedOf).toEqual(['east', 'west']);
    expect(selection.snapshot.startedFrom.recorded).toBe(a.selectionId);
    // That one filtered other posts, so the pages offer no comparison of the two.
    expect(selection.startedElsewhere).toBe(true);

    // A file exported from it says what the collection was made from, and nothing of a walk that wasn't.
    const note = JSON.stringify(originBlocks(selection.id));
    expect(note).toContain('merged from others');
    expect(note).toContain('east');
    expect(note).not.toContain('The walk began');
  });

  it('asks only about posts that neither judged', async () => {
    const { project, a, b } = await walkedTwice();
    const merged = await merge(project, [[a.collectionId!, 'east'], [b.collectionId!, 'west']]);
    // Jev gave no answer for one post of the first walk, which the second didn't read.
    const d = db.getDb();
    d.prepare(
      `UPDATE selection_posts SET jev_json = json_set(jev_json, '$.reason', 'jev_error') WHERE selection_id = ?
       AND post_id IN (SELECT id FROM collection_posts WHERE text LIKE 'Alpha two%')`,
    ).run(a.selectionId!);
    vi.mocked(llm.decide).mockClear();
    const { preview: p } = await preview(merged);
    expect(p.ask.posts).toBe(1);
    await make(merged);
    expect(asked()).toEqual(['Alpha two. F']);
  });

  it('takes no answer to another text, and takes one for a channel with another title', async () => {
    const renamed: World = {
      ...world,
      channels: { ...world.channels, both: channel('3', 'both', 'Both, renamed') },
      posts: { ...world.posts, both: [post(`${TEXTS.both1} Corrected: two bids.`), post(TEXTS.both2)] },
    };
    const { project, a, b } = await walkedTwice(renamed);
    const merged = await merge(project, [[a.collectionId!, 'east'], [b.collectionId!, 'west']]);
    const { preview: p } = await preview(merged);
    // The later text is judged by the second walk.
    expect(p.ask.posts).toBe(0);
    await remove('selections', b.selectionId!);
    const later = (await preview(merged)).preview;
    // Without it, only the first walk's answers are left: not for the corrected text, and for "Shared two" still.
    expect(later.ask.posts).toBe(3);
  });

  it('can start from another part’s selection, and from the project’s criteria when none is left', async () => {
    const { project, a, b } = await walkedTwice();
    const merged = await merge(project, [[a.collectionId!, 'east'], [b.collectionId!, 'west']]);
    const first = (await preview(merged)).preview;
    expect(first.template.choices.map((c: any) => [c.selectionId, c.part])).toEqual([[a.selectionId, 'east'], [b.selectionId, 'west']]);
    expect((await preview(merged, { from: b.selectionId })).preview.template.from).toBe(b.selectionId);
    expect((await call('POST', `/api/collections/${merged}/preview`, { from: 'sel_nope' })).status).toBe(400);
    await remove('selections', a.selectionId!);
    await remove('selections', b.selectionId!);
    const none = (await preview(merged)).preview;
    expect([none.template.from, none.template.choices]).toEqual([null, []]);
    expect(none.settings.criteria.topicStatement).toBe('Life in the harbour');
    // Nothing is left to use again.
    expect(none.ask.posts).toBe(7);
    vi.mocked(llm.decide).mockClear();
    const selection = await make(merged);
    expect(selection.snapshot.startedFrom.recorded).toBeNull();
    expect(asked()).toHaveLength(7);
  });

  it('uses the answers of the originals also for a second selection of the merged collection, and is as before from then on', async () => {
    const { project, a, b } = await walkedTwice();
    const merged = await merge(project, [[a.collectionId!, 'east'], [b.collectionId!, 'west']]);
    const first = await make(merged);
    vi.mocked(llm.decide).mockClear();
    const res = await call('POST', `/api/selections/${first.id}/preview`, { relevanceThreshold: 0.5 });
    expect(res.body.preview.ask).toBeNull();
    // A change of the criteria asks everything; going back to the originals' question asks nothing again.
    const changed = (await call('POST', `/api/selections/${first.id}/preview`, { criteria: { topicStatement: 'Boats', coverage: [], filterRules: [] } })).body.preview;
    expect(changed.ask.posts).toBe(7);
  });

  it('says why posts are asked again where the parts didn’t record what Jev was asked', async () => {
    const { project, a, b } = await walkedTwice();
    // As a selection converted from an older version: nobody kept the text limit.
    db.getDb()
      .prepare(`UPDATE selections SET snapshot = json_set(snapshot, '$.jev.maxCharsPerPost', json('{"origin":"unknown"}')) WHERE id IN (?, ?)`)
      .run(a.selectionId!, b.selectionId!);
    const merged = await merge(project, [[a.collectionId!, 'east'], [b.collectionId!, 'west']]);
    const { preview: p } = await preview(merged);
    expect([p.ask.posts, p.ask.reused]).toEqual([7, 0]);
    expect(p.ask.why).toMatch(/didn’t record everything Jev was asked/);
  });

  it('doesn’t say that a part whose Jev was off failed to record what it was asked', async () => {
    const { project, a, b } = await walkedTwice();
    db.getDb()
      .prepare(`UPDATE selections SET snapshot = json_set(snapshot, '$.jev.enabled', json('{"origin":"recorded","recorded":false}')) WHERE id IN (?, ?)`)
      .run(a.selectionId!, b.selectionId!);
    const merged = await merge(project, [[a.collectionId!, 'east'], [b.collectionId!, 'west']]);
    const { preview: p } = await preview(merged);
    expect([p.ask.posts, p.ask.reused, p.ask.why]).toEqual([7, 0, null]);
  });

  it('is offered only for a merged collection', async () => {
    const { a } = await walkedTwice();
    expect((await call('POST', `/api/collections/${a.collectionId}/preview`, {})).status).toBe(400);
  });
});
