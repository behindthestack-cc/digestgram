/** The measurement of comments (#124) from the command line, on an invented file and fake models. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { COMMENTS_WORDING } from '../src/server/comments/question.js';
import { run } from '../scripts/commentJudgement/command.js';
import { fakeGateway } from './helpers/fakeGateway.js';
import { comments, POSTS, sampleFile, strongModel } from './helpers/commentSample.js';

const gateway = fakeGateway();
let root: string;
let dirs = 0;

beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'comment-judgement-'));
  process.env.CONFIG_PATH = path.join(root, 'no-config.yaml');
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

  it('takes a first part with both languages, every post and both kinds of answers, and asks it only once', async () => {
    const t = setup();
    expect(await t.command('--first', '30')).toBe(0);
    const part = Object.keys(t.stored().judge);
    expect(part).toHaveLength(30);
    const chosen = t.stored().comments.filter((c: any) => part.includes(`${c.post}:${c.n}`));
    expect(chosen.filter((c: any) => c.lang === 'ru')).toHaveLength(15);
    expect(new Set(chosen.map((c: any) => c.post))).toEqual(new Set([1, 2, 3]));
    expect(new Set(chosen.map((c: any) => c.features.answersComment))).toEqual(new Set([true, false]));

    gateway.asked.length = 0;
    gateway.chatted.length = 0;
    expect(await t.command()).toBe(0);
    expect(jevComments()).toBe(30);
    expect(strongComments().reduce((a, b) => a + b, 0)).toBe(30);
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
    gateway.asked.length = 0;
    gateway.chatted.length = 0;
    await t.command('--max-usd', '1');
    expect(Object.keys(t.stored().judge)).toHaveLength(60);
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
    await t.command('--first', '30');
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
    expect(gateway.asked.length + gateway.chatted.length).toBe(0);
  });
});
