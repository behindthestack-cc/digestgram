import { afterEach, describe, expect, it, vi } from 'vitest';
import { combineWorld, type CombineWorld } from './helpers/combineWorld.js';
import { appOf } from './helpers/appOf.js';

/**
 * A stop while a job has nobody left to ask (#284): interrupted.test.ts stops jobs that wait for Telegram
 * or a model. The server stops here in the moment that a run says something.
 */

let w: CombineWorld;
afterEach(() => w.close());

const posts = (...ids: number[]) => ids.map((msgId) => ({ channel: '1', msgId, text: `Post ${msgId} about the harbour.` }));

describe('a stop while a job has nobody left to ask', () => {
  it.each([
    ['a merge', 'Putting the posts together', false],
    ['a merge that the user has just cancelled', 'Reading the posts of', true],
    ['a combination', 'Combining the selections', false],
    ['a digest', 'Digest proofread by', false],
  ])('ends no run and stores nothing as finished: %s', async (job, moment, cancel) => {
    // A server that is stopping stays so: each job gets a new one.
    vi.resetModules();
    w = await combineWorld(async () => {
      const { registerMerge } = await import('../src/server/combine/routes.js');
      const { registerCombine } = await import('../src/server/combined/routes.js');
      const { registerAnalyses } = await import('../src/server/analyses/routes.js');
      return appOf(registerMerge, registerCombine, registerAnalyses);
    });
    const { stopServer } = await import('../src/server/stop.js');
    const { cancelRun } = await import('../src/server/runs.js');
    const stopped = new Promise<void>((resolve) => {
      w.db.getDb().function('said', (runId, message) => {
        if (!String(message).startsWith(moment)) return null;
        if (cancel) cancelRun(String(runId));
        stopServer();
        resolve();
        return null;
      });
    });
    w.db.getDb().exec('CREATE TEMP TRIGGER hears AFTER INSERT ON run_events BEGIN SELECT said(NEW.run_id, NEW.message); END');
    const count = (from: string) => (w.db.getDb().prepare(`SELECT count(*) AS n FROM ${from}`).get() as { n: number }).n;
    const finished = () => ['collections', 'selections', 'digests', "analyses WHERE status = 'done'"].map(count);

    const project = w.project();
    const [first, second] = [w.collection(project, { posts: posts(1, 2) }), w.collection(project, { posts: posts(2, 3) })];
    const [fuel, ships] = [w.select(first, 'fuel', { kept: ['1:1', '1:2'] }), w.select(first, 'ships', { kept: ['1:2'] })];
    const before = finished();
    const started = job.startsWith('a merge')
      ? await w.call('POST', `/api/projects/${project}/merge`, { collections: [{ id: first, name: 'a' }, { id: second, name: 'b' }] })
      : job === 'a combination'
        ? await w.start(fuel, ships, 'either')
        : await w.call('POST', `/api/selections/${fuel}/digests`);
    expect(started.status, JSON.stringify(started.body)).toBe(202);
    await stopped;
    // Far longer than what is left of the job takes.
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(finished()).toEqual(before);
    expect(w.db.getRun(started.body.runId)!.status).toBe('running');
  });
});
