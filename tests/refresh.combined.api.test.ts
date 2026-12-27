import { describe, expect, it } from 'vitest';
import { asks, call, db, madeOf, refresh } from './helpers/refreshApp.js';
import { ask, ended, findings, forget, jev, job, message, preview, readers, remove, report, rows, telegram, walk } from './helpers/refreshWorld.js';
import type { CombineOperation } from '../src/shared/combine.js';
import { appOf, noCheck } from './helpers/appOf.js';

asks(async () => {
  const { registerProjects } = await import('../src/server/api/projects.js');
  const { registerStartRun } = await import('../src/server/api/startRun.js');
  const { registerNewSelection } = await import('../src/server/api/newSelection.js');
  const { registerAnalyses } = await import('../src/server/analyses/routes.js');
  const { registerQuestions } = await import('../src/server/questions/routes.js');
  const { registerCollections } = await import('../src/server/api/collections.js');
  const { registerCombine } = await import('../src/server/combined/routes.js');
  const { registerDeletion } = await import('../src/server/api/deletion.js');
  const { registerRefresh } = await import('../src/server/refresh/routes.js');
  return appOf(registerProjects, registerStartRun, registerNewSelection, registerAnalyses, registerQuestions(noCheck), registerCollections, registerCombine, registerDeletion, registerRefresh);
});

/** Combined selections (#160) in a collection that is refreshed (#161). */

const WHY = 'It was combined from other selections, so there are no criteria to apply again. Combine the refreshed ones by hand.';

async function combine(first: string, second: string, operation: CombineOperation = 'either') {
  const { run } = await job('/api/combine', { first, second, operation, names: ['A', 'B'] });
  return { selectionId: run.selectionId!, collectionId: run.collectionId! };
}

/** A walk's selection and one with other criteria, combined, with a question and a digest of the combination. */
async function combinedInOne() {
  const w = await walk();
  const { run } = await job(`/api/selections/${w.selectionId}/selections`, { criteria: { coverage: ['the gate'] }, name: 'Gate' });
  const { selectionId: combinedId } = await combine(w.selectionId, run.selectionId!);
  const questionId = await ask(combinedId);
  await job(`/api/selections/${combinedId}/digests`);
  forget();
  return { ...w, gateId: run.selectionId!, combinedId, questionId };
}

/** Selections of two walks combined, which merged the two collections. */
async function combinedOfTwo() {
  const one = await walk();
  telegram.channels[1]!.posts.push(message(4, report(9)));
  const two = await walk(one.projectId);
  const made = await combine(one.selectionId, two.selectionId);
  forget();
  return { projectId: one.projectId, one, two, ...made };
}

const selectionsOf = (collectionId: string) => rows<{ id: string; name: string | null }>('SELECT id, name FROM selections WHERE collection_id = ?', collectionId);
const TABLES = [
  'collections', 'collection_posts', 'selections', 'selection_posts', 'combined_sides', 'collection_parts', 'analyses', 'findings',
  'refreshes', 'refresh_steps', 'refresh_lines', 'taken_over_posts',
];
const nothingDangles = () => expect(rows('PRAGMA foreign_key_check')).toEqual([]);

describe('a combined selection in a refreshed collection', () => {
  it('is listed with why it can’t be repeated, and nothing is made, asked or taken over for it', async () => {
    const m = await combinedInOne();
    expect(await findings(m.questionId)).not.toEqual([]);

    // Also when a request names it and what was made from it.
    for (const choice of [{}, { ticked: [m.gateId, m.combinedId, m.questionId] }]) {
      const plan = await preview(m.collectionId, choice);
      expect(plan.selections.find((s) => s.id === m.combinedId)).toMatchObject({ why: WHY });
      expect(plan.selections.filter((s) => s.why).map((s) => s.id)).toEqual([m.combinedId]);
      expect(plan.lines.map((l) => l.kind)).toEqual(['walk', 'selection']);
    }
    const view = await refresh(m.collectionId);

    expect(view.state, JSON.stringify(view.steps)).toBe('done');
    const collectionId = madeOf(view, 'collection');
    const made = selectionsOf(collectionId);
    expect(made).toHaveLength(2);
    expect(made.filter((s) => s.name === 'Gate')).toHaveLength(1);
    expect(rows('SELECT 1 FROM refresh_lines WHERE of_id IN (?, ?)', m.combinedId, m.questionId)).toEqual([]);
    expect(rows('SELECT 1 FROM analyses a JOIN selections s ON s.id = a.selection_id WHERE s.collection_id = ?', collectionId)).toEqual([]);
    expect(readers.texts).toEqual([]);
    // Both sides' answers of then are used; that a combination kept a post is no answer of Jev.
    expect(jev.texts).toEqual([]);
    const verdicts = rows<{ jev_json: string | null }>(`SELECT jev_json FROM selection_posts WHERE selection_id IN (SELECT id FROM selections WHERE collection_id = ?)`, collectionId);
    expect(verdicts.filter((v) => v.jev_json?.includes('combined'))).toEqual([]);
  });

  it('names no two steps alike, also with one question asked of two selections and twice of one (#165)', async () => {
    const m = await combinedInOne();
    const question = { question: 'What is said about the harbour?', columns: [] };
    const first = await ask(m.gateId, question);
    await ask(m.gateId, question);
    await ask(m.gateId, { question: 'Who speaks of the gate?', columns: [] });
    const unnamed = rows<{ created_at: string }>('SELECT created_at FROM selections WHERE id = ?', m.selectionId)[0]!.created_at.slice(0, 10);
    await ask(m.selectionId, question);

    const plan = await preview(m.collectionId);
    const questions = plan.lines.filter((l) => l.kind === 'question').map((l) => l.label);
    expect(questions).toEqual([
      `Question “${question.question}” on “Selection of ${unnamed}”`,
      `Question “${question.question}” on “Gate” (1 of 2)`,
      `Question “${question.question}” on “Gate” (2 of 2)`,
      'Question “Who speaks of the gate?”',
    ]);
    const gate = plan.selections.find((s) => s.id === m.gateId)!;
    expect(gate.analyses.map((a) => a.label)).toEqual([`${question.question} (1 of 2)`, `${question.question} (2 of 2)`, 'Who speaks of the gate?']);
    // What is left out changes no name: the same step is called the same.
    const less = await preview(m.collectionId, { ticked: [m.gateId, first] });
    expect(less.lines.filter((l) => l.kind === 'question').map((l) => l.label)).toEqual([questions[1]]);
  });

  it('can be combined again by hand from the refreshed ones', async () => {
    const m = await combinedInOne();
    const view = await refresh(m.collectionId);
    const [a, b] = [m.selectionId, m.gateId].map((id) => rows<{ selection_id: string }>('SELECT selection_id FROM refresh_lines WHERE of_id = ? AND selection_id IS NOT NULL', id)[0]!.selection_id);

    const again = await combine(a!, b!);

    expect(again.collectionId).toBe(madeOf(view, 'collection'));
    expect(db.listPosts(again.selectionId, { stage: 'jev' })).toHaveLength(db.listPosts(m.combinedId, { stage: 'jev' }).length);
  });
});

describe('a collection that a combination merged', () => {
  it('is refreshed as one merged by hand', async () => {
    const m = await combinedOfTwo();
    const plan = await preview(m.collectionId);
    expect(plan.selections).toMatchObject([{ id: m.selectionId, why: WHY }]);

    const view = await refresh(m.collectionId);

    expect(view.state, JSON.stringify(view.steps)).toBe('done');
    expect(view.steps.map((s) => s.kind)).toEqual(['walk', 'walk', 'merge']);
    const collectionId = view.steps[2]!.result!.id;
    expect(db.postsInReadingOrder(collectionId)).toHaveLength(db.postsInReadingOrder(m.collectionId).length);
    expect(selectionsOf(collectionId)).toEqual([]);
    expect(rows('SELECT DISTINCT kind FROM runs WHERE project_id = ? ORDER BY kind', m.projectId)).toEqual([{ kind: 'combine' }, { kind: 'merge' }, { kind: 'walk' }]);
  });

  it('is made once when the new parts are combined while the refresh merges them', async () => {
    const m = await combinedOfTwo();
    const { mergeUnderWay } = await import('../src/server/combine/job.js');
    const { sidesOf } = await import('../src/server/combined/refuse.js');
    const { startCombine } = await import('../src/server/combined/job.js');
    let combining = '';
    const d = db.getDb();
    d.function('it_merges', () => {
      void (async () => {
        const walks = rows<{ collection_id: string; selection_id: string }>("SELECT collection_id, selection_id FROM runs WHERE kind = 'walk' ORDER BY created_at DESC, rowid DESC LIMIT 2");
        while (!mergeUnderWay(walks.map((w) => w.collection_id))) await new Promise((r) => setImmediate(r));
        const found = sidesOf(walks[0]!.selection_id, walks[1]!.selection_id);
        if (!found.ok) throw new Error(found.error);
        combining = startCombine({ sides: found.sides, operation: 'either', names: ['A', 'B'], collectionNames: ['a', 'b'] });
      })();
      return null;
    });
    d.exec("CREATE TEMP TRIGGER merging AFTER INSERT ON runs WHEN new.kind = 'merge' BEGIN SELECT it_merges(); END");
    const view = await refresh(m.collectionId);
    d.exec('DROP TRIGGER merging');

    expect(view.state, JSON.stringify(view.steps)).toBe('done');
    const run = await ended(combining);
    expect(run.status, run.error ?? '').toBe('done');
    expect(run.collectionId).toBe(view.steps[2]!.result!.id);
    // Two walks, two again, the old merge and one new.
    expect(rows('SELECT id FROM collections WHERE project_id = ?', m.projectId)).toHaveLength(6);
  });
});

describe('deleting where both were used', () => {
  it('leaves nothing of a selection, a collection and a project behind', async () => {
    const counts = () => Object.fromEntries(TABLES.map((t) => [t, rows(`SELECT 1 FROM ${t}`).length]));
    const before = counts();
    const m = await combinedInOne();
    await ask(m.selectionId);
    const view = await refresh(m.collectionId);
    const collectionId = madeOf(view, 'collection');
    const [a, b] = selectionsOf(collectionId).map((s) => s.id);
    const again = await combine(a!, b!);
    const sidesFor = (id: string) => rows('SELECT 1 FROM combined_sides WHERE selection_id = ?', id).length;
    const tookOver = () => rows('SELECT 1 FROM taken_over_posts').length;
    expect([sidesFor(m.combinedId), sidesFor(again.selectionId), tookOver()].every((n) => n > 0)).toBe(true);

    // A refreshed side of a combination, and then the combination.
    await remove('selections', a!);
    nothingDangles();
    expect(sidesFor(again.selectionId)).toBeGreaterThan(0);
    await remove('selections', again.selectionId);
    nothingDangles();
    expect(sidesFor(again.selectionId)).toBe(0);
    await remove('collections', m.collectionId);
    nothingDangles();
    expect(sidesFor(m.combinedId)).toBe(0);
    // The new one still says what it is the refresh of.
    const { body } = await call<{ collection: { refreshOf?: string } }>('GET', `/api/collections/${collectionId}`);
    expect(body.collection.refreshOf).toBe(m.collectionId);
    await remove('projects', m.projectId);
    nothingDangles();
    expect(counts()).toEqual(before);
  });
});
