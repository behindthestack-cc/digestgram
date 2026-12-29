/** The script that measures a second reader, from the command line: its limit in dollars, on an invented database. */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { claudeStandIn } from './helpers/claudeStandIn.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-cheap-judge-'));
const config = path.join(dir, 'config.yaml');
let claude: ReturnType<typeof claudeStandIn>;
/** The requests to a chat model of OpenRouter. */
let chatted = 0;
const MODELS = [
  { id: 'test/dear', pricing: { prompt: '0.001', completion: '0.001' } },
  { id: 'test/free', pricing: { prompt: '0', completion: '0' } },
  // What OpenRouter gives for a model that picks another one.
  { id: 'test/picks', pricing: { prompt: '-1', completion: '-1' } },
  { id: 'test/unpriced' },
];
const openRouter = http.createServer((req, res) => {
  res.setHeader('content-type', 'application/json');
  if (req.url!.startsWith('/models')) return res.end(JSON.stringify({ data: MODELS }));
  if (req.url !== '/chat/completions') return res.writeHead(404).end('{}');
  chatted++;
  res.end(JSON.stringify({ model: 'test/free', choices: [{ message: { content: '{"p0":false}' }, finish_reason: 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 10, cost: 0 } }));
});

beforeAll(async () => {
  await new Promise<void>((done) => openRouter.listen(0, '127.0.0.1', done));
  const real = fs.readFileSync(path.join(process.cwd(), 'config', 'config.yaml'), 'utf8');
  fs.writeFileSync(
    config,
    real
      .replace('./data/digestgram.sqlite', path.join(dir, 'source.sqlite'))
      .replace('./data/telegram.session', path.join(dir, 'telegram.session'))
      .replace('https://openrouter.ai/api/v1', `http://127.0.0.1:${(openRouter.address() as AddressInfo).port}`),
  );
  process.env.CONFIG_PATH = config;
  const db = await import('../src/server/db.js');
  const project = db.createProject({
    name: 'Tide pools',
    brief: { description: 'd', answers: [], keywords: [], topicStatement: 'Life in tide pools', exclusions: [] },
    seeds: [],
    settings: { depth: 1, lookbackHours: 24, postsPerChannel: 10, maxChannelsTotal: 10, maxSimilarPerChannel: 5, language: 'en' },
  });
  const runId = db.createRun(project.id, db.emptyStats());
  db.insertPosts(db.collectionOfRun(runId), [{ channelTgId: '1', msgId: 1, date: 2_000_000_000, text: 'Крабы прячутся под камнями во время отлива', views: 1, forwards: 0, isForward: false, hasMedia: false, links: [] }]);
  const selectionId = db.selectionOfRun(runId);
  db.setPrefilterVerdict(selectionId, '1', 1, 'keep', null);
  db.setJevVerdict(selectionId, '1', 1, { relevance: 0.4, signal: 0.5, kind: 'news', keep: true, reason: null });
  db.finishWalk(runId);
  db.getDb().exec('PRAGMA wal_checkpoint(TRUNCATE)');
  fs.copyFileSync(path.join(dir, 'source.sqlite'), path.join(dir, 'copy.sqlite'));

  const key = `${project.id}|1:1`;
  const answers = { judge: { 'google/gemini-3.8-flash (effort low)': { [key]: { relevant: true, excluded: false } } }, jev: { 'typesafe/jev-1.16 english': { [key]: { relevance: 0.4 } } } };
  for (const language of ['fa', 'ru']) fs.writeFileSync(path.join(dir, `${language}-answers.json`), JSON.stringify(answers));

  claude = claudeStandIn();
});
afterAll(() => {
  claude.remove();
  openRouter.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

function cheapJudge(model: string, out: string): Promise<{ code: number; said: string }> {
  const args = ['--import', 'tsx', 'scripts/cheap-judge.ts', '--db', path.join(dir, 'copy.sqlite'), '--answers', dir, '--out', out, '--model', model, '--max-usd', '0.000001'];
  return new Promise((done) =>
    execFile(process.execPath, args, { env: { ...process.env, OPENROUTER_API_KEY: 'sk-test' } }, (err, stdout, stderr) =>
      done({ code: err ? Number(err.code) : 0, said: stdout + stderr }),
    ),
  );
}

describe('the limit in dollars of the measurement of a second reader', () => {
  it.each([
    ['asks a model of the Claude subscription, which costs nothing', 'claude-subscription/claude-sonnet-5-5', 0, 'Paid $0.00000 (0.000000 per post), 0 unusable.', { claude: 1, openRouter: 0 }],
    ['asks a free model of OpenRouter', 'test/free', 0, 'Paid $0.00000 (0.000000 per post), 0 unusable.', { claude: 0, openRouter: 1 }],
    ['refuses a model of OpenRouter that could break it', 'test/dear', 1, 'That could break the limit.', { claude: 0, openRouter: 0 }],
    ['refuses one whose price isn’t fixed', 'test/picks', 1, 'OpenRouter gives no price for test/picks.', { claude: 0, openRouter: 0 }],
    ['refuses one that is listed without a price', 'test/unpriced', 1, 'OpenRouter gives no price for test/unpriced.', { claude: 0, openRouter: 0 }],
  ])('%s', async (_name, model, code, says, requests) => {
    claude.play({ answers: [{ fixture: 'haiku', text: '{"p0":false}' }] });
    chatted = 0;
    const out = fs.mkdtempSync(path.join(dir, 'out-'));
    const got = await cheapJudge(model, out);
    expect(got).toMatchObject({ code, said: expect.stringContaining(says) });
    expect({ claude: claude.asked().length, openRouter: chatted }).toEqual(requests);
  });
});
