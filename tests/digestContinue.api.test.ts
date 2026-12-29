import { describe, expect, it, vi } from 'vitest';
import { asks, broken, call, db, llm, refresh, restart, seen, settled, walked } from './helpers/refreshApp.js';
import { investigation } from './helpers/refreshInvestigation.js';
import { waitForRun } from './fixtures/bubble.js';
import { appOf, noCheck } from './helpers/appOf.js';
import type { Continuation } from '../src/shared/continuation.js';

asks(async () => {
  const { registerProjects } = await import('../src/server/api/projects.js');
  const { registerStartRun } = await import('../src/server/api/startRun.js');
  const { registerNewSelection } = await import('../src/server/api/newSelection.js');
  const { registerRuns } = await import('../src/server/api/runs.js');
  const { registerAnalyses } = await import('../src/server/analyses/routes.js');
  const { registerDigests } = await import('../src/server/analyses/digestRoutes.js');
  const { registerQuestions } = await import('../src/server/questions/routes.js');
  const { registerRefresh } = await import('../src/server/refresh/routes.js');
  return appOf(registerProjects, registerStartRun, registerNewSelection, registerRuns, registerAnalyses, registerDigests, registerQuestions(noCheck), registerRefresh);
});

/** A digest whose readers were stopped can be continued (#181). */

/** One post to a part and one part at a time, so that a stop leaves some parts read and some not. */
async function onePostAPart() {
  const cfg = (await import('../src/server/config.js')).getConfig();
  cfg.analysis.partChars = 100;
  cfg.llm.maxConcurrency = 1;
}

const refused = (status: number) => Object.assign(new Error(`refused with ${status}`), { status });

/** Throws at the `nth` request of this kind from now on. */
function refuseFrom(at: 'digest-reader' | 'writer', nth: number, status: number) {
  let count = 0;
  broken.during = (what) => {
    if (what === at && ++count >= nth) throw refused(status);
  };
}

const done = (runId: string) => waitForRun(db, runId);
const state = async (runId: string) => (await call<Continuation>('GET', `/api/runs/${runId}/continue`)).body;
const goOn = (runId: string) => call<{ runId: string }>('POST', `/api/runs/${runId}/continue`);
const readPosts = () => seen.digestReaders.flat();
const written = () => vi.mocked(llm.chat).mock.calls.filter(([o]) => o.model === 'test/writer').map(([o]) => o);

/** A walk that writes its digest, stopped by whatever `broken` does. */
async function walkDigest() {
  const { projectId } = await walked();
  seen.digestReaders = [];
  vi.mocked(llm.chat).mockClear();
  const started = await call<{ runId: string }>('POST', `/api/projects/${projectId}/runs`, { thenRun: 'digest' });
  return done(started.body.runId);
}

/** Continues the run, with everything working again, and says what was asked. */
async function continued(runId: string) {
  broken.during = null;
  seen.digestReaders = [];
  vi.mocked(llm.chat).mockClear();
  const res = await goOn(runId);
  expect(res.status, JSON.stringify(res.body)).toBe(202);
  return done(res.body.runId);
}

describe('a digest stopped while reading', () => {
  it.each([401, 402])('of a walk, refused with %i, is offered at a price and then reads only the rest', async (status) => {
    await onePostAPart();
    refuseFrom('digest-reader', 2, status);
    const first = await walkDigest();
    expect(first.error).toContain('Reading stopped');
    const sent = readPosts();

    const offer = await state(first.id);
    expect(offer).toMatchObject({ costUsd: expect.any(Number), costHighUsd: expect.any(Number) });

    const next = await continued(first.id);
    expect(next.status, next.error ?? '').toBe('done');
    expect(next.digestId).toBeTruthy();
    // Three posts, of which one was answered: the two others, and no more.
    expect(readPosts()).toHaveLength(2);
    expect(readPosts()).not.toContain(sent[0]);
    expect(written()).toHaveLength(1);
    expect(next.stats.continues).toEqual({ runId: first.id, costUsd: first.stats.cost.totalUsd });
    expect(await state(first.id)).toEqual({ runId: next.id });
  });

  it('of a selection is continued too, and a refused writer reads nothing again', async () => {
    await onePostAPart();
    const { selectionId } = await walked();
    refuseFrom('writer', 1, 402);
    const started = await call<{ runId: string }>('POST', `/api/selections/${selectionId}/digests`);
    const first = await done(started.body.runId);
    expect(first.status).toBe('failed');
    const writerOnly = await state(first.id);

    const next = await continued(first.id);
    expect(next.status, next.error ?? '').toBe('done');
    expect(readPosts()).toEqual([]);
    expect(written()).toHaveLength(1);

    // The same selection stopped while reading costs more to go on with than one that was only not written.
    refuseFrom('digest-reader', 1, 401);
    const again = await done((await call<{ runId: string }>('POST', `/api/selections/${selectionId}/digests`)).body.runId);
    expect((await state(again.id)).costUsd!).toBeGreaterThan(writerOnly.costUsd!);
  });

  it('keeps the models, length and instructions it started with', async () => {
    await onePostAPart();
    const { projectId, selectionId } = await walked();
    const project = db.getProject(projectId)!;
    refuseFrom('digest-reader', 2, 401);
    const started = await call<{ runId: string }>('POST', `/api/selections/${selectionId}/digests`, { length: 'short' });
    const first = await done(started.body.runId);
    const before = written();
    expect(before).toEqual([]);

    const cfg = (await import('../src/server/config.js')).getConfig();
    const was = { writer: cfg.llm.writerModel, reader: cfg.llm.readerModel };
    cfg.llm.writerModel = 'test/other-writer';
    cfg.llm.readerModel = 'test/other-reader';
    (await import('../src/server/projects.js')).patchProject(projectId, { settings: { ...project.settings, digestLength: 'long', digestInstructions: 'Write it in verse.' } });
    try {
      const next = await continued(first.id);
      expect(next.status, next.error ?? '').toBe('done');
      const snapshot = db.analysisSnapshot(next.analysisId!)!;
      expect(snapshot).toMatchObject({ length: { recorded: 'short' }, models: { writer: { recorded: was.writer }, reader: { recorded: was.reader } } });
      expect(written()).toHaveLength(1);
      expect(written()[0]!.system).not.toContain('Write it in verse.');
      expect(vi.mocked(llm.chat).mock.calls.map(([o]) => o.model)).not.toContain('test/other-reader');
    } finally {
      cfg.llm.writerModel = was.writer;
      cfg.llm.readerModel = was.reader;
    }
  });

  it('gives one run to two presses at once', async () => {
    await onePostAPart();
    refuseFrom('digest-reader', 2, 401);
    const first = await walkDigest();
    broken.during = null;
    const [a, b] = await Promise.all([goOn(first.id), goOn(first.id)]);
    expect([a.status, b.status]).toEqual([202, 202]);
    expect(a.body.runId).toBe(b.body.runId);
    await done(a.body.runId);
    expect(db.listRuns(first.projectId).filter((r) => r.stats.continues?.runId === first.id)).toHaveLength(1);
  });

  it('by a restart of the server is continued', async () => {
    await onePostAPart();
    let count = 0;
    let hung = false;
    broken.during = (what) => {
      if (what !== 'digest-reader' || ++count < 2) return;
      hung = true;
      return new Promise<void>(() => {});
    };
    const { selectionId } = await walked();
    const started = await call<{ runId: string }>('POST', `/api/selections/${selectionId}/digests`);
    while (!hung) await new Promise((r) => setTimeout(r, 10));
    // A question stopped by the same restart has its own way on.
    hung = false;
    broken.during = (what) => {
      if (what !== 'reader') return;
      hung = true;
      return new Promise<void>(() => {});
    };
    const question = await call<{ runId: string }>('POST', `/api/selections/${selectionId}/analyses`, { question: 'What of the quay?', columns: [] });
    while (!hung) await new Promise((r) => setTimeout(r, 10));
    await restart();
    expect(await state(question.body.runId)).toEqual({});
    await onePostAPart();
    expect(await state(started.body.runId)).toMatchObject({ costUsd: expect.any(Number) });
    const next = await continued(started.body.runId);
    expect(next.status, next.error ?? '').toBe('done');
    expect(readPosts()).toHaveLength(2);
  });

  it('is not offered where the user cancelled it, or it failed for another reason', async () => {
    await onePostAPart();
    const { selectionId } = await walked();
    broken.during = (what) => {
      if (what === 'writer') throw new Error('the writer broke on purpose');
    };
    const failed = await done((await call<{ runId: string }>('POST', `/api/selections/${selectionId}/digests`)).body.runId);
    expect(failed.status).toBe('failed');
    expect(await state(failed.id)).toEqual({});

    let runId = '';
    broken.during = async (what) => {
      if (what === 'digest-reader') await call('POST', `/api/runs/${runId}/cancel`);
    };
    runId = (await call<{ runId: string }>('POST', `/api/selections/${selectionId}/digests`)).body.runId;
    expect((await done(runId)).status).toBe('cancelled');
    expect(await state(runId)).toEqual({});
    expect((await goOn(runId)).status).toBe(409);
  });

  it('of a refresh is left to the refresh’s “Go on”', async () => {
    await onePostAPart();
    const first = await investigation();
    refuseFrom('digest-reader', 2, 401);
    let view = await refresh(first.collectionId);
    if (view.state === 'asking') {
      await call('POST', `/api/refreshes/${view.id}/go-on`);
      view = await settled(view.id);
    }
    expect(view.state, JSON.stringify(view.steps)).toBe('stopped');
    const failedRun = view.steps.at(-1)!.runId!;
    expect(await state(failedRun)).toEqual({ refreshId: view.id });
    expect((await goOn(failedRun)).status).toBe(409);

    broken.during = null;
    seen.digestReaders = [];
    await call('POST', `/api/refreshes/${view.id}/go-on`);
    const after = await settled(view.id);
    expect(after.state, JSON.stringify(after.steps)).toBe('done');
    // The old page leads to the run that the refresh made of it.
    expect(await state(failedRun)).toEqual({ runId: after.steps.at(-1)!.runId });
  });
});
