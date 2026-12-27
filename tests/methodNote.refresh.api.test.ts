import { describe, expect, it } from 'vitest';
import { app, asks, madeOf, refresh } from './helpers/refreshApp.js';
import { ask, job, remove, rows, walk } from './helpers/refreshWorld.js';
import { unzip } from './helpers/unzip.js';
import { appOf, noCheck } from './helpers/appOf.js';

asks(async () => {
  const { registerProjects } = await import('../src/server/api/projects.js');
  const { registerStartRun } = await import('../src/server/api/startRun.js');
  const { registerQuestions } = await import('../src/server/questions/routes.js');
  const { registerExport } = await import('../src/server/export/routes.js');
  const { registerCombine } = await import('../src/server/combined/routes.js');
  const { registerMerge } = await import('../src/server/combine/routes.js');
  const { registerDeletion } = await import('../src/server/api/deletion.js');
  const { registerRefresh } = await import('../src/server/refresh/routes.js');
  return appOf(registerProjects, registerStartRun, registerQuestions(noCheck), registerExport, registerCombine, registerMerge, registerDeletion, registerRefresh);
});

/** What the method note of an export says of a refreshed collection (#165). */

const methodOf = async (analysisId: string) => {
  const res = await app.inject({ method: 'GET', url: `/api/analyses/${analysisId}/export` });
  expect(res.statusCode, res.body).toBe(200);
  return unzip(res.rawPayload)['method.md']!;
};

describe('the method note of a refreshed collection', () => {
  it('says what it is the refresh of, and claims no walk where the same channels were read again', async () => {
    const first = await walk();
    const before = await ask(first.selectionId);
    const original = await methodOf(before);
    expect(original).toContain('The walk began at the seed channels');
    expect(original).not.toContain('Refresh of');

    const walked = await refresh(first.collectionId);
    const anew = await methodOf(madeOf(walked, 'analysis'));
    expect(anew).toContain('The walk began at the seed channels');
    expect(anew).toMatch(/Refresh of: the collection of \d{4}-\d\d-\d\d \d\d:\d\d UTC/);

    const same = await refresh(first.collectionId, { channels: 'same' });
    const read = await methodOf(madeOf(same, 'analysis'));
    expect(read).not.toContain('The walk began');
    expect(read).not.toContain('The collection and its walk');
    expect(read).toContain('No walk: it read the same channels as the collection it is a refresh of. Their depth and how they were found are those of that collection’s walk.');
  });

  it('keeps the name of a deleted original and says that it was deleted', async () => {
    const first = await walk();
    await ask(first.selectionId);
    rows("UPDATE collections SET name = 'Spring' WHERE id = ? RETURNING id", first.collectionId);
    const analysisId = madeOf(await refresh(first.collectionId), 'analysis');
    expect(await methodOf(analysisId)).toMatch(/Refresh of: the collection “\u2068Spring\u2069” of \d{4}-\d\d-\d\d \d\d:\d\d UTC\n/);
    await remove('collections', first.collectionId);
    expect(await methodOf(analysisId)).toMatch(/Refresh of: the collection “\u2068Spring\u2069” of \d{4}-\d\d-\d\d \d\d:\d\d UTC, which was deleted\n/);
  });

  it('says it of a merged collection too', async () => {
    const one = await walk();
    const two = await walk(one.projectId);
    const merged = (await job(`/api/projects/${one.projectId}/merge`, { collections: [{ id: one.collectionId, name: 'Spring' }, { id: two.collectionId, name: 'Summer' }] })).run.collectionId!;
    const combineAll = async (first: string, second: string) =>
      (await job('/api/combine', { first, second, operation: 'either', names: ['Spring', 'Summer'] })).run.selectionId!;
    expect(await methodOf(await ask(await combineAll(one.selectionId, two.selectionId)))).not.toContain('Refresh of');

    await refresh(merged);
    const again = rows<{ selection_id: string }>("SELECT selection_id FROM runs WHERE kind = 'walk' ORDER BY rowid DESC LIMIT 2").map((r) => r.selection_id);
    const note = await methodOf(await ask(await combineAll(again[1]!, again[0]!)));
    expect(note).toContain('The collection, merged from others');
    expect(note).toMatch(/Refresh of: the collection of \d{4}-\d\d-\d\d \d\d:\d\d UTC/);
  });
});
