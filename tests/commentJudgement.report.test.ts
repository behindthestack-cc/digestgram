/** The report of the measurement of comments (#124): made from the stored answers alone, and without any text. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { COMMENTS_WORDING } from '../src/server/comments/question.js';
import { run } from '../scripts/commentJudgement/command.js';
import { fakeGateway } from './helpers/fakeGateway.js';
import { comments, POSTS, sampleFile, strongModel } from './helpers/commentSample.js';

const gateway = fakeGateway();
let root: string;
let out: string;
let input: string;
const said: string[] = [];
let report: string;
let summary: string;
const read = (name: string) => fs.readFileSync(path.join(out, name), 'utf8');

beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'comment-report-'));
  process.env.CONFIG_PATH = path.join(root, 'no-config.yaml');
  gateway.install();
  gateway.chat = strongModel;
  for (const level of ['info', 'warn', 'log', 'error'] as const) vi.spyOn(console, level).mockImplementation((...args) => void said.push(args.join(' ')));
  input = path.join(root, 'sample.jsonl');
  fs.writeFileSync(input, sampleFile());
  out = path.join(root, 'out');
  expect(await run(['--in', input, '--out', out], (line) => said.push(line))).toBe(0);
  report = read('report.md');
  summary = read('summary.json');
});
afterAll(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  fs.rmSync(root, { recursive: true, force: true });
});

describe('the report of the measurement of comments', () => {
  it('says first how little it rests on, and never speaks of accuracy', () => {
    const top = report.split('\n## ')[0]!;
    expect(top).toContain('60 comments under three posts of two channels, one topic each');
    expect(top).toContain('nothing about a language');
    expect(report).not.toMatch(/accura/i);
  });

  it('gives the agreement by language with its numbers, range and kappa', () => {
    // Worked out by hand: of 30 comments of a language the two differ on the 5 with [mixed], and on no hostility.
    expect(report).toContain('| Russian | 25 of 30 | 83 % (66 to 93 %) | 0.77 |');
    expect(report).toContain('| Persian | 25 of 30 | 83 % (66 to 93 %) | 0.77 |');
    expect(report).toContain('| Persian | 30 of 30 | 100 % (89 to 100 %) | 1.00 |');
    expect(report).toContain('| all comments | 50 of 60 |');
    // A post with 15 comments gets no share.
    expect(report).toContain('| post 2 (Persian) | 12 of 15 | – | – |');
  });

  it('shows who said what and with which comments they differ', () => {
    expect(report).toContain('| mixed | 5 | 0 | 0 | 0 |');
    expect(report).toMatch(/\| emoji only \|/);
    expect(report).toMatch(/\| answers another comment \|/);
  });

  it('has a summary for the app', () => {
    const s = JSON.parse(summary);
    expect(s).toMatchObject({ measured: true, wording: COMMENTS_WORDING, comments: 60, posts: 3 });
    expect(s.languages.ru).toMatchObject({ comments: 30, posts: 1, channels: 1, stance: { of: 30, agree: 25 }, hostile: { of: 30, agree: 30, kappa: 1 } });
    expect(s.languages.ru.stance.kappa).toBeCloseTo(0.769, 2);
  });

  it('is made again, byte for byte, after the texts are deleted and without a request', async () => {
    fs.rmSync(input);
    fs.rmSync(path.join(out, 'check-WITH-TEXTS-delete-with-the-texts.md'));
    fs.rmSync(path.join(out, 'report.md'));
    fs.rmSync(path.join(out, 'summary.json'));
    const before = gateway.asked.length + gateway.chatted.length;
    expect(await run(['--out', out, '--report-only'], (line) => said.push(line))).toBe(0);
    expect(read('report.md')).toBe(report);
    expect(read('summary.json')).toBe(summary);
    expect(gateway.asked.length + gateway.chatted.length).toBe(before);
    expect(fs.existsSync(path.join(out, 'check-WITH-TEXTS-delete-with-the-texts.md'))).toBe(false);
  });

  it('holds no text of the sample in any file it wrote or in what it said', () => {
    const texts = [...POSTS, ...comments()].map((l) => l.text);
    const words = texts.flatMap((t) => t.replace(/\[\w+\]/g, '').match(/\p{L}{5,}/gu) ?? []);
    expect(words.length).toBeGreaterThan(100);
    const written = [...fs.readdirSync(out).map(read), said.join('\n')].join('\n');
    for (const needle of [...texts, ...words, 'ru-one', 'fa-one', '2030-01-0']) expect(written.includes(needle), needle).toBe(false);
  });
});
