import { describe, expect, it, vi } from 'vitest';
import { asks, broken, call, db, llm, madeOf, refresh, settled } from './helpers/refreshApp.js';
import { ask, ended, findings, forget, goOn, jev, job, message, portProject, QUESTION, readers, remove, report, rows, telegram, walk } from './helpers/refreshWorld.js';
import type { RefreshView } from '../src/shared/refresh.js';
import { appOf, noCheck } from './helpers/appOf.js';

asks(async () => {
  const { registerProjects } = await import('../src/server/api/projects.js');
  const { registerStartRun } = await import('../src/server/api/startRun.js');
  const { registerNewSelection } = await import('../src/server/api/newSelection.js');
  const { registerAnalyses } = await import('../src/server/analyses/routes.js');
  const { registerQuestions } = await import('../src/server/questions/routes.js');
  const { registerMerge } = await import('../src/server/combine/routes.js');
  const { registerDeletion } = await import('../src/server/api/deletion.js');
  const { registerComments } = await import('../src/server/comments/routes.js');
  const { registerRefresh } = await import('../src/server/refresh/routes.js');
  return appOf(registerProjects, registerStartRun, registerNewSelection, registerAnalyses, registerQuestions(noCheck), registerMerge, registerDeletion, registerComments, registerRefresh);
});

/** The chain of steps where something happens in the middle of it (#161). */

const fetched = { date: 1_790_000_000, text: 'A good day for the harbour.', reactions: 0, replyTo: null, place: 1, sender: { kind: 'admin' as const } };
vi.mock('../src/server/comments/mtproto.js', () => ({
  mtprotoComments: () => ({
    findChannel: async (username: string) => ({ tgId: username === 'alpha' ? '11' : '12' }),
    readBlock: async (_channel: unknown, _postId: number, { limit }: { limit: number }) => ({ count: 1, comments: limit ? [{ msgId: 900, ...fetched }] : [], offsetRank: 0, length: 1, lastId: 900, older: false }),
  }),
}));

const failedAt = (view: RefreshView) => view.steps.find((s) => s.state !== 'done')!;
const runsOf = (projectId: string) => rows<{ id: string }>('SELECT id FROM runs WHERE project_id = ?', projectId).length;

/** Two walks merged, the second with one post more. */
async function merged() {
  const one = await walk();
  telegram.channels[1]!.posts.push(message(4, report(9)));
  const two = await walk(one.projectId);
  const { run } = await job(`/api/projects/${one.projectId}/merge`, { collections: [{ id: one.collectionId, name: 'spring' }, { id: two.collectionId, name: 'summer' }] });
  forget();
  return { one, two, projectId: one.projectId, collectionId: run.collectionId! };
}

/** Calls `then` in the moment that a run of this kind is made. */
function onceStarted(kind: string, then: (runId: string) => void) {
  const d = db.getDb();
  d.function('it_started', (id) => {
    queueMicrotask(() => then(String(id)));
    return null;
  });
  d.exec(`CREATE TEMP TRIGGER started AFTER INSERT ON runs WHEN new.kind = '${kind}' BEGIN SELECT it_started(new.id); END`);
  return () => d.exec('DROP TRIGGER started');
}

describe('a merged collection', () => {
  it('goes on with a merge that failed, without a second walk', async () => {
    const m = await merged();
    db.getDb().exec("CREATE TEMP TRIGGER full BEFORE INSERT ON collection_parts BEGIN SELECT RAISE(ABORT, 'no room on the disk'); END");
    const stopped = await refresh(m.collectionId);
    db.getDb().exec('DROP TRIGGER full');
    expect(stopped.state, JSON.stringify(stopped.steps)).toBe('stopped');
    expect(failedAt(stopped)).toMatchObject({ kind: 'merge', state: 'failed', error: expect.stringContaining('no room on the disk') });
    telegram.asked = [];

    const view = await goOn(stopped);

    expect(view.state, JSON.stringify(view.steps)).toBe('done');
    expect(telegram.asked).toEqual([]);
    expect(jev.texts).toEqual([]);
    expect(db.postsInReadingOrder(view.steps[2]!.result!.id)).toHaveLength(9);
  });

  it('goes on with a merge that was cancelled', async () => {
    const m = await merged();
    const { cancelRefresh, readRefresh } = await import('../src/server/refresh/chain.js');
    const off = onceStarted('merge', () => {
      const { id } = rows<{ id: string }>('SELECT id FROM refreshes WHERE collection_id = ?', m.collectionId)[0]!;
      cancelRefresh(readRefresh(id)!);
    });
    const stopped = await refresh(m.collectionId);
    off();
    expect(failedAt(stopped)).toMatchObject({ kind: 'merge', state: 'cancelled' });
    expect(stopped.steps.filter((s) => s.state === 'done').map((s) => s.kind)).toEqual(['walk', 'walk']);
    const view = await goOn(stopped);
    expect(view.state, JSON.stringify(view.steps)).toBe('done');
    expect(view.steps.map((s) => s.kind)).toEqual(['walk', 'walk', 'merge']);
  });

  it('walks a collection that is in two of its parts once', async () => {
    const m = await merged();
    const outer = await job(`/api/projects/${m.projectId}/merge`, { collections: [{ id: m.collectionId, name: 'both' }, { id: m.one.collectionId, name: 'spring again' }] });
    telegram.asked = [];

    const view = await refresh(outer.run.collectionId!);

    expect(view.state, JSON.stringify(view.steps)).toBe('done');
    expect(view.steps.map((s) => s.kind)).toEqual(['walk', 'walk', 'merge', 'merge']);
    expect(telegram.asked.filter((x) => x === 'posts alpha')).toHaveLength(2);
    const made = view.steps[3]!.result!.id;
    expect(db.postsInReadingOrder(made)).toHaveLength(9);
    // Merged again with the names and the nesting of then.
    expect(rows('SELECT short_name, parent_id IS NULL AS top FROM collection_parts WHERE collection_id = ? ORDER BY short_name', made)).toEqual(
      rows('SELECT short_name, parent_id IS NULL AS top FROM collection_parts WHERE collection_id = ? ORDER BY short_name', outer.run.collectionId!),
    );
  });
});

describe('a text that two channels posted', () => {
  /** Two channels found at once, the one with the higher number first; it is the one whose copy is kept. */
  const reposted = () => {
    const [alpha, beta] = telegram.channels;
    alpha!.similar = ['gamma', 'beta'];
    const gamma = { tgId: '13', username: 'gamma', title: 'Gamma', similar: [], posts: [message(1, report(9)), message(2, 'too short')] };
    beta!.posts.push(message(9, report(9)));
    telegram.channels.push(gamma);
  };
  const keptOf = (selectionId: string) => db.listPosts(selectionId, { stage: 'jev' }).map((p) => `${p.channelTgId}:${p.msgId}`).sort();

  it('is kept from the same channel when the same channels are read again', async () => {
    reposted();
    const w = await walk();
    expect(keptOf(w.selectionId)).toContain('13:1');
    expect(keptOf(w.selectionId)).not.toContain('12:9');
    await ask(w.selectionId);
    forget();

    const view = await refresh(w.collectionId, { channels: 'same' });

    expect(view.state, JSON.stringify(view.steps)).toBe('done');
    expect(keptOf(madeOf(view, 'selection'))).toEqual(keptOf(w.selectionId));
    expect(jev.texts).toEqual([]);
    expect(readers.texts).toEqual([]);
  });

  it('also where the collection was deleted and only a merged one has its channels', async () => {
    reposted();
    const w = await walk();
    const { run } = await job(`/api/projects/${w.projectId}/merge`, { collections: [{ id: w.collectionId, name: 'spring' }, { id: (await walk(w.projectId)).collectionId, name: 'summer' }] });
    const kept = keptOf(w.selectionId);
    await remove('collections', w.collectionId);

    const view = await refresh(run.collectionId!, { channels: 'same' });

    expect(view.state, JSON.stringify(view.steps)).toBe('done');
    const walked = view.steps.filter((s) => s.kind === 'walk').map((s) => rows<{ selection_id: string }>('SELECT selection_id FROM runs WHERE id = ?', s.runId!)[0]!.selection_id);
    expect(walked.map(keptOf)).toEqual([kept, kept]);
  });
});

describe('something deleted in the middle', () => {
  it('says that the new collection is gone, instead of going on with another', async () => {
    const w = await walk();
    await job(`/api/selections/${w.selectionId}/selections`, { criteria: { coverage: ['the gate'] }, name: 'Gate' });
    telegram.channels[0]!.posts.push(message(9, report(9), 0.1));
    let requests = 0;
    // The first is the walk's, the second that of the selection.
    broken.during = (what) => {
      if (what === 'jev' && ++requests === 2) broken.at = 'jev';
    };
    const stopped = await refresh(w.collectionId);
    broken.during = null;
    broken.at = null;
    expect(failedAt(stopped)).toMatchObject({ kind: 'selection', state: 'failed' });
    await remove('collections', madeOf(stopped, 'collection'));

    const view = await goOn(stopped);

    expect(failedAt(view)).toMatchObject({ kind: 'selection', state: 'failed', error: expect.stringContaining('was deleted, so this refresh can’t go on') });
  });

  it('needs nothing of the old collection but what it would take over', async () => {
    const w = await walk();
    await ask(w.selectionId);
    telegram.channels[0]!.posts.push(message(9, report(9), 0.1));
    broken.at = 'reader';
    const stopped = await refresh(w.collectionId);
    expect(failedAt(stopped)).toMatchObject({ kind: 'question', state: 'failed' });
    broken.at = null;
    await remove('collections', w.collectionId);
    forget();

    const view = await goOn(stopped);

    expect(view.state, JSON.stringify(view.steps)).toBe('done');
    expect(view.of).toMatchObject({ id: w.collectionId, there: false });
    expect(readers.texts).toEqual([report(9)]);
    expect(await findings(madeOf(view, 'analysis'))).toHaveLength(9);
  });

  /** Deletes something at once, in the middle of other work. */
  async function deleting() {
    const { deletePart, deletionOf } = await import('../src/server/db/deletion.js');
    return (kind: Parameters<typeof deletePart>[0], id: string) => expect(deletePart(kind, id, deletionOf(kind, id)!.token).ok).toBe(true);
  }

  /** A refresh in whose question or digest step `then` is called once, in the middle of the work. */
  async function refreshMeeting(during: 'its posts are read' | 'its price is worked out', then: () => void, collectionId: string, choice: object = {}) {
    const res = await call<{ refreshId: string }>('POST', `/api/collections/${collectionId}/refresh`, choice);
    expect(res.status, JSON.stringify(res.body)).toBe(202);
    // After the preview that the start made, so that only the step is met: its posts are read first, and the origins of the answer are looked up while its price is worked out.
    const posts = await import('../src/server/db/selectionPosts.js');
    const origins = await import('../src/server/questions/origins.js');
    const { survivingPostIds } = posts;
    const { materialOf } = origins;
    const met = vi.fn(then);
    const work =
      during === 'its posts are read'
        ? vi.spyOn(posts, 'survivingPostIds').mockImplementationOnce((...of) => {
            const ids = survivingPostIds(...of);
            met();
            return ids;
          })
        : vi.spyOn(origins, 'materialOf').mockImplementationOnce((...of) => (met(), materialOf(...of)));
    const view = await settled(res.body.refreshId);
    work.mockRestore();
    expect(met).toHaveBeenCalledTimes(1);
    return view;
  }

  const SELECTION_GONE = 'The selection this job would use was deleted. Nothing was started.';
  const COMMENTS_GONE = 'This question read comments, and they weren’t fetched.';
  it.each([
    ['question', 'selection', 'its posts are read', SELECTION_GONE],
    ['question', 'selection', 'its price is worked out', SELECTION_GONE],
    ['question', 'comment_set', 'its price is worked out', COMMENTS_GONE],
    ['digest', 'selection', 'its posts are read', SELECTION_GONE],
  ] as const)('starts no %s when the new %s is deleted while %s', async (kind, gone, during, said) => {
    const w = await walk();
    const withSet = gone === 'comment_set';
    const old = withSet ? (await job(`/api/selections/${w.selectionId}/comments`)).run.commentSetId! : null;
    if (kind === 'digest') await job(`/api/selections/${w.selectionId}/digests`);
    else await ask(w.selectionId, old ? { ...QUESTION, comments: { set: old } } : QUESTION);
    const started = () => rows('SELECT 1 FROM runs WHERE kind = ?', kind).length;
    const before = started();
    // More than the preview expected, so that the step asks unless it sees the deletion first. (Comments would be fetched for them too.)
    if (!withSet) {
      telegram.during = () => {
        telegram.during = undefined;
        telegram.channels[1]!.posts.push(...Array.from({ length: 40 }, (_, i) => message(20 + i, report(20 + i).repeat(5), 0.1)));
      };
    }
    const goes = await deleting();
    const newest = () => rows<{ id: string }>(`SELECT id FROM ${withSet ? 'comment_sets' : 'selections'} ORDER BY rowid DESC LIMIT 1`)[0]!.id;

    const view = await refreshMeeting(during, () => goes(gone, newest()), w.collectionId, withSet ? { comments: [w.selectionId] } : {});

    expect(failedAt(view), JSON.stringify(view.steps)).toMatchObject({ kind, state: 'failed', error: said });
    expect(started()).toBe(before);
  });

  it('reads every post itself when the analysis it would take findings from is deleted while its price is worked out', async () => {
    const w = await walk();
    const old = await ask(w.selectionId);
    forget();
    const goes = await deleting();

    const view = await refreshMeeting('its price is worked out', () => goes('analysis', old), w.collectionId);

    expect(view.state, JSON.stringify(view.steps)).toBe('done');
    expect(await findings(madeOf(view, 'analysis'))).toHaveLength(8);
    expect(readers.texts.sort()).toEqual([1, 2, 3, 4, 5, 6, 7, 8].map(report).sort());
    expect(rows('SELECT 1 FROM taken_over_posts WHERE analysis_id = ?', madeOf(view, 'analysis'))).toEqual([]);
  });

  it('ends without a trace when the project goes', async () => {
    const w = await walk();
    await ask(w.selectionId);
    const view = await refresh(w.collectionId);
    expect(view.state).toBe('done');
    await remove('projects', w.projectId);
    expect((await call('GET', `/api/refreshes/${view.id}`)).status).toBe(404);
    expect(rows('SELECT 1 FROM refresh_steps WHERE refresh_id = ?', view.id)).toEqual([]);
    expect(rows('SELECT 1 FROM taken_over_posts WHERE analysis_id = ?', madeOf(view, 'analysis'))).toEqual([]);
    expect(rows('SELECT 1 FROM refresh_lines WHERE of_id = ?', w.collectionId)).toEqual([]);
    expect(rows('PRAGMA foreign_key_check')).toEqual([]);
  });
});

describe('two at once', () => {
  it('starts one refresh, and goes on once', async () => {
    const w = await walk();
    await ask(w.selectionId);
    const start = () => call<{ refreshId: string }>('POST', `/api/collections/${w.collectionId}/refresh`, {});
    const both = await Promise.all([start(), start()]);
    expect(both.map((r) => r.status).sort()).toEqual([202, 409]);
    const id = both.find((r) => r.status === 202)!.body.refreshId;
    await settled(id);

    telegram.channels[0]!.posts.push(message(9, report(9), 0.1));
    broken.at = 'reconciler';
    const stopped = await refresh(w.collectionId);
    expect(stopped.state).toBe('stopped');
    broken.at = null;
    forget();
    const runs = runsOf(w.projectId);
    const again = await Promise.all([call('POST', `/api/refreshes/${stopped.id}/go-on`, {}), call('POST', `/api/refreshes/${stopped.id}/go-on`, {})]);
    expect(again.map((r) => r.status).sort()).toEqual([202, 409]);
    expect((await settled(stopped.id)).state).toBe('done');
    expect(runsOf(w.projectId)).toBe(runs + 1);
    expect(readers.texts).toEqual([]);
  });

  it('takes an analysis that was finished by hand meanwhile as it is', async () => {
    const w = await walk();
    await ask(w.selectionId);
    telegram.channels[0]!.posts.push(message(9, report(9), 0.1));
    broken.at = 'reconciler';
    const stopped = await refresh(w.collectionId);
    broken.at = null;
    const analysisId = db.getRun(failedAt(stopped).runId!)!.analysisId!;
    const byHand = await call<{ runId: string }>('POST', `/api/analyses/${analysisId}/answer`, {});
    expect(byHand.status, JSON.stringify(byHand.body)).toBe(202);
    await ended(byHand.body.runId);
    vi.mocked(llm.chat).mockClear();

    const view = await goOn(stopped);

    expect(view.state, JSON.stringify(view.steps)).toBe('done');
    expect(madeOf(view, 'analysis')).toBe(analysisId);
    expect(llm.chat).not.toHaveBeenCalled();
  });
});

describe('a window since the old one was read', () => {
  it('may hold nothing: then the steps after the walk say so and the refresh is done', async () => {
    const w = await walk(await portProject(), 'digest');
    await ask(w.selectionId);
    forget();

    const view = await refresh(w.collectionId, { window: 'since' });

    expect(view.state, JSON.stringify(view.steps)).toBe('done');
    expect(view.steps.filter((s) => s.notes.some((n) => n.startsWith('The selection kept no post'))).map((s) => s.kind)).toEqual(['digest', 'question']);
    expect(readers.texts).toEqual([]);
  });
});
