import fs from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { channel, loadPipeline, patchedConfig, setWorld, waitForRun, type Pipeline, type World } from '../fixtures/bubble.js';
import { staged } from '../fixtures/staged.js';
import { parseCsv } from '../helpers/parseCsv.js';
import { unzip } from '../helpers/unzip.js';
import type { AnalysisView, FindingView } from '../../src/shared/questions.js';
import { appOf, noCheck } from '../helpers/appOf.js';

/**
 * A day that a model got wrong, from the stored finding to the page's answers, the export and the
 * requests of the written answer (#150). The posts and days are invented.
 */

fs.writeFileSync(
  process.env.CONFIG_PATH!,
  patchedConfig([
    ["readerModel: ''", 'readerModel: test/reader'],
    ["reconcilerModel: ''", 'reconcilerModel: test/reconciler'],
  ]),
);

const POSTS: [text: string, when: string, what: string][] = [
  ['The dock workers began their strike on 22 December.', '2025-12-22 (22 December)', 'A strike began.'],
  ['تجمع کارگران بندر در روز ۵ دی برگزار شد و پلیس حاضر بود.', '2026-11-26 (۵ دی)', 'Workers gathered.'],
  ['The port authority says the vote is set for 5 January next.', '2027-01-05 (5 January)', 'A vote is set.'],
  ['The harbour master said the gate will close on 9 January for repairs.', '', 'The gate closes on 2019-01-09.'],
  ['The ferry company cancelled the night crossing last week.', 'last week (post of 2026-12-28)', 'A crossing was cancelled.'],
];
const WRONG = ['2025-12-22', '2026-11-26', '2019-01-09'];

const world: World = {
  channels: { alpha: channel('1', 'alpha', 'Alpha'), beta: channel('2', 'beta', 'Beta') },
  similar: { alpha: ['beta'], beta: [] },
  posts: { alpha: POSTS.slice(0, 3).map(([text]) => ({ text, views: 1000 })), beta: POSTS.slice(3).map(([text]) => ({ text, views: 1000 })) },
};

const COLUMNS = [
  { name: 'what happened', description: 'the event', type: 'text' },
  { name: 'when', description: 'the day', type: 'text' },
];

let db: Pipeline['db'];
let app: FastifyInstance;
let selectionId = '';
let reconciled: string[] = [];
const usage = { inputTokens: 100, outputTokens: 50, costUsd: 0.001 };

beforeAll(async () => {
  const pipeline = await loadPipeline();
  db = pipeline.db;
  const { registerQuestions } = await import('../../src/server/questions/routes.js');
  const { registerFindings } = await import('../../src/server/questions/findingRoutes.js');
  const { registerTrials } = await import('../../src/server/questions/trialRoutes.js');
  const { registerExport } = await import('../../src/server/export/routes.js');
  app = appOf(registerQuestions(noCheck), registerFindings, registerTrials, registerExport);
  (await import('../../src/server/secrets.js')).setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
  setWorld(world);
  const fallback = vi.mocked(pipeline.llm.chat).getMockImplementation()!;
  vi.mocked(pipeline.llm.chat).mockImplementation(async (opts) => {
    if (opts.model !== 'test/reader' && opts.model !== 'test/reconciler') return fallback(opts);
    const req = JSON.parse(opts.user);
    if (opts.model === 'test/reconciler') reconciled.push(opts.user);
    const answer =
      opts.model === 'test/reader'
        ? {
            findings: req.posts.map((p: { post: number; text: string }) => {
              const [text, when, what] = POSTS.find(([t]) => t === p.text)!;
              return { post: p.post, quote: text, translation: `In English: ${what}`, values: Object.fromEntries(req.columns.map((c: { name: string }) => [c.name, c.name === 'when' ? when : c.name === 'who' ? 'the harbour' : what])) };
            }),
          }
        : await staged(req, (r) => ({
            sections: [{ title: 'What happened', statements: [{ text: 'Things happened.', findings: r.findings.map((f: { finding: number }) => f.finding) }] }],
            groups: [],
            names: [],
          }));
    return { model: opts.model, usage, text: JSON.stringify(answer) };
  });
  const project = db.createProject({
    name: 'Harbour marks',
    brief: { description: 'd', answers: [], keywords: [], topicStatement: 'harbour life', coverage: ['docks'], sections: ['What happened'], sourceNote: '', filterRules: [] },
    seeds: [world.channels.alpha!].map(({ tgId, username, title, participants }) => ({ tgId, username, title, participants })),
    settings: { depth: 2, lookbackHours: 720, postsPerChannel: 100, maxChannelsTotal: 20, maxSimilarPerChannel: 5, language: 'en' },
  });
  selectionId = (await waitForRun(db, (await pipeline.startRun(project.id)).runId)).selectionId!;
  db.getDb().prepare('UPDATE collection_posts SET date = ?').run(Date.parse('2026-12-28T10:00:00Z') / 1000);
});

const get = async <T>(url: string) => (await app.inject({ method: 'GET', url })).json() as T;
const analysisOf = async (id: string) => (await get<{ analysis: AnalysisView }>(`/api/analyses/${id}`)).analysis;
const findingsOf = async (id: string) => (await get<{ findings: FindingView[] }>(`/api/analyses/${id}/findings`)).findings;
const byWhat = (all: FindingView[], what: string) => all.find((f) => f.values[0]!.value === what)!;

async function ask(columns: object[] = COLUMNS) {
  const res = await app.inject({ method: 'POST', url: `/api/selections/${selectionId}/analyses`, payload: { question: 'What happened?', columns } });
  expect(res.statusCode, res.body).toBe(202);
  await waitForRun(db, res.json().runId);
  return res.json().analysisId as string;
}

async function exported(id: string) {
  const res = await app.inject({ method: 'GET', url: `/api/analyses/${id}/export` });
  const files = unzip(res.rawPayload);
  return { csv: parseCsv(files['findings.csv']!), method: files['method.md']!, answer: files['answer.md']! };
}

let marked = '';

describe('an analysis with wrong days', () => {
  beforeAll(async () => {
    reconciled = [];
    marked = await ask();
  });

  it('marks them beside what the model wrote, which stays', async () => {
    const all = await findingsOf(marked);
    const strike = byWhat(all, 'A strike began.');
    expect(strike.values[1]!.value).toBe('2025-12-22 (22 December)');
    expect(strike.dayMarks).toMatchObject([{ column: 1, rule: 'year', words: '22 December' }]);
    expect(byWhat(all, 'Workers gathered.').dayMarks).toMatchObject([{ rule: 'converted', expected: ['2026-12-26', '2027-12-26'] }]);
    expect(byWhat(all, 'The gate closes on 2019-01-09.').dayMarks).toMatchObject([{ column: 0, rule: 'year' }]);
    expect(byWhat(all, 'A vote is set.')).not.toHaveProperty('dayMarks');
    expect(strike.verified).toBe(true);
  });

  it('never gives the written answer a marked day, but the post’s words', () => {
    expect(reconciled.length).toBeGreaterThan(0);
    const sent = reconciled.join('\n');
    for (const day of WRONG) expect(sent).not.toContain(day);
    expect(sent).toContain('"22 December"');
    expect(sent).toContain('۵ دی');
    expect(sent).toContain('The gate closes on 9 January.');
    expect(sent).toContain('2027-01-05 (5 January)');
  });

  it('marks them in a trial too', async () => {
    const res = await app.inject({ method: 'POST', url: `/api/selections/${selectionId}/trials`, payload: { question: 'What happened?', columns: COLUMNS, draw: 1 } });
    expect(res.statusCode, res.body).toBe(202);
    await waitForRun(db, res.json().runId);
    const { trial } = await get<{ trial: { findings: FindingView[] } }>(`/api/trials/${res.json().trialId}`);
    expect(byWhat(trial.findings, 'A strike began.').dayMarks).toMatchObject([{ column: 1, rule: 'year' }]);
  });

  it('exports the mark in its own column and in the method note', async () => {
    const { csv, method, answer } = await exported(marked);
    const at = csv[0]!.indexOf('day doesn’t fit the post');
    expect(at).toBeGreaterThan(0);
    const what = csv[0]!.indexOf('what happened');
    const row = csv.find((r) => r[what] === 'A strike began.')!;
    expect(row[at]).toMatch(/^when: The day doesn’t fit the post: it says 22 December without a year\./);
    expect(csv.find((r) => r[what] === 'A vote is set.')![at]).toBe('');
    expect(method).toContain('Marked: a day doesn’t fit the post');
    expect(answer).not.toContain('written before days were checked');
  });

  it('says of an older answer that it was written before, and writes it again with the checked days', async () => {
    expect((await analysisOf(marked)).answer!.daysChecked).toBe(true);
    // As an analysis made before this check was stored.
    db.getDb().prepare("UPDATE analyses SET answer = json_remove(answer, '$.daysChecked') WHERE id = ?").run(marked);
    expect((await exported(marked)).answer).toContain('This answer was written before days were checked');

    reconciled = [];
    const res = await app.inject({ method: 'POST', url: `/api/analyses/${marked}/rewrite` });
    await waitForRun(db, res.json().runId);
    for (const day of WRONG) expect(reconciled.join('\n')).not.toContain(day);
    expect((await analysisOf(res.json().analysisId)).answer!.daysChecked).toBe(true);
    expect((await analysisOf(marked)).answer!.daysChecked).toBeUndefined();
  });
});

describe('an analysis whose columns hold no days', () => {
  it('shows no mark, column or line', async () => {
    const id = await ask([{ name: 'who', description: 'who it is', type: 'text' }]);
    expect((await findingsOf(id)).filter((f) => 'dayMarks' in f)).toEqual([]);
    const { csv, method } = await exported(id);
    expect(csv[0]).not.toContain('day doesn’t fit the post');
    expect(method).not.toContain('a day doesn’t fit');
  });
});
