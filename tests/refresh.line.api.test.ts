import { describe, expect, it, vi } from 'vitest';
import { app, asks, call, llm, madeOf, refresh } from './helpers/refreshApp.js';
import { parseCsv } from './helpers/parseCsv.js';
import { unzip } from './helpers/unzip.js';
import { analysis, ask, ended, findings, forget, job, jev, lineOf, message, portProject, readers, remove, report, rows, telegram, walk } from './helpers/refreshWorld.js';
import type { CollectionLine } from '../src/shared/refresh.js';
import type { CollectionSummary } from '../src/shared/collections.js';
import { appOf, noCheck } from './helpers/appOf.js';

asks(async () => {
  const { registerProjects } = await import('../src/server/api/projects.js');
  const { registerStartRun } = await import('../src/server/api/startRun.js');
  const { registerNewSelection } = await import('../src/server/api/newSelection.js');
  const { registerQuestions } = await import('../src/server/questions/routes.js');
  const { registerFindings } = await import('../src/server/questions/findingRoutes.js');
  const { registerExport } = await import('../src/server/export/routes.js');
  const { registerCollections } = await import('../src/server/api/collections.js');
  const { registerDeletion } = await import('../src/server/api/deletion.js');
  const { registerRefresh } = await import('../src/server/refresh/routes.js');
  return appOf(registerProjects, registerStartRun, registerNewSelection, registerQuestions(noCheck), registerFindings, registerExport, registerCollections, registerDeletion, registerRefresh);
});

/** The line of refreshes, and what is known along it (#161). */

const line = async (id: string) => (await call<CollectionLine>('GET', `/api/collections/${id}/line`)).body;
const alpha = () => telegram.channels[0]!;
const selectionsOf = (id: string) => rows<{ id: string; name: string | null }>('SELECT id, name FROM selections WHERE collection_id = ? ORDER BY rowid', id);

describe('a line of refreshes', () => {
  it('ties each collection, selection and analysis to the one it repeats', async () => {
    const w = await walk();
    const own = await job<{ selectionId: string }>(`/api/selections/${w.selectionId}/selections`, { criteria: { coverage: ['the gate'] }, name: 'Gate' });
    const asked = await ask(own.selectionId);

    const view = await refresh(w.collectionId);

    expect(view.state, JSON.stringify(view.steps)).toBe('done');
    const [first, second] = selectionsOf(madeOf(view, 'collection'));
    expect(lineOf('collection', madeOf(view, 'collection'))).toBe(w.collectionId);
    expect(lineOf('selection', first!.id)).toBe(w.selectionId);
    expect(second!.name).toBe('Gate');
    expect(lineOf('selection', second!.id)).toBe(own.selectionId);
    expect(lineOf('analysis', madeOf(view, 'analysis'))).toBe(asked);
  });

  it('holds when one in between is deleted, with what was answered and taken over', async () => {
    const w = await walk();
    const original = await ask(w.selectionId);
    const second = await refresh(w.collectionId);
    const [middle, middleAnalysis] = [madeOf(second, 'collection'), madeOf(second, 'analysis')];
    alpha().posts[1]!.text = report(9);
    const third = await refresh(middle);
    await remove('collections', middle);

    const last = madeOf(third, 'collection');
    expect((await line(last)).of).toMatchObject({ id: middle, there: false, nearest: w.collectionId });
    expect((await line(w.collectionId)).next).toEqual([last]);
    const { collections } = (await call<{ collections: CollectionSummary[] }>('GET', `/api/projects/${w.projectId}/collections`)).body;
    expect(collections.find((c) => c.id === last)!.refreshOf).toBe(w.collectionId);
    // What was read for the first analysis says so, though the one it was copied from is gone.
    expect(rows('SELECT DISTINCT from_analysis_id AS id FROM taken_over_posts WHERE analysis_id = ?', madeOf(third, 'analysis'))).toEqual([{ id: original }]);
    expect(rows('SELECT 1 FROM analyses WHERE id = ?', middleAnalysis)).toEqual([]);

    // Edited back: Jev answered this text for the first collection.
    alpha().posts[1]!.text = report(2);
    forget();
    const fourth = await refresh(last);
    expect(fourth.state, JSON.stringify(fourth.steps)).toBe('done');
    expect(jev.texts).toEqual([]);
  });

  it('reads a post again that was edited, moved to another number or is new, and nothing else', async () => {
    const w = await walk();
    const before = await ask(w.selectionId);
    const posts = alpha().posts;
    posts[0]!.text = report(9);
    posts.splice(4, 1, message(9, report(5), 0.5), message(10, report(10), 0.2));
    forget();

    const view = await refresh(w.collectionId);

    expect(view.state, JSON.stringify(view.steps)).toBe('done');
    expect([...readers.texts].sort()).toEqual([report(9), report(10), report(5)].sort());
    expect([...jev.texts].sort()).toEqual([report(9), report(10), report(5)].sort());
    const after = await analysis(madeOf(view, 'analysis'));
    expect(after).toMatchObject({ posts: 9, postsRead: 9, takenOver: [{ posts: 6 }] });
    // Findings are numbered as they stand, whichever reader noted them.
    expect((await findings(madeOf(view, 'analysis'))).map((f) => f.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(await findings(before)).toHaveLength(8);
    // Built again from what is stored, the request to the reader is the one that was sent.
    const { rebuildRequests } = await import('../src/server/questions/rebuild.js');
    const sent = vi.mocked(llm.chat).mock.calls.filter(([o]) => o.model === 'test/reader').at(-1)![0];
    expect(rebuildRequests(madeOf(view, 'analysis')).map((r) => r.user)).toEqual([sent.user]);
  });

  it('reads once what two analyses of the same question need', async () => {
    const w = await walk();
    const first = await ask(w.selectionId);
    await ended((await call<{ runId: string }>('POST', `/api/analyses/${first}/rewrite`, {})).body.runId);
    alpha().posts.push(message(9, report(11), 0.1));
    forget();

    const view = await refresh(w.collectionId);

    expect(view.state, JSON.stringify(view.steps)).toBe('done');
    expect(view.steps.filter((s) => s.kind === 'question')).toHaveLength(2);
    expect(readers.texts).toEqual([report(11)]);
    for (const s of view.steps.filter((x) => x.kind === 'question')) expect(await findings(s.result!.id)).toHaveLength(9);
  });

  it('keeps a topic of its own for the walk apart from the criteria', async () => {
    const projectId = await portProject();
    const patched = await app.inject({ method: 'PATCH', url: `/api/projects/${projectId}`, payload: { walkTopic: { topicStatement: 'everything about ports', coverage: ['ports'] } } });
    expect(patched.statusCode, patched.body).toBe(200);
    const w = await walk(projectId);
    const old = selectionsOf(w.collectionId).map((s) => s.id);
    expect(old).toHaveLength(2);

    const view = await refresh(w.collectionId);

    expect(view.state, JSON.stringify(view.steps)).toBe('done');
    const made = selectionsOf(madeOf(view, 'collection')).map((s) => s.id);
    expect(made.map((id) => lineOf('selection', id))).toEqual(old);
    const topicOf = (id: string) => JSON.parse(rows<{ snapshot: string }>('SELECT snapshot FROM selections WHERE id = ?', id)[0]!.snapshot).criteria.topicStatement.recorded as string;
    expect(made.map(topicOf)).toEqual(['everything about ports', 'harbour life']);
    expect(jev.texts.length, 'the walk and the criteria were each asked once').toBe(16);
  });

  it('is told in every file of an export that holds findings', async () => {
    const w = await walk();
    const original = await ask(w.selectionId);
    alpha().posts.push(message(9, report(9), 0.1));
    const view = await refresh(w.collectionId);
    const files = async (id: string) => unzip((await app.inject({ method: 'GET', url: `/api/analyses/${id}/export` })).rawPayload);

    const after = await files(madeOf(view, 'analysis'));
    const day = (await analysis(original)).createdAt.slice(0, 10);
    const sentence = `The findings of 8 posts were taken over from the collection of ${day}, read on ${day}`;
    for (const name of ['answer.md', 'answer.html', 'method.md']) expect(after[name]!.split(sentence), name).toHaveLength(2);
    const [header, ...table] = parseCsv(after['findings.csv']!);
    expect(header!.slice(-2)).toEqual(['taken over from', 'read on (UTC)']);
    expect(table.map((row) => row.at(-2)).sort()).toEqual(['', ...Array.from({ length: 8 }, () => `the collection of ${day}`)]);

    const before = await files(original);
    expect(before['findings.csv']).not.toContain('taken over');
    expect(before['method.md']).not.toContain('taken over');
  });
});
