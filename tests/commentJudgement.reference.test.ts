/**
 * A last run with Jev only, compared with the strong verdicts of earlier runs (#124): matched by post
 * and number, and only where they all say the same stance.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { COMMENTS_WORDING } from '../src/server/comments/question.js';
import { run } from '../scripts/commentJudgement/command.js';
import { fakeGateway, type ChatRequest } from './helpers/fakeGateway.js';
import { sampleFile, strongModel } from './helpers/commentSample.js';

const gateway = fakeGateway();
let root: string;
let input: string;
let said: string[] = [];
const folder = (name: string) => path.join(root, name);
const command = (out: string, ...more: string[]) => run(['--in', input, '--out', folder(out), ...more], (line) => said.push(line));
const read = (out: string, name: string) => fs.readFileSync(path.join(folder(out), name), 'utf8');
const answers = (out: string) => path.join(folder(out), 'answers.json');

/** Another strong model: it goes by the marks, so it differs from the first one about "[mixed]". */
const byTheMarks = (request: ChatRequest) => {
  const reply = strongModel(request);
  const { comments } = JSON.parse(request.user) as { comments: { id: string; text: string }[] };
  const given = JSON.parse(reply.content) as Record<string, { stance: string }>;
  for (const c of comments) if (c.text.includes('[mixed]')) given[c.id]!.stance = 'mixed';
  return { content: JSON.stringify(given) };
};

beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'comment-reference-'));
  process.env.CONFIG_PATH = path.join(root, 'no-config.yaml');
  gateway.install();
  vi.spyOn(console, 'info').mockImplementation(() => {});
  input = path.join(root, 'sample.jsonl');
  fs.writeFileSync(input, sampleFile());
  gateway.chat = strongModel;
  await command('first');
  gateway.chat = byTheMarks;
  await command('second');
  // Another wording, and its comments in another order: they are matched by post and number.
  const second = JSON.parse(read('second', 'answers.json'));
  second.wording = 2;
  second.comments.reverse();
  second.judge = Object.fromEntries(Object.entries(second.judge).reverse());
  fs.writeFileSync(answers('second'), JSON.stringify(second));
});
afterAll(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  fs.rmSync(root, { recursive: true, force: true });
});

describe('a run with Jev only, against earlier strong verdicts', () => {
  it('asks only Jev, with an estimate and a limit for it alone', async () => {
    gateway.asked.length = 0;
    gateway.chatted.length = 0;
    said = [];
    const reference = ['--reference', answers('first'), answers('second')];
    expect(await command('jev', ...reference, '--estimate')).toBe(0);
    expect(said.join('\n')).not.toContain('gemini');
    expect(gateway.asked).toHaveLength(0);
    expect(await command('jev', ...reference)).toBe(0);
    expect(gateway.chatted).toHaveLength(0);
    expect(gateway.asked.reduce((n, r) => n + r.state.comments.length, 0)).toBe(60);
  });

  it('compares with the comments where the references say the same, and says how many those are', () => {
    // 10 comments have [mixed], about which the two references differ: 50 of 60 are stable, and Jev says as they do.
    const report = read('jev', 'report.md');
    expect(report).toContain('50 of 60 comments');
    expect(report).toContain('wording 2');
    expect(report).toContain(`wording ${COMMENTS_WORDING}`);
    expect(report).toContain('| all comments | 50 of 50 |');
    expect(report).toContain('| 0 | 50 | 50 of 50 (100 %) |');
    expect(JSON.parse(read('jev', 'summary.json'))).toMatchObject({ sample: 60, comments: 50, languages: { ru: { stance: { of: 25, agree: 25 } } } });
  });

  it('makes the same report again from the files, and another against one reference alone', async () => {
    const report = read('jev', 'report.md');
    const again = (...references: string[]) => run(['--out', folder('jev'), '--report-only', '--reference', ...references], (line) => said.push(line));
    expect(await again(answers('first'), answers('second'))).toBe(0);
    expect(read('jev', 'report.md')).toBe(report);
    expect(await again(answers('second'))).toBe(0);
    expect(read('jev', 'report.md')).toContain('| all comments | 60 of 60 |');
  });

  it('refuses a reference of another sample', async () => {
    const other = JSON.parse(read('first', 'answers.json'));
    other.comments[0].lang = 'fa';
    fs.writeFileSync(path.join(root, 'other.json'), JSON.stringify(other));
    // The wrong file by mistake: nothing that stands in it is repeated.
    const check = path.join(folder('first'), 'check-WITH-TEXTS-delete-with-the-texts.md');
    for (const file of [path.join(root, 'other.json'), path.join(root, 'none.json'), input, check]) {
      said = [];
      expect(await run(['--out', folder('jev'), '--report-only', '--reference', file], (line) => said.push(line))).toBe(2);
      expect(said).toEqual([expect.stringContaining(`${file} can’t be the reference`)]);
    }
  });
});
