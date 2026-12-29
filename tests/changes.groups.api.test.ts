// The groups of a comparison as lists and selections, and what two selections kept (#163).
import { describe, expect, it } from 'vitest';
import { app, asks, call, llm, madeOf, refresh } from './helpers/refreshApp.js';
import { ask, forget, jev, message, remove, report, rows, telegram, walk } from './helpers/refreshWorld.js';
import { vi } from 'vitest';
import { getDb } from '../src/server/sqlite.js';
import { unzip } from './helpers/unzip.js';
import type { Changes, SelectionChanges, SelectionChoices } from '../src/shared/changes.js';
import { selectionWarnings } from '../src/shared/selectionWarnings.js';
import type { PostPage } from '../src/shared/postPages.js';
import { appOf, noCheck } from './helpers/appOf.js';

asks(async () => {
  const { registerProjects } = await import('../src/server/api/projects.js');
  const { registerStartRun } = await import('../src/server/api/startRun.js');
  const { registerNewSelection } = await import('../src/server/api/newSelection.js');
  const { registerQuestions } = await import('../src/server/questions/routes.js');
  const { registerExport } = await import('../src/server/export/routes.js');
  const { registerSelections } = await import('../src/server/selections/routes.js');
  const { registerChanges } = await import('../src/server/changes/routes.js');
  const { registerDeletion } = await import('../src/server/api/deletion.js');
  const { registerRefresh } = await import('../src/server/refresh/routes.js');
  const { registerScopeChecks } = await import('../src/server/scopeCheck/routes.js');
  return appOf(registerProjects, registerStartRun, registerNewSelection, registerQuestions(noCheck), registerExport, registerSelections, registerChanges, registerDeletion, registerRefresh, registerScopeChecks);
});

const alpha = () => telegram.channels[0]!;
/** Higher numbers are newer. */
const port = () => {
  telegram.channels = [
    { tgId: '11', username: 'alpha', title: 'Alpha', similar: ['beta'], posts: [1, 2, 3, 4, 5].map((n) => message(n, report(n), 100 - n)) },
    { tgId: '12', username: 'beta', title: 'Beta', similar: [], posts: [1, 2, 3].map((n) => message(n, report(n + 5), 100 - n)) },
  ];
};

async function pair() {
  port();
  const first = await walk();
  alpha().posts = [...alpha().posts.filter((p) => p.id !== 3), message(9, report(30), 0)];
  alpha().posts.find((p) => p.id === 2)!.text = 'گزارش دوم: قیمت سوخت در بندر بالا رفت و کشتی‌ها منتظر ماندند.';
  const view = await refresh(first.collectionId);
  const later = view.steps.filter((s) => s.result?.kind === 'collection').at(-1)!.result!.id;
  return { first, later, url: `/api/changes/${first.collectionId}/${later}` };
}

const list = async (url: string, query: string) => {
  const { status, body } = await call<{ page: PostPage; before?: Record<string, string>; collectionId: string }>('GET', `${url}/posts?${query}`);
  expect(status, JSON.stringify(body)).toBe(200);
  return body;
};

describe('the groups of a comparison', () => {
  it('each opens as a list with search, channel filter and pages, and the edited one has both texts', async () => {
    const { first, later, url } = await pair();

    const edited = await list(url, 'group=edited');
    expect(edited.collectionId).toBe(later);
    expect(edited.page.posts.map((p) => p.msgId)).toEqual([2]);
    expect(edited.before!['11:2']).toBe(report(2));

    const gone = await list(url, 'group=gone');
    expect(gone.collectionId).toBe(first.collectionId);
    expect(gone.page.posts.map((p) => [p.msgId, p.text])).toEqual([[3, report(3)]]);

    const same = await list(url, 'group=same&channel=12&limit=2');
    expect(same.page.total).toBe(3);
    expect(same.page.posts).toHaveLength(2);
    expect((await list(url, `group=same&channel=12&limit=2&after=${same.page.next}`)).page.posts).toHaveLength(1);
    expect((await list(url, `group=new&q=${encodeURIComponent('Report 30')}`)).page.total).toBe(1);
    expect((await list(url, 'group=new&q=nothing')).page.total).toBe(0);
    expect((await call('GET', `${url}/posts?group=whatever`)).status).toBe(400);
  });

  it('becomes a selection that records the two collections, has no criteria and works like any other', async () => {
    const { first, later, url } = await pair();
    forget();
    vi.mocked(llm.decide).mockClear();

    const made = await call<{ selectionId: string; posts: number }>('POST', `${url}/selections`, { group: 'gone' });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    expect(made.body.posts).toBe(1);
    expect(llm.decide).not.toHaveBeenCalled();
    expect(jev.texts).toEqual([]);

    const { body } = await call<{ selection: Record<string, any> }>('GET', `/api/selections/${made.body.selectionId}`);
    const s = body.selection;
    expect(s.collection.id).toBe(first.collectionId);
    expect(s.costUsd).toBe(0);
    expect(s.stages).toMatchObject({ read: 8, kept: 1 });
    expect(s.fromChanges).toMatchObject({ group: 'gone', posts: 1, earlier: { id: first.collectionId }, later: { id: later }, deleted: { earlier: false, later: false } });
    expect(s.snapshot.criteria.topicStatement.origin).toBe('unknown');
    // It has no thresholds that could have kept too little.
    expect(selectionWarnings({ ...s, stages: { ...s.stages, kept: 0 } } as never, 'finished')).toEqual([]);

    // It asks no other criteria, and works where a selection from findings does.
    expect((await call('POST', `/api/selections/${made.body.selectionId}/preview`, {})).body.error).toContain('group of a comparison');
    const check = await call('POST', `/api/selections/${made.body.selectionId}/scope-checks`, { question: 'Who?', columns: [] });
    expect([check.status, check.body.error]).toEqual([400, expect.stringContaining('group of a comparison')]);
    const analysisId = await ask(made.body.selectionId);
    const exported = await app.inject({ method: 'GET', url: `/api/analyses/${analysisId}/export?files=method.md` });
    const files = exported.rawPayload;
    const note = exported.headers['content-type']!.toString().includes('zip') ? unzip(files)['method.md']! : exported.body;
    expect(note).toContain('No longer returned by Telegram: 1 post of the comparison');
    expect(note).toContain('The app can’t know why');

    await remove('collections', later);
    const after = await call<{ selection: Record<string, any> }>('GET', `/api/selections/${made.body.selectionId}`);
    expect(after.body.selection.fromChanges.deleted).toEqual({ earlier: false, later: true });
    expect(after.body.selection.fromChanges.later.name).toBeTruthy();
  });
});

describe('what two selections kept', () => {
  const selectionsOf = async (url: string) => (await call<{ changes: Changes; selections: SelectionChoices }>('GET', url)).body.selections;

  it('splits what is now kept into new, edited and judged otherwise, where both asked the same', async () => {
    const { url } = await pair();
    const choices = await selectionsOf(url);
    const [first, second] = [choices.earlier[0]!.id, choices.later[0]!.id];
    expect(choices.later[0]!.refreshOf).toBe(first);

    const { body } = await call<{ selections: SelectionChanges }>('GET', `${url}/selections?first=${first}&second=${second}`);
    const got = body.selections;

    expect(got.sameQuestion).toBe(true);
    expect(got.differs).toEqual([]);
    expect(got.groups).toMatchObject({ 'now-new': 1, 'now-edited': 0, 'now-otherwise': 0, 'lost-gone': 1, 'lost-otherwise': 0 });
    expect(got.comments).toEqual([null, null]);
    const kept = await list(url, `group=now-new&first=${first}&second=${second}`);
    expect(kept.page.posts.map((p) => p.msgId)).toEqual([9]);
    const made = await call<{ selectionId: string }>('POST', `${url}/selections`, { group: 'lost-gone', first, second });
    expect(made.status, JSON.stringify(made.body)).toBe(201);

    // The same question with another threshold: what is kept may differ for that reason, so it is named.
    const { snapshot } = rows<{ snapshot: string }>('SELECT snapshot FROM selections WHERE id = ?', second)[0]!;
    const changed = JSON.parse(snapshot);
    changed.thresholds.minSignal = { origin: 'recorded', recorded: 0.123 };
    getDb().prepare('UPDATE selections SET snapshot = ? WHERE id = ?').run(JSON.stringify(changed), second);
    const other = (await call<{ selections: SelectionChanges }>('GET', `${url}/selections?first=${first}&second=${second}`)).body.selections;
    expect(other.sameQuestion).toBe(true);
    expect(other.differs.map((f) => f.key)).toEqual(['thresholds.minSignal']);

    // One without criteria asked nothing that could be compared.
    const byHand = (await call<{ selections: SelectionChanges }>('GET', `${url}/selections?first=${made.body.selectionId}&second=${second}`)).body.selections;
    expect(byHand).toMatchObject({ sameQuestion: false, asked: 'no_criteria', groups: null, differs: [] });

    // What one didn't record makes no difference of its own: it isn't known, also for a stand-in that differs.
    changed.wording = { origin: 'unknown' };
    changed.criteria.topicStatement = { origin: 'reconstructed', reconstructed: 'Something else.', from: 'the project' };
    getDb().prepare('UPDATE selections SET snapshot = ? WHERE id = ?').run(JSON.stringify(changed), second);
    const open = (await call<{ selections: SelectionChanges }>('GET', `${url}/selections?first=${first}&second=${second}`)).body.selections;
    expect(open).toMatchObject({ asked: 'unknown', sameQuestion: false, groups: null });
    expect(open.differs.find((f) => f.key === 'criteria.topicStatement')?.status).toBe('unknown');

    // Stand-ins that are equal prove nothing either: the page says that what isn't recorded is below, so it is.
    const { snapshot: whole } = rows<{ snapshot: string }>('SELECT snapshot FROM selections WHERE id = ?', first)[0]!;
    const topic = JSON.parse(whole).criteria.topicStatement;
    for (const [id, base] of [[first, JSON.parse(whole)], [second, JSON.parse(snapshot)]] as const) {
      base.criteria.topicStatement = { origin: 'reconstructed', reconstructed: topic.recorded, from: 'the project' };
      getDb().prepare('UPDATE selections SET snapshot = ? WHERE id = ?').run(JSON.stringify(base), id);
    }
    const standIns = (await call<{ selections: SelectionChanges }>('GET', `${url}/selections?first=${first}&second=${second}`)).body.selections;
    expect(standIns.asked).toBe('unknown');
    expect(standIns.differs.map((f) => [f.key, f.status])).toEqual([['criteria.topicStatement', 'unknown']]);

    const refused = await call<{ error: string }>('GET', `${url}/posts?group=now-new&first=${first}&second=${second}`);
    expect(refused.body.error).toContain('It isn’t known whether the two asked the same');
  });
});
