import { describe, expect, it, vi } from 'vitest';
import { setWorld } from './fixtures/bubble.js';
import { asked, asks, broken, call, llm, post, refresh, seen, settled, tg, walked, world } from './helpers/refreshApp.js';
import { investigation, jevTexts, NEW } from './helpers/refreshInvestigation.js';
import type { RefreshPreview, RefreshView } from '../src/shared/refresh.js';
import { appOf, noCheck } from './helpers/appOf.js';

asks(async () => {
  const { registerProjects } = await import('../src/server/api/projects.js');
  const { registerStartRun } = await import('../src/server/api/startRun.js');
  const { registerNewSelection } = await import('../src/server/api/newSelection.js');
  const { registerAnalyses } = await import('../src/server/analyses/routes.js');
  const { registerQuestions } = await import('../src/server/questions/routes.js');
  const { registerRefresh } = await import('../src/server/refresh/routes.js');
  return appOf(registerProjects, registerStartRun, registerNewSelection, registerAnalyses, registerQuestions(noCheck), registerRefresh);
});

/** A failure, a cancel and a stopped server in each kind of step, then going on (#161). */

const goOn = async (view: RefreshView, body: object = {}) => {
  const res = await call('POST', `/api/refreshes/${view.id}/go-on`, body);
  expect(res.status, JSON.stringify(res.body)).toBe(202);
  return settled(view.id);
};

const failedAt = (view: RefreshView) => view.steps.find((s) => s.state !== 'done')!;

describe('a refresh that stops', () => {
  it('runs every step: walk, selection, question and digest', async () => {
    const first = await investigation();
    const view = await refresh(first.collectionId);
    expect(view.state, JSON.stringify(view.steps)).toBe('done');
    expect(view.steps.map((s) => s.kind)).toEqual(['walk', 'selection', 'selection', 'question', 'digest']);
    // The walk asks about the new post, and the selection with other criteria too.
    expect(jevTexts()).toEqual([NEW, NEW]);
    expect(seen.readers).toEqual([[NEW]]);
  });

  it.each([
    ['walk', 'jev'],
    ['selection', 'jev'],
    ['question', 'reader'],
    ['question', 'reconciler'],
    ['digest', 'digest-reader'],
  ] as const)('a cancel in the %s step, at the %s, and going on asks nothing twice', async (kind, at) => {
    const first = await investigation();
    let id = '';
    let jev = 0;
    broken.during = async (what) => {
      // The second request to Jev is the selection's.
      if (what !== at || (at === 'jev' && ++jev !== (kind === 'walk' ? 1 : 2))) return;
      id ||= (await call<{ refreshes: { id: string }[] }>('GET', `/api/collections/${first.collectionId}/line`)).body.refreshes[0]!.id;
      broken.during = null;
      await call('POST', `/api/refreshes/${id}/cancel`);
    };
    const stopped = await refresh(first.collectionId);
    expect(stopped.state, JSON.stringify(stopped.steps)).toBe('stopped');
    expect(failedAt(stopped)).toMatchObject({ kind, state: 'cancelled' });

    if (kind === 'walk') {
      expect((await call('POST', `/api/refreshes/${stopped.id}/go-on`)).status).toBe(409);
    }
    const view = await goOn(stopped, kind === 'walk' ? { walk: 'again' } : {});
    expect(view.state, JSON.stringify(view.steps)).toBe('done');
    expect(jevTexts()).toEqual([NEW, NEW]);
    expect(seen.readers).toEqual([[NEW]]);
  });

  it.each([
    ['selection', 'jev'],
    ['question', 'reader'],
    ['digest', 'writer'],
  ] as const)('a failure in the %s step is said, and going on finishes', async (kind, at) => {
    const first = await investigation();
    let jev = 0;
    broken.during = (what) => {
      if (what !== at || (at === 'jev' && ++jev < 2)) return;
      broken.at = at;
    };
    const stopped = await refresh(first.collectionId);
    expect(stopped.state, JSON.stringify(stopped.steps)).toBe('stopped');
    expect(failedAt(stopped)).toMatchObject({ kind, state: 'failed' });
    expect(failedAt(stopped).error).toBeTruthy();

    broken.at = null;
    broken.during = null;
    const read = seen.digestReaders.length;
    const view = await goOn(stopped);
    expect(view.state, JSON.stringify(view.steps)).toBe('done');
    // What the digest's readers said isn't asked for again.
    if (kind === 'digest') expect(seen.digestReaders).toHaveLength(read);
  });

  it('stops at a question of which only a part was read, and going on reads what is missing', async () => {
    const first = await walked();
    await asked(first.selectionId);
    const more = world();
    const second = 'The ferry to the islands will sail twice a day from May, the harbour office said on Friday.';
    more.posts.beta!.push(post(NEW), post(second));
    setWorld(more);
    seen.readers = [];
    // One post to a part, and the part with the crane fails.
    const { analysis } = (await import('../src/server/config.js')).getConfig();
    const partChars = analysis.partChars;
    analysis.partChars = 100;
    broken.during = (what) => {
      if (what === 'reader' && seen.readers.at(-1)!.includes(NEW)) throw new Error('this part broke on purpose');
    };

    let view = await refresh(first.collectionId);
    if (view.state === 'asking') view = await goOn(view);
    expect(view.state, JSON.stringify(view.steps)).toBe('stopped');
    expect(failedAt(view)).toMatchObject({ kind: 'question', state: 'failed', error: expect.stringContaining('wasn’t read') });

    broken.during = null;
    seen.readers = [];
    view = await goOn(view);
    analysis.partChars = partChars;
    expect(view.state, JSON.stringify(view.steps)).toBe('done');
    expect(seen.readers).toEqual([[NEW]]);
  });

  it('goes on with the incomplete collection of a walk that broke off', async () => {
    const first = await investigation();
    vi.mocked(tg.resolveChannel).mockRejectedValueOnce(new Error('Telegram is away'));
    const stopped = await refresh(first.collectionId);
    expect(failedAt(stopped)).toMatchObject({ kind: 'walk', state: 'failed' });
    const view = await goOn(stopped, { walk: 'incomplete' });
    expect(view.steps[0]).toMatchObject({ state: 'done' });
    expect(view.state).not.toBe('running');
  });

  it('waits and asks where a step would cost more than was shown, and where the price is unknown', async () => {
    const first = await walked();
    await asked(first.selectionId);
    const many = world();
    const cargo = ['timber', 'salt', 'grain', 'coal', 'wool', 'stone', 'fish', 'iron'];
    const from = ['Northern', 'Southern', 'Eastern', 'Western', 'Island'];
    many.posts.beta!.push(...from.flatMap((where) => cargo.map((what) => post(`${where} traders unloaded ${what} today; the ${where} ${what} ${what}-${where} office counted it.`))));
    setWorld(many);
    seen.readers = [];

    const view = await refresh(first.collectionId);

    expect(view.state, JSON.stringify(view.steps)).toBe('asking');
    const asking = failedAt(view);
    expect(asking.price!.nowHighUsd!).toBeGreaterThan(asking.price!.shownUsd!);
    expect(seen.readers).toEqual([]);
    const done = await goOn(view);
    expect(done.state, JSON.stringify(done.steps)).toBe('done');
    expect(seen.readers.flat().length).toBeGreaterThan(30);
  });

  it('refuses a collection that is not there', async () => {
    expect((await call<RefreshPreview>('POST', '/api/collections/col_none/refresh/preview', {})).status).toBe(404);
  });
});
