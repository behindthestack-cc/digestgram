import { describe, expect, it } from 'vitest';
import { setWorld } from './fixtures/bubble.js';
import { asked, asks, call, db, madeOf, PIER, post, refresh, seen, walked, world } from './helpers/refreshApp.js';
import type { AnalysisView, FindingView } from '../src/shared/questions.js';
import { appOf, noCheck } from './helpers/appOf.js';

asks(async () => {
  const { registerProjects } = await import('../src/server/api/projects.js');
  const { registerStartRun } = await import('../src/server/api/startRun.js');
  const { registerQuestions } = await import('../src/server/questions/routes.js');
  const { registerMerge } = await import('../src/server/combine/routes.js');
  const { registerRefresh } = await import('../src/server/refresh/routes.js');
  return appOf(registerProjects, registerStartRun, registerQuestions(noCheck), registerMerge, registerRefresh);
});

/** A question on posts with origins (#162) in a merged collection that is refreshed (#161). */

const OTHER = 'The fish market moves to the eastern pier next week, the harbour master said on Tuesday.';
const NAMES = ['spring', 'summer'];

/** Two walks merged, with a question to all posts. With `late`, only the second part has a post that a new walk of the first finds too. */
async function askedOfMerged({ late = false, body = {} }: { late?: boolean; body?: object } = {}) {
  setWorld(world());
  const one = await walked();
  if (late) {
    const next = world();
    next.posts.beta = [post(PIER), post(OTHER)];
    setWorld(next);
  }
  const two = await walked(one.projectId);
  const done = async (res: { status: number; body: { runId: string } }) => {
    expect(res.status, JSON.stringify(res.body)).toBe(202);
    while (db.getRun(res.body.runId)!.status === 'running') await new Promise((r) => setTimeout(r, 25));
    return db.getRun(res.body.runId)!;
  };
  const { collectionId } = await done(
    await call<{ runId: string }>('POST', `/api/projects/${one.projectId}/merge`, { collections: [one, two].map((w, i) => ({ id: w.collectionId, name: NAMES[i] })) }),
  );
  const { selectionId } = await done(await call<{ runId: string }>('POST', `/api/collections/${collectionId}/selections`, {}));
  const analysisId = await asked(selectionId!, body);
  seen.readers = [];
  return { collectionId: collectionId!, analysisId };
}

const view = async (id: string) => (await call<{ analysis: AnalysisView }>('GET', `/api/analyses/${id}`)).body.analysis;
const findings = async (id: string) => (await call<{ findings: FindingView[] }>('GET', `/api/analyses/${id}/findings`)).body.findings;
const snapshotOf = async (id: string) => JSON.parse((await import('../src/server/db/questions.js')).analysisSnapshotJson(id));
const toldWriter = async (id: string) => JSON.parse((await import('../src/server/questions/rebuild.js')).rebuildReconcilerRequests(id).at(-1)!.user);
const notesOf = (v: Awaited<ReturnType<typeof refresh>>) => v.steps.find((s) => s.kind === 'question')!.notes.join(' ');

describe('refreshing a question on posts with origins', () => {
  it('takes the findings over where the origins are told as they were, and counts them for each origin', async () => {
    const m = await askedOfMerged();
    const again = madeOf(await refresh(m.collectionId), 'analysis');

    expect(seen.readers).toEqual([]);
    expect(await snapshotOf(again)).toMatchObject({ version: 5, origins: (await snapshotOf(m.analysisId)).origins });
    const [before, after] = [await view(m.analysisId), await view(again)];
    expect(after.takenOver).toMatchObject([{ posts: 3 }]);
    expect(after.origins).toMatchObject({ names: NAMES, asked: before.origins!.asked, read: [3, 3] });
    expect((await findings(again)).map((f) => f.origins)).toEqual((await findings(m.analysisId)).map((f) => f.origins));
    expect((await toldWriter(again)).origins).toEqual((await toldWriter(m.analysisId)).origins);
  });

  it('keeps them hidden where they were', async () => {
    const m = await askedOfMerged({ body: { hideOrigin: true } });
    const again = madeOf(await refresh(m.collectionId), 'analysis');
    expect(seen.readers).toEqual([]);
    expect((await snapshotOf(again)).origins).toMatchObject({ names: NAMES, hidden: true });
    expect(await toldWriter(again)).not.toHaveProperty('origins');
  });

  it('reads a post again whose origin is another now, and only that one', async () => {
    const m = await askedOfMerged({ late: true });
    expect((await findings(m.analysisId)).map((f) => f.origins).sort()).toEqual([[0, 1], [0, 1], [0, 1], [1]]);
    const again = madeOf(await refresh(m.collectionId), 'analysis');
    expect(seen.readers).toEqual([[OTHER]]);
    expect((await view(again)).origins).toMatchObject({ asked: [{ posts: 4 }, { posts: 4 }], read: [4, 4] });
  });

  it('takes it over all the same where the readers weren’t told', async () => {
    const m = await askedOfMerged({ late: true, body: { hideOrigin: true } });
    const again = madeOf(await refresh(m.collectionId), 'analysis');
    expect(seen.readers).toEqual([]);
    expect((await findings(again)).every((f) => f.origins!.length === 2)).toBe(true);
  });

  it('reads everything again where the readers were told of them in other words, and says so', async () => {
    const m = await askedOfMerged();
    db.getDb().prepare(`UPDATE analyses SET snapshot = json_set(snapshot, '$.origins.wording', 0) WHERE id = ?`).run(m.analysisId);
    const made = await refresh(m.collectionId);
    // It may ask first: the fake posts have the time of their walk, so their order, and with it the price, can change a little.
    expect(notesOf(made)).toBe('Every post is read again, because something isn’t as it was then: what the readers are told of the origins.');
  });
});
