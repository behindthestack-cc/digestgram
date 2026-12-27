import { beforeEach, describe, expect, it, vi } from 'vitest';
import { asks, db, llm, madeOf, refresh, tg } from './helpers/refreshApp.js';
import { ask, findings, goOn, job, lineOf, portProject, preview, remove, report, rows, telegram, walk } from './helpers/refreshWorld.js';
import { getConfig } from '../src/server/config.js';
import { takeoverFrom } from '../src/server/refresh/takeover.js';
import { postsAsked } from '../src/server/questions/posts.js';
import { parseQuestionSnapshot, recorded, type QuestionSnapshot } from '../src/server/snapshot.js';
import { appOf, noCheck } from './helpers/appOf.js';

asks(async () => {
  const { registerProjects } = await import('../src/server/api/projects.js');
  const { registerStartRun } = await import('../src/server/api/startRun.js');
  const { registerNewSelection } = await import('../src/server/api/newSelection.js');
  const { registerQuestions } = await import('../src/server/questions/routes.js');
  const { registerDeletion } = await import('../src/server/api/deletion.js');
  const { registerRefresh } = await import('../src/server/refresh/routes.js');
  return appOf(registerProjects, registerStartRun, registerNewSelection, registerQuestions(noCheck), registerDeletion, registerRefresh);
});

/** What a refresh takes from the old collection, and what it says it can't know (#161). */

/** Changes a part of a stored snapshot, as an older release would have left it. */
function rewrite(table: 'collections' | 'selections' | 'analyses', id: string, change: (snapshot: Record<string, any>) => void) {
  const snapshot = JSON.parse(rows<{ snapshot: string }>(`SELECT snapshot FROM ${table} WHERE id = ?`, id)[0]!.snapshot);
  change(snapshot);
  db.getDb().prepare(`UPDATE ${table} SET snapshot = ? WHERE id = ?`).run(JSON.stringify(snapshot), id);
}
const UNKNOWN = { origin: 'unknown' };

describe('what is taken over', () => {
  let old: { analysisId: string; selectionId: string; snapshot: QuestionSnapshot };
  beforeEach(async () => {
    const w = await walk();
    const analysisId = await ask(w.selectionId);
    old = { analysisId, selectionId: w.selectionId, snapshot: parseQuestionSnapshot(rows<{ snapshot: string }>('SELECT snapshot FROM analyses WHERE id = ?', analysisId)[0]!.snapshot) };
  });
  const take = (change: Partial<QuestionSnapshot>) => takeoverFrom(old.analysisId, { ...old.snapshot, ...change }, postsAsked({}, old.selectionId), 'before');

  it('is everything while a reader would be asked the same, and nothing where one thing differs', () => {
    expect(take({})).toMatchObject({ posts: { length: 8 }, everything: true, why: null });
    const { models, reconciler, limits } = old.snapshot;
    const column = { name: 'Place', description: '', type: 'text' as const, values: [] as string[] };
    const other = { name: 'Day', description: '', type: 'list' as const, values: ['Monday', 'Tuesday'] };
    const differing: [string, Partial<QuestionSnapshot>][] = [
      ['the question', { question: recorded('What else?') }],
      ['the columns', { columns: recorded([column]) }],
      ['the language', { language: recorded('French') }],
      ['the readers’ instructions', { instructions: recorded('Be brief.') } as Partial<QuestionSnapshot>],
      ['the reader model', { models: { ...models, reader: recorded('test/another') } }],
      ['the temperature', { temperature: recorded(0.9) }],
      ['the effort', { reasoningEffort: recorded('high') } as Partial<QuestionSnapshot>],
      ['the app’s wording of the readers’ requests', { wording: recorded('older') } as unknown as Partial<QuestionSnapshot>],
    ];
    for (const [what, change] of differing) {
      expect(take(change), what).toMatchObject({ posts: [], everything: false, why: `Every post is read again, because something isn’t as it was then: ${what}.` });
    }
    // The order of columns, and what one may hold, are part of what a reader is asked.
    rewrite('analyses', old.analysisId, (s) => (s.columns = recorded([column, other])));
    expect(take({ columns: recorded([other, column]) }).why).toContain('the columns');
    expect(take({ columns: recorded([column, { ...other, type: 'text' as const, values: [] }]) }).why).toContain('the columns');
    expect(take({ columns: recorded([column, { ...other, values: ['Monday'] }]) }).why).toContain('the columns');
    expect(take({ columns: recorded([column, other]) }).why).toBeNull();
    // These change no reading of one post.
    rewrite('analyses', old.analysisId, (s) => (s.columns = recorded([])));
    expect(take({ limits: { ...limits, partChars: recorded(500) }, models: { ...models, reconciler: recorded('test/another') }, reconciler: { ...reconciler, reasoningEffort: recorded('high') } as never })).toMatchObject({ posts: { length: 8 }, why: null });
  });
});

describe('the settings of a refresh', () => {
  it('are named where the old collection does not say them, with what is used instead, before the start', async () => {
    const w = await walk();
    const own = await job<{ selectionId: string }>(`/api/selections/${w.selectionId}/selections`, { criteria: { coverage: ['the gate'] }, name: 'Gate' });
    expect((await preview(w.collectionId)).assumed).toEqual([]);
    rewrite('collections', w.collectionId, (s) => {
      s.walk.depth = UNKNOWN;
      s.joinCap = { origin: 'reconstructed', reconstructed: 3, from: 'a guess' };
    });
    rewrite('selections', own.selectionId, (s) => (s.thresholds.minSignal = UNKNOWN));

    const { assumed } = await preview(w.collectionId);

    expect(assumed).toEqual([
      { what: 'Depth', used: expect.any(String), from: expect.stringContaining('the project as it is now') },
      expect.objectContaining({ what: 'Join cap', used: '3', from: 'a guess' }),
      { what: expect.stringContaining('“\u2068Gate\u2069”: '), used: String(getConfig().jev.minSignal), from: 'the config file as it is now' },
    ]);
  });

  it('are those of the walk’s own selection or none: another selection never stands in for a deleted one', async () => {
    const w = await walk();
    await job(`/api/selections/${w.selectionId}/selections`, { criteria: { topicStatement: 'only cranes', coverage: ['cranes'] }, name: 'Cranes' });
    await remove('selections', w.selectionId);
    const plan = await preview(w.collectionId);
    expect(plan.assumed.length).toBeGreaterThan(5);
    const view = await refresh(w.collectionId);

    expect(view.state, JSON.stringify(view.steps)).toBe('done');
    const topics = rows<{ snapshot: string }>('SELECT snapshot FROM selections WHERE collection_id = ? ORDER BY rowid', madeOf(view, 'collection')).map((r) => JSON.parse(r.snapshot).criteria.topicStatement.recorded);
    // The topic of the walk stands in the collection itself.
    expect(topics).toEqual(['harbour life', 'only cranes']);
  });

  it('write a digest again with the models and numbers of then', async () => {
    const w = await walk(await portProject(), 'digest');
    expect(w.run.digestId).toBeTruthy();
    const { llm: now } = getConfig();
    const before = { ...now };
    const asked = () => vi.mocked(llm.chat).mock.calls.map(([o]) => o).filter((o) => o.model.includes('writer') || o.model.includes('proof'));
    const then = asked().map(({ model, temperature, maxTokens }) => ({ model, temperature, maxTokens }));
    vi.mocked(llm.chat).mockClear();
    Object.assign(now, { writerModel: 'test/other-writer', temperature: 1.5, writerMaxTokens: 999 });
    try {
      const plan = await preview(w.collectionId);
      expect(plan.lines.map((l) => l.kind)).toEqual(['walk', 'digest']);
      expect(plan.assumed).toEqual([]);
      const view = await refresh(w.collectionId);
      expect(view.state, JSON.stringify(view.steps)).toBe('done');
      expect(then.length).toBeGreaterThan(0);
      expect(asked().map(({ model, temperature, maxTokens }) => ({ model, temperature, maxTokens }))).toEqual(then);
    } finally {
      Object.assign(now, before);
    }
  });
});

describe('the same channels', () => {
  it('are read once each, without a look for others, and one whose name another channel has now is not read', async () => {
    const w = await walk();
    const found = await ask(w.selectionId);
    expect(await findings(found)).toHaveLength(8);
    telegram.channels[0]!.username = 'alpha_news';
    telegram.channels.push({ tgId: '99', username: 'alpha', title: 'Somebody else', similar: [], posts: [{ id: 1, text: report(9), date: Math.floor(Date.now() / 1000) - 60 }] });
    telegram.channels[1]!.title = 'Beta of today';
    telegram.asked = [];

    const view = await refresh(w.collectionId, { channels: 'same' });

    expect(view.state, JSON.stringify(view.steps)).toBe('done');
    expect(telegram.asked).toEqual(['resolve alpha', 'resolve beta', 'posts beta']);
    const channels = db.listChannels(madeOf(view, 'collection'));
    expect(channels).toMatchObject([
      { tgId: '11', username: null, title: 'Alpha', status: 'failed', reason: 'Its public name belongs to another channel now.' },
      { tgId: '12', username: 'beta', title: 'Beta of today', depth: 1, discoveredVia: '11' },
    ]);
    expect(view.steps[0]!.notes).toEqual([expect.stringContaining('1 channel couldn’t be read')]);
    expect(lineOf('collection', madeOf(view, 'collection'))).toBe(w.collectionId);
  });

  it('say before the start how many can’t be asked for again', async () => {
    const w = await walk();
    db.getDb().prepare("UPDATE collection_channels SET username = NULL WHERE collection_id = ? AND tg_id = '12'").run(w.collectionId);
    expect((await preview(w.collectionId, { channels: 'same' })).missing).toEqual([expect.stringContaining('1 channel has no public name')]);
    expect((await preview(w.collectionId)).missing).toEqual([]);
  });

  it('are asked for only while Telegram is connected', async () => {
    const w = await walk();
    const state = vi.mocked(tg.status);
    state.mockResolvedValueOnce({ authorized: false } as never);
    const view = await refresh(w.collectionId);
    expect(view.steps[0]).toMatchObject({ state: 'failed', error: expect.stringContaining('Connect it on the Setup page'), runId: null });
    expect(view.steps[0]!.walkBrokeOff).toBeUndefined();
    expect((await goOn(view)).state).toBe('done');
  });
});
