import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { combineWorld, keyOfPost, rec, snapshotAbout, type CombineWorld } from './helpers/combineWorld.js';
import { fakeGateway } from './helpers/fakeGateway.js';
import { unzip } from './helpers/unzip.js';
import { appOf, noCheck } from './helpers/appOf.js';

/** Combining two selections through the API: what is refused, what is recorded and what goes on working (#160). */

let w: CombineWorld;
const gateway = fakeGateway();

beforeAll(async () => {
  gateway.install();
  w = await combineWorld(async () => {
    const { registerNewSelection } = await import('../src/server/api/newSelection.js');
    const { registerAnalyses } = await import('../src/server/analyses/routes.js');
    const { registerQuestions } = await import('../src/server/questions/routes.js');
    const { registerQuestionForm } = await import('../src/server/questions/formRoutes.js');
    const { registerScopeChecks } = await import('../src/server/scopeCheck/routes.js');
    const { registerExport } = await import('../src/server/export/routes.js');
    const { registerCollections } = await import('../src/server/api/collections.js');
    const { registerSelections } = await import('../src/server/selections/routes.js');
    const { registerCompare } = await import('../src/server/selections/compareRoutes.js');
    const { registerCombine } = await import('../src/server/combined/routes.js');
    const { registerDeletion } = await import('../src/server/api/deletion.js');
    return appOf(registerNewSelection, registerAnalyses, registerQuestions(noCheck), registerQuestionForm, registerScopeChecks, registerExport, registerCollections, registerSelections, registerCompare, registerCombine, registerDeletion);
  });
});
afterAll(() => w.close());

const posts = (channel: string, ...ids: number[]) => ids.map((msgId) => ({ channel, msgId, text: `Post ${channel}/${msgId} about the harbour.` }));
const ALL = ['1:1', '1:2', '1:3', '1:4'];

/** A collection with three selections: fuel keeps 1 and 2, ships 2 and 3, prices 2. */
function three(project = w.project()) {
  const collection = w.collection(project, { posts: posts('1', 1, 2, 3, 4) });
  const fuel = w.select(collection, 'fuel', { kept: ['1:1', '1:2'] }, snapshotAbout('Fuel in the harbour.', ['fuel', 'queues'], ['Drop posts that advertise.'], 0.6));
  const ships = w.select(collection, 'ships', { kept: ['1:2', '1:3'], unanswered: ['1:4'] }, snapshotAbout('Ships that arrive.'));
  const prices = w.select(collection, 'prices', { kept: ['1:2'] }, snapshotAbout('Prices at the quay.'));
  return { project, collection, fuel, ships, prices };
}

const detail = async (id: string) => (await w.call('GET', `/api/selections/${id}`)).body.selection;

describe('what can’t be combined', () => {
  it('refuses the same twice, another project’s, one being made, an empty result and unusable names, with the reason', async () => {
    const a = three();
    const b = three();
    const running = w.db.createRun(a.project, w.db.emptyStats());
    const beingMade = w.db.selectionOfRun(running);
    for (const [first, second, reason, status] of [
      [a.fuel, a.fuel, /same selection/, 400],
      [a.fuel, b.fuel, /one project/, 400],
      [a.fuel, beingMade, /still being made/, 400],
      [a.fuel, 'none', /not found/, 404],
    ] as const) {
      for (const res of [await w.call('POST', '/api/combine/preview', { first, second }), await w.start(first, second, 'either')]) {
        expect([res.status, res.body.error]).toEqual([status, expect.stringMatching(reason)]);
      }
    }
    expect((await w.start(a.prices, a.fuel, 'first_not_second')).body.error).toMatch(/no post/);
    expect((await w.start(a.fuel, a.ships, 'either', { names: ['x', 'X'] })).body.error).toMatch(/different short name/);
    expect((await w.start(a.fuel, a.ships, 'either', { names: ['', 'X'] })).body.error).toBe('Give each selection a short name.');
    const other = three(a.project);
    expect((await w.start(a.fuel, other.fuel, 'only_first')).body.error).toMatch(/one collection/);
    expect((await w.start(a.fuel, other.fuel, 'either', { collectionNames: ['a', 'A'] })).body.error).toMatch(/each collection a different short name/);
  });
});

describe('what is seen before', () => {
  it('counts the sizes, the unanswered, the never judged and the edited, without making anything', async () => {
    const project = w.project();
    const one = w.collection(project, { posts: posts('1', 1, 2, 3) });
    const two = w.collection(project, { posts: [...posts('1', 2), { channel: '1', msgId: 3, text: 'Another text.' }, ...posts('2', 9)] });
    const a = w.select(one, 'north', { kept: ['1:1', '1:2', '1:3'] });
    const b = w.select(two, 'south', { kept: ['1:2', '2:9'], unanswered: ['1:3'] });
    const { preview } = await w.preview(a, b);
    expect(preview.sizes).toMatchObject({ either: 4, both: 1, first_not_second: 2 });
    expect(preview.overlap).toEqual({ onlyFirst: 2, both: 1, onlySecond: 1 });
    expect(preview.unanswered).toEqual([0, 1]);
    // Of the first's kept posts, the second's collection never had 1/1; of the second's, the first's never had 2/9.
    expect(preview.neverInOther).toEqual([1, 1]);
    expect(preview.unansweredInOther).toEqual([0, 1]);
    expect(preview.edited).toBe(1);
    expect(preview.merge).toMatchObject({ needed: true, held: false });
    expect(preview.sides.map((s: any) => s.shortName)).toEqual(['north', 'south']);
    expect(w.db.getDb().prepare('SELECT count(*) AS n FROM collections WHERE project_id = ?').get(project)).toEqual({ n: 2 });
  });

  it('starts a side that was combined itself with how it was made, unless the user named it (#165)', async () => {
    const a = three();
    const made = await w.combine(a.fuel, a.ships, 'either', { names: ['fuel in the northern harbour', 'ships'] });
    const shortNames = async (first: string, second: string) => (await w.preview(first, second)).preview.sides.map((s: any) => s.shortName);
    expect(await shortNames(made.id, a.prices)).toEqual(['fuel in the northern harbour or ships', 'prices']);
    const named = await w.combine(a.fuel, a.prices, 'first_not_second', { names: ['fuel', 'prices'], name: 'Fuel “without what it costs at the northern quay”' });
    expect(await shortNames(named.id, a.ships)).toEqual(['Fuel “without what it costs at the…”', 'ships']);
  });
});

describe('the groups of the compare page', () => {
  it('make exactly the posts and the number the page shows, and record the group', async () => {
    const { fuel, ships, collection } = three();
    const groups = (await w.call('GET', `/api/compare/${fuel}/${ships}`)).body.compare.groups;
    for (const [group, count] of [
      ['only_first', groups.onlyFirst],
      ['only_second', groups.onlySecond],
      ['both', groups.both],
      ['neither', groups.neither],
      ['no_answer', groups.withoutAnswer],
    ] as const) {
      const listed = (await w.call('GET', `/api/compare/${fuel}/${ships}/posts?group=${group}`)).body.posts.map(keyOfPost).sort();
      expect((await w.preview(fuel, ships)).preview.sizes[group], group).toBe(count);
      if (!count) continue;
      const made = await w.combine(fuel, ships, group);
      expect(await w.keptKeys(made.id), group).toEqual(listed);
      expect((await detail(made.id)).combination.operation, group).toBe(group);
      expect(made.collectionId).toBe(collection);
    }
  });
});

describe('a collection that was made while combining', () => {
  const runOf = async (project: string, collectionId: string) =>
    (await w.call('GET', `/api/projects/${project}/collections`)).body.collections.find((c: { id: string }) => c.id === collectionId).runId;

  it('links the run that made it, also after another combination went into it (#165)', async () => {
    const project = w.project();
    const a = w.collection(project, { posts: posts('1', 1, 2) });
    const b = w.collection(project, { posts: posts('2', 1) });
    const first = w.select(a, 'fuel', { kept: ['1:1'] });
    const second = w.select(b, 'ships', { kept: ['2:1'] });
    const made = await w.combine(first, second, 'either');
    expect(await runOf(project, made.collectionId)).toBe(made.runId);

    const again = await w.combine(second, first, 'either');
    expect(again.collectionId).toBe(made.collectionId);
    expect(await runOf(project, made.collectionId)).toBe(made.runId);
    // A combination inside one collection writes into it and made nothing: the walk stays its run.
    const walk = await runOf(project, a);
    const other = w.select(a, 'prices', { kept: ['1:2'] });
    const inside = await w.combine(first, other, 'either');
    expect(inside.collectionId).toBe(a);
    expect(await runOf(project, a)).toBe(walk);
    expect(walk).not.toBe(inside.runId);
  });
});

describe('what a combined selection records', () => {
  it('keeps both sides’ criteria, numbers and verdicts, and no criteria of its own', async () => {
    const { fuel, ships } = three();
    const made = await w.combine(fuel, ships, 'first_not_second', { names: ['fuel', 'ships'] });
    w.db.getDb().prepare("INSERT INTO comment_sets (id, selection_id, status, settings, created_at) VALUES ('of_ships', ?, 'finished', '{}', '')").run(ships);
    const s = await detail(made.id);
    expect(s.name).toBe('In “fuel”, but not “ships”');
    expect(s.costUsd).toBe(0);
    expect(s.snapshot.criteria.topicStatement).toEqual({ origin: 'unknown' });
    expect(s.combination.sides.map((x: any) => [x.shortName, x.kept, x.unanswered, x.neverHad, x.exists, x.commentSets, x.madeBy.kind])).toEqual([
      ['fuel', 2, 0, 0, true, 0, 'criteria'],
      ['ships', 2, 1, 0, true, 1, 'criteria'],
    ]);
    expect(s.combination.sides[0].madeBy.filterRules).toEqual({ origin: 'recorded', recorded: ['Drop posts that advertise.'] });
    const listed = await w.selectionPosts(made.id);
    const by = new Map(listed.map((p) => [keyOfPost(p), p]));
    expect(listed.map(keyOfPost).sort()).toEqual(ALL);
    expect(by.get('1:1').origins).toEqual(['fuel']);
    expect(by.get('1:1').sides.map((x: any) => [x.name, x.state, x.reason])).toEqual([['fuel', 'kept', null], ['ships', 'left_out', 'jev_off_topic']]);
    expect(by.get('1:4').sides.map((x: any) => x.state)).toEqual(['left_out', 'unanswered']);
    expect(by.get('1:2').origins).toBeUndefined();
  });

  it('shows no score of a side for which Jev was off, because nobody gave one', async () => {
    const collection = w.collection(w.project(), { posts: posts('1', 1, 2) });
    const off = { ...snapshotAbout('Fuel.'), jev: { ...snapshotAbout('').jev, enabled: rec(false) } };
    const all = w.select(collection, 'all', { kept: ['1:1', '1:2'] }, off);
    const some = w.select(collection, 'some', { kept: ['1:1'] });
    const made = await w.combine(all, some, 'both');
    const [post] = await w.selectionPosts(made.id, 'kept');
    expect(post.sides.map((x: any) => [x.state, x.jev])).toEqual([['kept', null], ['kept', { relevance: 0.9, signal: 0.8 }]]);
  });

  it('keeps what both sides of a combined side said, after all three are deleted', async () => {
    const { project, fuel, ships, prices } = three();
    const either = await w.combine(fuel, ships, 'either', { names: ['fuel', 'ships'] });
    const made = await w.combine(either.id, prices, 'first_not_second', { names: ['harbour', 'prices'] });
    for (const id of [fuel, ships, prices, either.id]) await w.remove('selections', id);
    const s = await detail(made.id);
    expect(s.combination.sides[0].exists).toBe(false);
    expect(s.combination.sides[0].madeBy.combination.sides.map((x: any) => x.shortName)).toEqual(['fuel', 'ships']);
    const post = (await w.selectionPosts(made.id, 'kept')).find((p) => keyOfPost(p) === '1:1');
    expect(post.sides[0]).toMatchObject({ name: 'harbour', state: 'kept' });
    expect(post.sides[0].sides.map((x: any) => [x.name, x.state])).toEqual([['fuel', 'kept'], ['ships', 'left_out']]);
    const project_ = (await w.call('GET', `/api/projects/${project}/collections`)).body;
    expect(JSON.stringify(project_)).toContain('harbour');
  });
});

describe('what goes on working with a combined selection', () => {
  const made = async () => {
    const t = three();
    const c = await w.combine(t.fuel, t.ships, 'either', { names: ['fuel', 'ships'] });
    return { ...t, id: c.id, runId: c.runId };
  };

  it('is said to stay in the dialog of a side and of its collection, and has no verdicts of Jev to lose', async () => {
    const { fuel, id } = await made();
    const side = (await w.call('GET', `/api/selections/${fuel}/deletion`)).body.list;
    expect(side.builtOn).toEqual([{ kind: 'selection', id, name: 'In “fuel” or “ships”' }]);
    expect((await w.call('GET', `/api/selections/${id}/deletion`)).body.list.combinedSelection).toBe(true);
  });

  it('isn’t offered other criteria; the check of a question is offered (#162)', async () => {
    const { id } = await made();
    for (const url of [`/api/selections/${id}/preview`, `/api/selections/${id}/selections`]) {
      expect((await w.call('POST', url, {})).body.error).toMatch(/combined from two others/);
    }
    expect((await w.call('POST', `/api/selections/${id}/scope-checks/estimate`, { question: 'Who?', columns: [] })).status).toBe(200);
  });

  it('gives a digest and a question, with the sides and their criteria said, after the originals are deleted', async () => {
    const { fuel, ships, collection, id } = await made();
    await w.remove('selections', fuel);
    await w.remove('selections', ships);
    const started = await w.call('POST', `/api/selections/${id}/digests`, {});
    expect(started.status, started.body.error).toBe(202);
    const run = await w.waitRun(started.body.runId);
    expect(run.status, run.error ?? '').toBe('done');
    const llm = await import('../src/server/llm.js');
    const writer = vi.mocked(llm.chat).mock.calls.map(([c]) => c).find((c) => c.system?.startsWith('You are the editor-in-chief'))!.user;
    for (const words of ['“fuel” or “ships”', 'Fuel in the harbour.', 'Ships that arrive.', 'Drop posts that advertise.']) expect(writer).toContain(words);
    const file = unzip((await w.app.inject({ method: 'GET', url: `/api/digests/${run.digestId}/export` })).rawPayload);
    const method = file['method.md']!;
    for (const words of ['combined', '“fuel” or “ships”', 'Fuel in the harbour.', 'Ships that arrive.', 'without an answer', '2 posts']) expect(method).toContain(words);
    expect(method).not.toMatch(/reconstructed|Taken from the project/);
    vi.mocked(llm.chat).mockClear();
    await w.call('POST', `/api/selections/${id}/column-suggestion`, { question: 'Who speaks of the pier?' });
    const asksForColumns = JSON.stringify(vi.mocked(llm.chat).mock.calls[0]);
    for (const words of ['Fuel in the harbour.', 'Ships that arrive.']) expect(asksForColumns).toContain(words);
    const estimate = await w.call('POST', `/api/selections/${id}/question-estimate`, { question: 'Who speaks of the pier?' });
    expect(estimate.status, estimate.body.error).toBe(200);
    const asked = await w.call('POST', `/api/selections/${id}/analyses`, { question: 'Who speaks of the pier?' });
    expect(asked.status, asked.body.error).toBe(202);
    await w.waitRun(asked.body.runId);
    const answer = unzip((await w.app.inject({ method: 'GET', url: `/api/analyses/${asked.body.analysisId}/export` })).rawPayload);
    for (const words of ['It was combined from two selections', '“fuel” or “ships”', 'Fuel in the harbour.', 'Ships that arrive.']) expect(answer['method.md']).toContain(words);
    expect(answer['method.md']).not.toMatch(/reconstructed|Jev was off/);
    expect((await w.call('GET', `/api/collections/${collection}`)).status).toBe(200);
  });

  it('says in its method note that the combining is finished and a side wasn’t complete (#162)', async () => {
    const project = w.project();
    const collection = w.collection(project, { posts: [{ channel: '1', msgId: 1, text: 'One.' }, { channel: '1', msgId: 2, text: 'Two.' }] });
    const first = w.select(collection, 'fuel', { kept: ['1:1'], unjudged: ['1:2'] });
    const { id } = await w.combine(first, w.select(collection, 'ships', { kept: ['1:2'] }), 'either');
    const { originBlocks } = await import('../src/server/export/note.js');
    expect(JSON.stringify(originBlocks(id))).toContain('The combining is finished, but a selection it was made of was incomplete, so posts may be missing.');
  });

  it('can’t be deleted from under a running combination', async () => {
    const t = three();
    const other = w.collection(t.project, { posts: posts('9', 1) });
    const b = w.select(other, 'other', { kept: ['9:1'] });
    const { body } = await w.start(t.fuel, b, 'either');
    const res = (await w.call('GET', `/api/selections/${t.fuel}/deletion`)).body;
    expect(res.inUse).toMatchObject({ kind: 'combine', runId: body.runId });
    expect((await w.call('GET', `/api/collections/${other}/deletion`)).body.inUse).toMatchObject({ kind: 'combine' });
    await w.waitRun(body.runId);
    expect((await w.call('GET', `/api/selections/${t.fuel}/deletion`)).body.inUse).toBeNull();
  });
});
