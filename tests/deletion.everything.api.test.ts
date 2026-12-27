import { beforeAll, describe, expect, it, vi } from 'vitest';
import { app, asks, call, llm, madeOf, refresh } from './helpers/refreshApp.js';
import { ask, goOn, job, message, report, rows, telegram, walk } from './helpers/refreshWorld.js';
import type { Deletion } from '../src/shared/deletion.js';
import { wholeApp } from './helpers/wholeApp.js';

asks(wholeApp);

/** One of everything; each original is deleted in turn, and what stays is still there to be read (#165). */

vi.mock('../src/server/comments/mtproto.js', () => ({
  mtprotoComments: () => ({
    findChannel: async (username: string) => ({ tgId: username === 'alpha' ? '11' : '12' }),
    readBlock: async (_channel: unknown, _postId: number, { limit }: { limit: number }) => {
      const comment = { msgId: 900, date: 1_790_000_000, text: 'A good day for the harbour.', reactions: 0, replyTo: null, place: 1, sender: { kind: 'admin' as const } };
      return { count: 1, comments: limit ? [comment] : [], offsetRank: 0, length: 1, lastId: 900, older: false };
    },
  }),
}));

beforeAll(() => {
  const chat = vi.mocked(llm.chat).getMockImplementation()!;
  vi.mocked(llm.chat).mockImplementation(async (o) => {
    if (!o.system?.includes('Two readings of the same question')) return chat(o);
    const usage = { inputTokens: 100, outputTokens: 30, costUsd: 0.002 };
    return { model: o.model, usage, text: JSON.stringify({ sections: [{ title: 'News', statements: [{ text: 'Something changed.', findings: [] }] }] }) };
  });
});

const ids = (table: string) => rows<{ id: string }>(`SELECT id FROM ${table}`).map((r) => r.id);

/** The addresses of every page and export of what is there now. */
function everyAddress(): string[] {
  const urls = ['/api/projects', '/api/runs', '/api/digests'];
  for (const id of ids('projects')) urls.push(`/api/projects/${id}`, `/api/projects/${id}/collections`, `/api/projects/${id}/analyses`);
  for (const id of ids('collections')) {
    urls.push(`/api/collections/${id}`, `/api/collections/${id}/posts`, `/api/collections/${id}/line`, `/api/collections/${id}/changes`);
  }
  for (const id of ids('selections')) {
    urls.push(`/api/selections/${id}`, `/api/selections/${id}/posts`, `/api/selections/${id}/analyses`, `/api/selections/${id}/comments`, `/api/selections/${id}/made-for`);
  }
  for (const id of rows<{ id: string }>("SELECT id FROM analyses WHERE kind = 'question'").map((r) => r.id)) urls.push(`/api/analyses/${id}`, `/api/analyses/${id}/findings`, `/api/analyses/${id}/news`);
  for (const id of rows<{ id: string }>("SELECT id FROM analyses WHERE kind = 'question' AND status = 'done'").map((r) => r.id)) urls.push(`/api/analyses/${id}/export`);
  for (const id of ids('digests')) urls.push(`/api/digests/${id}`, `/api/digests/${id}/export`, `/api/digests/${id}/html`, `/api/digests/${id}/made-from`);
  for (const id of ids('comment_sets')) urls.push(`/api/comments/${id}`, `/api/comments/${id}/export`);
  for (const id of ids('runs')) urls.push(`/api/runs/${id}`);
  for (const id of ids('refreshes')) urls.push(`/api/refreshes/${id}`);
  return urls;
}

async function everythingOpens() {
  const urls = everyAddress();
  for (const url of urls) {
    const res = await app.inject({ method: 'GET', url });
    expect(res.statusCode, `${url} ${res.body.slice(0, 300)}`).toBe(200);
  }
  expect(rows('PRAGMA foreign_key_check')).toEqual([]);
}

async function listOf(what: string, id: string) {
  const { status, body } = await call<Deletion>('GET', `/api/${what}/${id}/deletion`);
  expect(status, JSON.stringify(body)).toBe(200);
  return body;
}

async function drop(what: string, id: string) {
  const { token, list } = await listOf(what, id);
  const res = await app.inject({ method: 'DELETE', url: `/api/${what}/${id}`, payload: { token } });
  expect(res.statusCode, res.body).toBe(200);
  await everythingOpens();
  return list;
}

/** Two walks, and everything that can be made of them. */
async function everything() {
  const one = await walk();
  telegram.channels[1]!.posts.push(message(4, report(9)));
  const two = await walk(one.projectId);
  const questionId = await ask(one.selectionId);
  const found = await call<{ selectionId: string }>('POST', `/api/analyses/${questionId}/selection`, { filter: '' });
  expect(found.status, JSON.stringify(found.body)).toBe(201);
  await job(`/api/selections/${one.selectionId}/digests`);
  await job(`/api/selections/${one.selectionId}/comments`);
  const gate = (await job(`/api/selections/${one.selectionId}/selections`, { criteria: { coverage: ['the gate'] }, name: 'Gate' })).run.selectionId!;
  await job(`/api/projects/${one.projectId}/merge`, { collections: [{ id: one.collectionId, name: 'Spring' }, { id: two.collectionId, name: 'Summer' }] });
  const combined = (await job('/api/combine', { first: one.selectionId, second: two.selectionId, operation: 'either', names: ['Spring', 'Summer'] })).run;
  await ask(combined.selectionId!);
  telegram.channels[1]!.posts.push(message(5, report(11), 0));
  let refreshed = await refresh(one.collectionId);
  if (refreshed.state === 'asking') refreshed = await goOn(refreshed);
  expect(refreshed.state, JSON.stringify(refreshed.steps)).toBe('done');
  const group = await call<{ selectionId: string }>('POST', `/api/changes/${one.collectionId}/${madeOf(refreshed, 'collection')}/selections`, { group: 'same' });
  expect(group.status, JSON.stringify(group.body)).toBeLessThan(300);
  const again = madeOf(refreshed, 'analysis');
  await job(`/api/analyses/${again}/news/answer`);
  return {
    again,
    ...one,
    second: two.collectionId,
    questionId,
    gate,
    foundId: found.body.selectionId,
    groupId: group.body.selectionId,
    combinedId: combined.selectionId!,
    refreshedId: madeOf(refreshed, 'collection'),
  };
}

describe('deleting, with one of everything in the project', () => {
  it('says what was made from each original and stays, and leaves all of it readable', async () => {
    const w = await everything();
    await everythingOpens();

    await drop('comments', ids('comment_sets')[0]!);

    const digest = rows<{ id: string }>('SELECT g.id FROM digests g JOIN analyses a ON a.id = g.analysis_id WHERE a.selection_id = ?', w.selectionId)[0]!.id;
    expect((await app.inject({ method: 'DELETE', url: `/api/digests/${digest}` })).statusCode).toBeLessThan(300);
    await everythingOpens();

    const question = await drop('analyses', w.questionId);
    expect(question).toMatchObject({ refreshes: 1, tookOver: 1, comparedWith: 1 });
    expect(question.changeAnswers).toBeUndefined();
    // The written answer stays with the newer analysis and says that the earlier one is gone.
    const news = await call<{ answers: { sinceDeleted: boolean }[] }>('GET', `/api/analyses/${w.again}/news`);
    expect(news.body.answers).toMatchObject([{ sinceDeleted: true }]);

    const gate = await drop('selections', w.gate);
    expect(gate.refreshes).toBe(1);
    expect(gate.tookOver).toBeUndefined();

    const first = await drop('collections', w.collectionId);
    expect(first.refreshes).toBe(1);
    expect(first.mergedInto!.length).toBeGreaterThan(0);
    // The combination is in the merged collection, the group of the comparison in the refreshed one.
    expect(first.builtOn!.map((b) => b.id).sort()).toEqual([w.combinedId, w.groupId].sort());

    const second = await drop('collections', w.second);
    expect(second.refreshes).toBeUndefined();
    const third = await drop('collections', w.refreshedId);
    expect(third.changeAnswers).toBe(1);
    expect(third.comparedWith).toBeUndefined();
    for (const id of ids('collections')) await drop('collections', id);
    await drop('projects', w.projectId);
    expect(ids('collections')).toEqual([]);
    // Some twenty jobs and some hundred pages.
  }, 60_000);
});
