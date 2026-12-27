import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { commentsApp } from './helpers/commentsApp.js';
import { seedSelection } from './helpers/commentedSelection.js';
import { fakeGateway } from './helpers/fakeGateway.js';
import { answersOf, captureOutput, leaks } from './helpers/privacyOracle.js';
import { wholeApp } from './helpers/wholeApp.js';

/** A selection that has both a question (#67) and comments (#69): what each does to the other. */

/** Everything that was sent to a model. */
const sent = vi.hoisted(() => [] as string[]);

vi.mock('../src/server/llm.js', async (original) => ({
  ...(await original<object>()),
  listModels: vi.fn(async () => ({ chat: [], decisions: [] })),
  // A reader quotes the start of every post; the answer is one statement.
  chat: vi.fn(async (request: { model: string; user: string }) => {
    const { model, user } = request;
    sent.push(JSON.stringify(request));
    const usage = { inputTokens: 1, outputTokens: 1, costUsd: 0 };
    const posts = (JSON.parse(user.split('\n\nYour previous')[0]!) as { posts?: { post: number; text: string }[] }).posts;
    const text = Array.isArray(posts)
      ? { findings: posts.map((p) => ({ post: p.post, quote: p.text, translation: p.text, values: {} })) }
      : { sections: [{ title: '', statements: [{ text: 'A.', findings: [] }] }] };
    return { model, usage, text: JSON.stringify(text) };
  }),
}));

let t: Awaited<ReturnType<typeof commentsApp>>;
let output: ReturnType<typeof captureOutput>;
/** Jev, who judges the comments of a fetch once a key is there. */
const gateway = fakeGateway();
beforeAll(async () => {
  output = captureOutput();
  t = await commentsApp(wholeApp);
  gateway.install();
  (await import('../src/server/secrets.js')).setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
});
afterAll(async () => {
  vi.unstubAllGlobals();
  output.stop();
  await t.close();
});

let next = 0;
/** A selection with one question asked of it and one comment set fetched for it. */
async function both() {
  const n = ++next;
  const made = await seedSelection(t.fake, [
    { username: `mole${n}`, tgId: `${300 + n}`, posts: [{ msgId: 1, comments: 2, thread: { size: 2 } }, { msgId: 2, comments: 'none' }] },
  ]);
  const asked = await t.json('POST', `/api/selections/${made.selectionId}/analyses`, { question: 'Who speaks of the harbour?' });
  expect(asked.status, JSON.stringify(asked.body)).toBe(202);
  const run = await t.ended(asked.body.runId);
  expect(run.status, run.error).toBe('done');
  const fetched = await t.fetchComments(made.selectionId);
  return { ...made, analysisId: asked.body.analysisId as string, setId: fetched.setId, fetched };
}
/** A trial of a question on the selection. */
async function tried(selectionId: string) {
  const trial = await t.json('POST', `/api/selections/${selectionId}/trials`, { question: 'Who speaks of the pier?', draw: 1 });
  expect(trial.status, JSON.stringify(trial.body)).toBe(202);
  expect((await t.ended(trial.body.runId)).status).toBe('done');
}
/** Every row of every table, by the table's name; tables without a row are left out. */
async function rowsOf(): Promise<Record<string, string[]>> {
  const d = (await import('../src/server/db.js')).getDb();
  const tables = d.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> 'run_posts'").all().map((r) => String(r.name));
  return Object.fromEntries(
    tables
      .map((name) => [name, d.prepare(`SELECT * FROM "${name}"`).all().map((row) => JSON.stringify(row)).sort()] as const)
      .filter(([, rows]) => rows.length > 0),
  );
}
const remove = async (url: string) => {
  const { body } = await t.json('GET', `${url}/deletion`);
  return { list: body.list, res: await t.json('DELETE', url, { token: body.token }) };
};

/** A digest of the selection's project, with words of the test in it. */
async function digestSaying(projectId: string, words: string) {
  const db = await import('../src/server/db.js');
  return db.createDigest({
    projectId,
    runId: null,
    title: words,
    subtitle: '',
    summary: '',
    html: `<html><head><style></style></head><body><article><header></header><p>${words}</p>\n</article></body></html>`,
    doc: { title: words, subtitle: '', summary: '', themes: [], sections: [], notable: [] },
    meta: { projectName: '', topicStatement: '', windowFrom: '', windowTo: '', channelsCount: 1, postsConsidered: 1, postsInDigest: 1, models: { writer: 'w', filter: null, jev: null }, costUsd: 0, generatedAt: '', depth: 1 },
  }).id;
}

describe('a selection with a question and comments', () => {
  it('names both when it is deleted, and takes both', async () => {
    const one = await both();
    const { list, res } = await remove(`/api/selections/${one.selectionId}`);
    expect(list.analyses).toHaveLength(1);
    expect(list.commentSets).toEqual([{ id: one.setId, createdAt: expect.any(String), comments: 2 }]);
    expect(res.status).toBe(200);
    expect((await t.json('GET', `/api/analyses/${one.analysisId}`)).status).toBe(404);
    expect((await t.json('GET', `/api/comments/${one.setId}`)).status).toBe(404);
  });

  it('keeps the comments when the question is deleted, and the question when the comments are', async () => {
    const one = await both();
    const gone = await remove(`/api/analyses/${one.analysisId}`);
    expect(gone.list.commentSets).toBeUndefined();
    expect(gone.res.status).toBe(200);
    expect((await t.json('GET', `/api/comments/${one.setId}`)).status).toBe(200);
    const two = await both();
    expect((await remove(`/api/comments/${two.setId}`)).res.status).toBe(200);
    expect((await t.json('GET', `/api/analyses/${two.analysisId}`)).status).toBe(200);
  });

  it.each([
    ['selection', ['collection_channels', 'collection_keys', 'collection_posts', 'collections', 'projects', 'run_events', 'runs']],
    ['collection', ['projects', 'run_events', 'runs']],
    ['project', []],
  ] as const)('leaves nothing of a deleted %s but what stays by design, and all of another', async (kind, stays) => {
    await both();
    const before = await rowsOf();
    const one = await both();
    await tried(one.selectionId);
    const filled = Object.keys(await rowsOf());
    expect(filled).toEqual(expect.arrayContaining(['analyses', 'analysis_parts', 'findings', 'trials', 'comment_sets', 'comment_posts', 'comments', 'commenters']));
    const { list, res } = await remove(`/api/${kind}s/${one[`${kind}Id`]}`);
    expect(res.status).toBe(200);
    expect(list).toMatchObject({ analyses: [{ findings: 2 }], commentSets: [{ comments: 2 }], trials: 1 });
    const after = await rowsOf();
    expect(after).toMatchObject(Object.fromEntries(Object.entries(before).map(([name, rows]) => [name, expect.arrayContaining(rows)])));
    expect(Object.keys(after).filter((name) => after[name]!.length > (before[name]?.length ?? 0)).sort()).toEqual(stays);
  });

  it('says of each run what was deleted: with the selection, not also what went along', async () => {
    const one = await both();
    await remove(`/api/selections/${one.selectionId}`);
    const runs = (await t.json('GET', '/api/runs')).body.runs as { id: string; kind: string; deleted?: string[] }[];
    const of = (kind: string) => runs.find((r) => r.kind === kind)!;
    expect(of('question').deleted).toEqual(['selection']);
    expect(of('comments').deleted).toEqual(['selection']);
  });

  it('can fetch comments for a selection chosen from its findings', async () => {
    const one = await both();
    const chosen = await t.json('POST', `/api/analyses/${one.analysisId}/selection`, { filter: '' });
    expect(chosen.status, JSON.stringify(chosen.body)).toBe(201);
    const again = await t.fetchComments(chosen.body.selectionId);
    expect(again.run.status).toBe('done');
    expect(again.set.comments).toBe(2);
    expect(again.set.posts[0].reaction.judged).toBe(2);
  });

  it('shows nobody of the comments in a question, a trial, a prompt or an export, nor to a model', async () => {
    const one = await both();
    await tried(one.selectionId);
    expect((await t.json('POST', '/api/prompts', { name: 'Harbour voices', fromAnalysis: one.analysisId })).status).toBe(201);
    await digestSaying(one.projectId, 'The harbour.');
    const database = path.join(t.tmp, 'db.sqlite');
    const { answers, unreached } = await answersOf(t.app, database, /analyses|trials|prompts|question-form|made-from|export/);
    // Every part was read, so there are no missing ones; and no analysis of the line came before, so
    // what changed has no price and no text has two versions (tests/findingNews.comments.api.test.ts).
    expect(unreached).toEqual(['/api/analyses/:id/missing-parts', '/api/analyses/:id/news/versions', '/api/analyses/:id/news/answer']);
    expect([...answers].filter(([url, body]) => url.endsWith('/export') && body.includes('Method note')).length).toBeGreaterThanOrEqual(2);
    expect(sent.length).toBeGreaterThan(0);
    expect(leaks({ hidden: t.fake.hidden(), folder: t.tmp, database, answers, output: output.text(), also: { 'sent to a model': [...sent, ...gateway.asked.map((r) => r.body)].join('\n') } })).toEqual([]);
  }, 60_000);
});

describe('the oracle for privacy and an export', () => {
  it('looks into the files of the ZIP, where packed bytes hide everything', async () => {
    const one = await both();
    const who = t.fake.hidden().find((w) => w.kind === 'person' && w.roles.has('sender'))!;
    const database = path.join(t.tmp, 'db.sqlite');
    const d = (await import('../src/server/db.js')).getDb();
    const places = async (answers: Map<string, string>) => leaks({ hidden: t.fake.hidden(), folder: t.tmp, database, answers, output: '' }).map((l) => l.place);
    const digestId = await digestSaying(one.projectId, `by ${who.name}`);
    d.prepare('UPDATE findings SET quote = ? WHERE analysis_id = ?').run(`by ${who.name}`, one.analysisId);
    const { answers } = await answersOf(t.app, database, /export/);
    const found = await places(answers);
    d.prepare('DELETE FROM findings WHERE analysis_id = ?').run(one.analysisId);
    d.prepare('DELETE FROM digests WHERE id = ?').run(digestId);
    expect(found).toContain(`GET /api/analyses/${one.analysisId}/export`);
    expect(found).toContain(`GET /api/digests/${digestId}/export`);
  }, 60_000);
});
