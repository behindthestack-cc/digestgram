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
let openRouter: http.Server;
const asked: string[] = [];

beforeAll(async () => {
  openRouter = http.createServer((req, res) => {
    asked.push(req.url!);
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ data: [{ id: 'test/dear', pricing: { prompt: '0.001', completion: '0.001' } }] }));
  });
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
    ['asks a model of the Claude subscription, which costs nothing', 'claude-subscription/claude-sonnet-5-5', 0, 'Paid $0.00000', 1],
    ['refuses a model of OpenRouter that could break it', 'test/dear', 1, 'That could break the limit.', 0],
  ])('%s', async (_name, model, code, says, requests) => {
    claude.play({ answers: [{ fixture: 'haiku', text: '{"p0":false}' }] });
    asked.length = 0;
    const out = fs.mkdtempSync(path.join(dir, 'out-'));
    const got = await cheapJudge(model, out);
    expect(got).toMatchObject({ code, said: expect.stringContaining(says) });
    expect(claude.asked()).toHaveLength(requests);
    expect(asked.filter((url) => url.includes('chat'))).toEqual([]);
  });
});
