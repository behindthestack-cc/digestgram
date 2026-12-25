/** The measurement of comments (#124) from the command line, on an invented file and fake models. */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { listModels } from '../src/server/llm.js';
import { COMMENTS_WORDING } from '../src/server/comments/question.js';
import { run } from '../scripts/commentJudgement/command.js';
import { fakeGateway } from './helpers/fakeGateway.js';
import { checksum } from './helpers/frozenDb.js';
import { comments, configIn, POSTS, sampleFile, strongModel } from './helpers/commentSample.js';
import { makeV0Database } from './helpers/v0Database.js';

const gateway = fakeGateway();
let root: string;
let dirs = 0;

beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'comment-judgement-'));
  configIn(root);
  gateway.install();
  vi.spyOn(console, 'info').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterAll(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  fs.rmSync(root, { recursive: true, force: true });
});
beforeEach(() => {
  gateway.reset();
  gateway.chat = strongModel;
});

function setup(text = sampleFile()) {
  const dir = path.join(root, String(++dirs));
  fs.mkdirSync(dir);
  const input = path.join(dir, 'sample.jsonl');
  fs.writeFileSync(input, text);
  const out = path.join(dir, 'out');
  const said: string[] = [];
  const command = (...more: string[]) => run(['--in', input, '--out', out, ...more], (line) => said.push(line));
  const stored = () => JSON.parse(fs.readFileSync(path.join(out, 'answers.json'), 'utf8'));
  const check = () => fs.readFileSync(path.join(out, 'check-WITH-TEXTS-delete-with-the-texts.md'), 'utf8');
  return { input, out, said, command, stored, check };
}

const jevComments = () => gateway.asked.reduce((n, r) => n + r.state.comments.length, 0);
const strongComments = () => gateway.chatted.map((r) => (JSON.parse(r.user) as { comments: unknown[] }).comments.length);

describe('the measurement of comments', () => {
  it('judges every comment with both models, in the app’s requests and in small ones', async () => {
    const t = setup();
    expect(await t.command()).toBe(0);

    expect(jevComments()).toBe(60);
    expect(Math.max(...strongComments())).toBeLessThanOrEqual(10);
    expect(strongComments().reduce((a, b) => a + b, 0)).toBe(60);
    // The same choices, and no reason asked for.
    // Every word of every question the app asks Jev stands in what the strong model got.
    const words = gateway.chatted.map((r) => r.system).join('\n');
    for (const q of Object.values(gateway.asked[0]!.questions) as { criteria: Record<string, string> }[]) {
      for (const criterion of Object.values(q.criteria)) expect(words).toContain(criterion);
    }
    expect(words).toContain('read the two together');
    const stored = t.stored();
    expect(stored.wording).toBe(COMMENTS_WORDING);
    expect(Object.keys(stored.jev)).toHaveLength(60);
    expect(Object.keys(stored.judge)).toHaveLength(60);
    expect(stored.comments[0]).toEqual({ n: 1, post: 1, lang: 'ru', features: { length: expect.any(String), answersComment: false, emojiOnly: false, question: false }, hasText: true, postHasText: true });
    expect(stored.comments[5].features.emojiOnly).toBe(true);

    const check = t.check();
    expect(check).toContain('must be deleted');
    expect(check).toContain(comments()[0]!.text);
    // "[mixed]" is where the two differ: those come first.
    const differ = [...check.matchAll(/^## Comment .*$/gm)].map((m) => m[0].endsWith('they disagree'));
    expect(differ).toHaveLength(60);
    expect(differ.filter(Boolean)).toHaveLength(10);
    expect(differ.slice(0, 10).every(Boolean)).toBe(true);
  });

  it('prints an estimate and sends nothing', async () => {
    const t = setup();
    expect(await t.command('--estimate')).toBe(0);
    expect(gateway.asked).toHaveLength(0);
    expect(gateway.chatted).toHaveLength(0);
    expect(t.said.join('\n')).toMatch(/google\/gemini-3\.8-flash: \d+ requests, about \d+ tokens in and \d+ out, about \$0\.\d+/);
    expect(t.said.join('\n')).toMatch(/typesafe\/jev-1\.16: \d+ requests/);
  });

  it('stops below the limit, counts earlier runs, and goes on where it was', async () => {
    const t = setup();
    expect(await t.command('--max-usd', '0.015')).toBe(0);
    const spent = t.stored().requests.reduce((s: number, r: any) => s + r.costUsd, 0);
    expect(spent).toBeLessThanOrEqual(0.015);
    expect(t.said.join('\n')).toContain('limit');
    const asked = gateway.asked.length + gateway.chatted.length;
    await t.command('--max-usd', String(spent));
    expect(gateway.asked.length + gateway.chatted.length).toBe(asked);
    await t.command('--max-usd', '1');
    expect(Object.keys(t.stored().judge)).toHaveLength(60);
    // Nothing was asked twice.
    expect(jevComments()).toBe(60);
    expect(strongComments().reduce((a, b) => a + b, 0)).toBe(60);
  });

  it('counts an answer that came without its cost, or empty, against the limit', async () => {
    const t = setup();
    gateway.chat = (request, n) => (n === 0 ? { ...strongModel(request), cost: null } : n === 1 ? { content: '' } : strongModel(request));
    await t.command();
    const [unpriced, empty] = t.stored().requests.filter((r: any) => r.role === 'judge');
    expect(unpriced).toMatchObject({ outcome: 'ok', costUnknown: true });
    expect(unpriced.costUsd).toBeGreaterThan(0.01);
    expect(empty).toMatchObject({ empty: 1, missing: expect.any(Number) });
    expect(empty.costUsd).toBeGreaterThan(0);
    expect(empty.costUnknown).toBeUndefined();
  });

  it('sends nothing to a model without a usable price', async () => {
    const t = setup();
    expect(await t.command('--judge', 'test/no-price')).toBe(2);
    // What OpenRouter gives for a model that picks another one. The list is kept for minutes, so it is read again.
    gateway.chatPrice = '-1';
    await listModels(true);
    expect(await t.command()).toBe(2);
    gateway.chatPrice = null;
    await listModels(true);
    expect(t.said).toEqual(['OpenRouter gives no price for test/no-price.', 'OpenRouter gives no price for google/gemini-3.8-flash.']);
    expect(gateway.asked.length + gateway.chatted.length).toBe(0);
  });

  it('refuses a second start into the same folder while the first is running', async () => {
    const t = setup();
    expect((await Promise.all([t.command(), t.command()])).sort()).toEqual([0, 2]);
    expect(t.said.join('\n')).toContain('Another run');
    expect(jevComments()).toBe(60);
    // A run that was killed leaves its mark behind, and that stops nobody.
    const mark = path.join(t.out, 'running.pid');
    expect(fs.existsSync(mark)).toBe(false);
    fs.writeFileSync(mark, String(spawnSync(process.execPath, ['--version']).pid));
    expect(await t.command()).toBe(0);
  });

  it('keeps what a stopped run had and counts a request whose cost isn’t known', async () => {
    const t = setup();
    gateway.chat = (request, n) => {
      if (n === 2) throw new TypeError('fetch failed');
      return strongModel(request);
    };
    await t.command();
    const lost = t.stored().requests.find((r: any) => r.costUnknown);
    expect(lost.costUsd).toBeGreaterThan(0);
    const missing = 60 - Object.keys(t.stored().judge).length;
    expect(missing).toBeGreaterThan(0);
    gateway.chat = strongModel;
    gateway.asked.length = 0;
    gateway.chatted.length = 0;
    await t.command();
    expect(strongComments().reduce((a, b) => a + b, 0)).toBe(missing);
    expect(gateway.asked).toHaveLength(0);
  });

  it('reports what was cut off, missing, refused or outside the list', async () => {
    const t = setup();
    gateway.answer = (answers) => ({ ...answers, stance_c0: { type: 'refusal' }, stance_c1: { type: 'choice', choice: 'perhaps' } });
    gateway.chat = (request, n) => (n === 0 ? { content: '{"c0":{"stance":"sup', finish: 'length' } : strongModel(request));
    await t.command();
    const head = t.check().split('## ')[0]!;
    expect(head).toMatch(/cut off: 1\b/);
    expect(head).toMatch(/refused: [1-9]/);
    expect(head).toMatch(/outside the list: [1-9]/);
    expect(head).toMatch(/without a verdict: [1-9]/);
  });

  it.each([
    ['text', { ...comments()[0]!, text: 7 }],
    ['answers', { ...comments()[0]!, answers: 999 }],
    ['post', { ...comments()[0]!, post: 'no-such-post' }],
    ['n', { ...comments()[0]!, n: 'one' }],
  ])('stops at a line with a broken %s before anything is sent, and names no content', async (field, line) => {
    const t = setup(sampleFile([...POSTS, line]));
    expect(await t.command()).toBe(2);
    expect(t.said.join('\n')).toContain(`Line 4, field ${field}`);
    expect(t.said.join('\n')).not.toMatch(/Замечательная|no-such-post|999/);
    expect(gateway.asked.length + gateway.chatted.length).toBe(0);
  });

  it('refuses to write the file with the texts into a git repository', async () => {
    const t = setup();
    fs.mkdirSync(path.join(path.dirname(t.out), '.git'));
    expect(await t.command()).toBe(2);
    expect(t.said.join('\n')).toContain('git repository');
    expect(fs.existsSync(t.out)).toBe(false);
    // The same through a link, and by a path that is relative.
    const link = path.join(root, 'link');
    fs.symlinkSync(path.dirname(t.out), link);
    for (const out of [path.join(link, 'new', 'out'), path.relative(process.cwd(), t.out)]) expect(await run(['--in', t.input, '--out', out], () => {})).toBe(2);
    expect(fs.readdirSync(path.dirname(t.out)).sort()).toEqual(['.git', 'sample.jsonl']);
    expect(gateway.asked.length + gateway.chatted.length).toBe(0);
  });

  it('reads the key out of the app’s database, and never converts it', async () => {
    const t = setup();
    const dir = path.join(root, 'old-database');
    fs.mkdirSync(dir);
    const { database } = configIn(dir);
    makeV0Database(database);
    const before = checksum(database);
    vi.resetModules();
    const { run: anew } = await import('../scripts/commentJudgement/command.js');
    expect(await anew(['--in', t.input, '--out', t.out], (line) => t.said.push(line))).toBe(2);
    expect(t.said.join('\n')).toContain(
      `The database at ${database} has version 0. This Digestgram can only open databases from version 6 on. The database was not changed. ` +
        'Start Digestgram 0.9.0 once with it: that version saves a backup and converts the database to version 6. Then start this version again. ' +
        'The steps are in the README under "Coming from a version before 0.9.0".',
    );
    expect(checksum(database)).toBe(before);
    expect(fs.readdirSync(dir).filter((name) => name.includes('backup'))).toEqual([]);
    expect(gateway.asked.length + gateway.chatted.length).toBe(0);
  });
});
