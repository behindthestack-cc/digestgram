import fs from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { channel, loadPipeline, patchedConfig, setWorld, waitForRun, type Pipeline, type World } from './fixtures/bubble.js';
import { staged } from './fixtures/staged.js';
import { appOf, noCheck } from './helpers/appOf.js';

/**
 * An analysis in which no day is wrong sends the same requests as v0.6.0, byte for byte (#150). The
 * file beside this one was recorded by running this test in a checkout of the tag v0.6.0 with
 * RECORD_DAYS set to its path. Never record it again from later code. The posts and days are invented.
 */

fs.writeFileSync(
  process.env.CONFIG_PATH!,
  patchedConfig([
    ["readerModel: ''", 'readerModel: test/reader'],
    ["reconcilerModel: ''", 'reconcilerModel: test/reconciler'],
  ]),
);

const RECORDED = 'tests/fixtures/days-0.6.0-requests.json';

/** Each post, the day it was posted, and the “when” a reader gives it. Every full day here is right, or can’t be told. */
const POSTS: [text: string, posted: string, when: string, what: string][] = [
  ['The dock workers began their strike on Tuesday, 22 December.', '2026-12-23', '2026-12-22 (Tuesday, 22 December)', 'A strike began.'],
  ['The port authority says the vote is set for 5 January next.', '2026-12-28', '2027-01-05 (5 January)', 'A vote is set.'],
  ['تجمع کارگران بندر در روز ۵ دی برگزار شد و پلیس حاضر بود.', '2026-12-28', '2026-12-26 (۵ دی)', 'Workers gathered.'],
  ['Крупный пожар на складе случился 30 декабря, сообщают власти.', '2027-01-02', '2026-12-30 (30 декабря)', 'A fire broke out.'],
  ['The keeper of the lighthouse has been held since 5 December 2019.', '2026-12-28', '2019-12-05 (5 December 2019)', 'A keeper is held.'],
  ['The ferry company cancelled the night crossing last week.', '2026-12-28', 'last week (post of 2026-12-28)', 'A crossing was cancelled.'],
  ['The harbour museum opened its new hall in 2019 to visitors.', '2026-12-28', '2019', 'A hall opened.'],
  ['Inspectors closed the eastern gate after the storm, officials said.', '2026-12-28', '2026-12-27', 'A gate was closed.'],
  ['گردهمایی دیگری در اسکله روز ۵ دی انجام شد و مردم آمدند.', '2026-12-28', '2026-12-26 (۵ دی)', 'People gathered.'],
];

const world: World = {
  channels: { alpha: channel('1', 'alpha', 'Alpha'), beta: channel('2', 'beta', 'Beta') },
  similar: { alpha: ['beta'], beta: [] },
  posts: {
    alpha: POSTS.slice(0, 5).map(([text]) => ({ text, views: 1000 })),
    beta: POSTS.slice(5).map(([text]) => ({ text, views: 1000 })),
  },
};

const COLUMNS = [
  { name: 'what happened', description: 'the event', type: 'text' },
  { name: 'when', description: 'the day, then the post’s words in brackets', type: 'text' },
  { name: 'kind', description: 'what it is', type: 'list', values: ['event', 'plan'] },
];

let db: Pipeline['db'];
let app: FastifyInstance;
let selectionId = '';
const requests: { model: string; system: string; user: string }[] = [];
const usage = { inputTokens: 100, outputTokens: 50, costUsd: 0.001 };

beforeAll(async () => {
  const pipeline = await loadPipeline();
  db = pipeline.db;
  const { registerQuestions } = await import('../src/server/questions/routes.js');
  app = appOf(registerQuestions(noCheck));
  (await import('../src/server/secrets.js')).setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
  setWorld(world);
  const fallback = vi.mocked(pipeline.llm.chat).getMockImplementation()!;
  vi.mocked(pipeline.llm.chat).mockImplementation(async (opts) => {
    if (opts.model !== 'test/reader' && opts.model !== 'test/reconciler') return fallback(opts);
    requests.push({ model: opts.model, system: opts.system!, user: opts.user });
    const req = JSON.parse(opts.user);
    const answer =
      opts.model === 'test/reader'
        ? {
            findings: req.posts.map((p: { post: number; text: string }) => {
              const [text, , when, what] = POSTS.find(([t]) => t === p.text)!;
              return { post: p.post, quote: text, translation: `In English: ${what}`, values: { 'what happened': what, when, kind: 'event' } };
            }),
          }
        : await staged(req, (r) => ({
            sections: [{ title: 'What happened', statements: [{ text: 'Things happened.', findings: r.findings.map((f: { finding: number }) => f.finding) }] }],
            groups: r.findings.length > 3 ? [[1, 2]] : [],
            names: [],
          }));
    return { model: opts.model, usage, text: JSON.stringify(answer) };
  });
  const project = db.createProject({
    name: 'Harbour days',
    brief: { description: 'd', answers: [], keywords: [], topicStatement: 'harbour life', coverage: ['docks'], sections: ['What happened'], sourceNote: '', filterRules: [] },
    seeds: [world.channels.alpha!].map(({ tgId, username, title, participants }) => ({ tgId, username, title, participants })),
    settings: { depth: 2, lookbackHours: 720, postsPerChannel: 100, maxChannelsTotal: 20, maxSimilarPerChannel: 5, language: 'en' },
  });
  selectionId = (await waitForRun(db, (await pipeline.startRun(project.id)).runId)).selectionId!;
  // The dates that the requests hold, the same on every day this runs.
  const set = db.getDb().prepare('UPDATE collection_posts SET date = ? WHERE text = ?');
  for (const [text, posted] of POSTS) set.run(Date.parse(`${posted}T10:00:00Z`) / 1000, text);
});

async function ask(body: object) {
  requests.length = 0;
  const res = await app.inject({ method: 'POST', url: `/api/selections/${selectionId}/analyses`, payload: body });
  expect(res.statusCode, res.body).toBe(202);
  await waitForRun(db, res.json().runId);
  return [...requests].sort((a, b) => (a.model + a.user < b.model + b.user ? -1 : 1));
}

describe('an analysis without a wrong day', () => {
  it('sends the requests that v0.6.0 sent', async () => {
    const sent = {
      timeline: await ask({ question: 'What happened at the harbour, and when?', columns: COLUMNS }),
      daysOnly: await ask({ question: 'When did things happen?', columns: [COLUMNS[1]] }),
    };
    if (process.env.RECORD_DAYS) fs.writeFileSync(process.env.RECORD_DAYS, `${JSON.stringify(sent, null, 1)}\n`);
    // More than the readers' and the writer's: the days went through grouping and checking too.
    expect(sent.timeline.length).toBeGreaterThan(3);
    expect(sent).toEqual(JSON.parse(fs.readFileSync(RECORDED, 'utf8')));
  });
});
