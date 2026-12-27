import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AnalysisBody } from '../src/client/questions/AnalysisBody.js';
import { commentsApp } from './helpers/commentsApp.js';
import { seedSelection } from './helpers/commentedSelection.js';
import { fakeGateway } from './helpers/fakeGateway.js';
import { answersOf, captureOutput, leaks, type Looked } from './helpers/privacyOracle.js';
import { unzip } from './helpers/unzip.js';
import { makeZip } from '../src/server/export/zip.js';
import { wholeApp } from './helpers/wholeApp.js';

/** After an analysis, a trial and an export of comments, nobody's name, username or account number is anywhere (#119, #125). */

interface Request {
  system: string;
  user: string;
}
const models = vi.hoisted(() => ({ calls: [] as unknown[], broken: 0 }));

vi.mock('../src/server/llm.js', async (original) => ({
  ...(await original<object>()),
  listModels: vi.fn(async () => ({ chat: [], decisions: [] })),
  chat: vi.fn(async (request: Request & { model: string }) => {
    models.calls.push(request);
    const of = { model: request.model, usage: { inputTokens: 100, outputTokens: 50, costUsd: 0.001 } };
    const body = JSON.parse(request.user.split('\n\nYour previous')[0]!) as { posts?: any; sets?: { set: number }[] };
    if (Array.isArray(body.posts)) {
      // Now and then nothing readable comes, so that what is said about it is looked into too.
      if (models.broken > 0) return models.broken--, { ...of, text: 'no' };
      const findings = body.posts.flatMap((p: any) =>
        (p.comments ?? []).filter((c: any) => !c.context).slice(0, 8).map((c: any) => ({ post: p.post, comment: c.comment, quote: c.text, translation: c.text, values: { who: `commenter 1 and ${c.by}` } })),
      );
      return { ...of, text: JSON.stringify({ findings }) };
    }
    const answer = body.sets
      ? { sets: body.sets.map((s) => ({ set: s.set, same: [] })) }
      : request.system.includes('"groups"')
        ? { groups: [] }
        : { sections: [{ title: '', statements: [{ text: 'A.', findings: [1] }] }] };
    return { ...of, text: JSON.stringify(answer) };
  }),
}));

let t: Awaited<ReturnType<typeof commentsApp>>;
const gateway = fakeGateway();
let output: ReturnType<typeof captureOutput>;
let looked: Looked;
let analysisId: string;
let setId: string;
/** The files of the comment set’s ZIP. */
let setFiles: Record<string, string>;
let onlyOf: number;
/** What holds findings: the table's page, the list's answer and every file of the ZIP. */
let tables: Record<string, string>;

beforeAll(async () => {
  output = captureOutput();
  t = await commentsApp(wholeApp, { llm: { maxConcurrency: 1 } });
  gateway.install();
  (await import('../src/server/secrets.js')).setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
  const database = path.join(t.tmp, 'db.sqlite');
  const { selectionId } = await seedSelection(t.fake, [
    { username: 'harbour', tgId: '100', posts: [{ msgId: 1, comments: 150, thread: { size: 150 } }, { msgId: 2, comments: 8, thread: { size: 8 } }, { msgId: 3, comments: 'none' }] },
  ]);
  ({ setId } = await t.fetchComments(selectionId, { perPost: 500 }));
  const columns = [{ name: 'who', description: '', type: 'text', values: [] }];
  const question = { question: 'What about the harbour?', columns, comments: { set: setId } };
  models.broken = 3;
  const first = (await t.json('POST', `/api/selections/${selectionId}/analyses`, question)).body;
  await t.ended(first.runId);
  analysisId = first.analysisId;
  const missing = await t.json('POST', `/api/analyses/${analysisId}/missing-parts`);
  if (missing.status === 202) await t.ended(missing.body.runId);
  await t.json('POST', `/api/selections/${selectionId}/question-estimate`, question);
  await t.ended((await t.json('POST', `/api/selections/${selectionId}/trials`, { ...question, draw: 1 })).body.runId);
  const rewrite = await t.json('POST', `/api/analyses/${analysisId}/rewrite`);
  await t.ended(rewrite.body.runId);

  // The same of only the posts with these comments: its snapshot, page, note and files name posts too.
  const narrowed = { ...question, comments: { set: setId, onlyPosts: true } };
  await t.json('POST', `/api/selections/${selectionId}/question-estimate`, narrowed);
  const only = (await t.json('POST', `/api/selections/${selectionId}/analyses`, narrowed)).body;
  await t.ended(only.runId);

  const found = await answersOf(t.app, database);
  const zip = (await t.app.inject({ method: 'GET', url: `/api/analyses/${analysisId}/export` })).rawPayload;
  const analysis = (await t.json('GET', `/api/analyses/${analysisId}`)).body.analysis;
  const list = (await t.json('GET', `/api/analyses/${analysisId}/findings`)).body.findings;
  const page = renderToStaticMarkup(createElement(AnalysisBody, { analysis, findings: list }));
  const onlyZip = (await t.app.inject({ method: 'GET', url: `/api/analyses/${only.analysisId}/export` })).rawPayload;
  const onlyAnalysis = (await t.json('GET', `/api/analyses/${only.analysisId}`)).body.analysis;
  onlyOf = onlyAnalysis.comments.onlyOf;
  const onlyPage = renderToStaticMarkup(createElement(AnalysisBody, { analysis: onlyAnalysis, findings: (await t.json('GET', `/api/analyses/${only.analysisId}/findings`)).body.findings }));
  tables = { page, list: JSON.stringify(list), ...unzip(zip) };
  const setZip = (await t.app.inject({ method: 'GET', url: `/api/comments/${setId}/export` })).rawPayload;
  setFiles = unzip(setZip);
  looked = {
    hidden: t.fake.hidden(),
    folder: t.tmp,
    database,
    answers: found.answers,
    output: output.text(),
    also: { page, export: zip, 'page of only those posts': onlyPage, 'export of only those posts': onlyZip, 'export of the comment set': setZip, 'requests to the models': JSON.stringify(models.calls), 'requests to the gateway': gateway.asked.map((r) => r.body).join('\n'), 'answers to every method': t.said.join('\n') },
  };
}, 120_000);
afterAll(async () => {
  vi.unstubAllGlobals();
  output.stop();
  await t.close();
});

describe('privacy after an analysis of comments', { timeout: 60_000 }, () => {
  it('has read comments, tried, written anew and exported', () => {
    expect(JSON.parse(tables.list!).filter((f: any) => f.comment).length).toBeGreaterThan(10);
    expect((models.calls as Request[]).some((c) => c.user.includes('"by":"commenter 3"'))).toBe(true);
    expect([...looked.answers.keys()].some((url) => /findings\/\d+\/post$/.test(url) && looked.answers.get(url)!.includes('"commenter":'))).toBe(true);
    expect(tables['findings.csv']).toContain('a commenter');
  });

  it('has looked at what names the writer is told: numbers within a post only, and counts beside statements', () => {
    const written = (models.calls as Request[]).filter((c) => c.user.includes('"commentSides"'));
    expect(written.length).toBeGreaterThan(0);
    const groups = JSON.parse(written[0]!.user).groups as { saidBy?: { underPost: number; numbers: number[] }[] }[];
    expect(groups.some((g) => g.saidBy)).toBe(true);
    // The posts of the request are numbered for it: no id of a post, and no number of the collection.
    for (const g of groups) for (const s of g.saidBy ?? []) expect(s.underPost).toBeLessThanOrEqual(2);
    expect(tables['findings.csv']).toContain('the comment: side towards the post');
    expect(looked.also!.page as string).toMatch(/>1 comment</);
  });

  it('asked one of only the posts with these comments too', () => {
    expect(onlyOf).toBe(3);
  });

  it('holds no name, username or number of anybody, and no key or hash outside the database', () => {
    expect(leaks(looked)).toEqual([]);
  });

  it('gives no commenter a number in a table, a list or a file, and none to the reconciler', () => {
    for (const [name, text] of Object.entries(tables)) expect(text.replaceAll('commenter 1 and ', ''), name).not.toMatch(/commenter\W{0,2}\d/i);
    // What a reader wrote of one in a value was taken out by code.
    expect(tables.list).not.toContain('commenter 1');
    for (const call of models.calls as Request[]) {
      const body = JSON.parse(call.user.split('\n\nYour previous')[0]!) as { posts?: unknown };
      if (!Array.isArray(body.posts)) expect(call.user).not.toMatch(/commenter \d/i);
    }
  });

  it('has no commenter by the collection’s number in any file of either export', () => {
    expect(Object.keys(setFiles).sort()).toEqual(['comments.csv', 'method.html', 'method.md', 'posts.csv']);
    for (const [name, text] of [...Object.entries(setFiles), ...Object.entries(tables)]) expect(text.replaceAll('commenter 1 and ', ''), name).not.toMatch(/Commenter \d/);
  });

  it('would find a name in any file of the two exports', async () => {
    const who = looked.hidden.find((w) => w.kind === 'person' && w.roles.has('sender'))!;
    const analysisFiles = unzip((await t.app.inject({ method: 'GET', url: `/api/analyses/${analysisId}/export` })).rawPayload);
    for (const files of [setFiles, analysisFiles]) {
      for (const planted of Object.keys(files)) {
        const zip = await makeZip(
          Object.entries(files).map(([name, text]) => ({ name, data: Buffer.from(name === planted ? `${text} ${who.name}` : text) })),
          new Date('2026-01-01T00:00:00Z'),
        );
        expect(leaks({ ...looked, also: { export: zip } }).map((l) => l.place), planted).toContain('export');
      }
    }
  }, 60_000);

  it('would find a name in what an analysis stores and writes out', async () => {
    const who = looked.hidden.find((w) => w.kind === 'person' && w.roles.has('sender'))!;
    const d = new DatabaseSync(looked.database);
    const before = d.prepare('SELECT id, translation FROM findings WHERE analysis_id = ? AND number = 1').get(analysisId) as { id: number; translation: string };
    d.prepare('UPDATE findings SET translation = ? WHERE id = ?').run(who.name, before.id);
    const zip = (await t.app.inject({ method: 'GET', url: `/api/analyses/${analysisId}/export` })).rawPayload;
    const found = leaks({ ...looked, also: { export: zip } }).map((l) => l.place);
    d.prepare('UPDATE findings SET translation = ? WHERE id = ?').run(before.translation, before.id);
    d.close();
    expect(found).toEqual(expect.arrayContaining(['export', 'table findings']));
  });
});
