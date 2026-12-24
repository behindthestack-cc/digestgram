import fs from 'node:fs';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { patchedConfig } from './fixtures/bubble.js';
import type { Evidence, ReconcilerSettings } from '../src/server/reconciler/reconcile.js';
import type { Column } from '../src/shared/questions.js';

/**
 * The reconciler (#106): from the question, the columns and the findings to a checked answer. It knows
 * no run and no page. The fake gateway answers, also badly.
 */

fs.writeFileSync(process.env.CONFIG_PATH!, patchedConfig());

vi.mock('../src/server/llm.js', async (original) => ({ ...(await original<typeof import('../src/server/llm.js')>()), chat: vi.fn() }));

let reconcile: typeof import('../src/server/reconciler/reconcile.js').reconcile;
let llm: typeof import('../src/server/llm.js');

const usage = { inputTokens: 100, outputTokens: 50, costUsd: 0.002 };
type Asked = Record<string, any>;
let answers: (asked: Asked, system: string) => unknown;
let asked: { user: Asked; system: string; maxTokens?: number }[] = [];
let spent = 0;

beforeAll(async () => {
  ({ reconcile } = await import('../src/server/reconciler/reconcile.js'));
  llm = await import('../src/server/llm.js');
  vi.mocked(llm.chat).mockImplementation(async (opts) => {
    const user = JSON.parse(opts.user.split('\n\nYour previous answer was rejected')[0]!) as Asked;
    asked.push({ user, system: opts.system!, maxTokens: opts.maxTokens });
    const given = await answers(user, opts.system!);
    const reply = typeof given === 'object' && given !== null && 'raw' in given ? (given as { raw: string; cutOff?: { maxTokens: number } }) : { raw: JSON.stringify(given) };
    return { model: opts.model, usage, text: reply.raw, ...('cutOff' in reply ? { cutOff: reply.cutOff as { maxTokens: number } } : {}) };
  });
});

beforeEach(() => {
  asked = [];
  spent = 0;
});

const columns: Column[] = [
  { name: 'Side', description: 'for or against', type: 'list', values: ['for', 'against', 'unclear'] },
  { name: 'Who', description: 'who says it', type: 'text', values: [] },
];

const finding = (number: number, patch: Partial<Evidence> = {}): Evidence => ({
  number,
  postId: number,
  channelId: String(number % 3),
  channel: `Channel ${number % 3}`,
  date: 1_760_000_000 + number * 3600,
  quote: `quote number ${number}`,
  translation: `translation ${number}`,
  values: [{ value: 'for' }, { value: number % 2 ? 'Harbour Council' : 'harbour council.' }],
  text: `The wall, post ${number} says its own words about item ${number} and nothing else ${number * 7919}`,
  isForward: false,
  ...patch,
});

const settings = (patch: Partial<ReconcilerSettings> = {}): ReconcilerSettings => ({
  model: 'test/reconciler',
  instructions: 'Write well.',
  temperature: 0.2,
  reasoningEffort: 'low',
  inputChars: 60_000,
  nearDistance: 6,
  concurrency: 2,
  ...patch,
});

const run = (findings: Evidence[], patch: Partial<ReconcilerSettings> = {}, cancelled = () => false) =>
  reconcile(
    { question: 'Who speaks about the wall?', language: 'English', columns },
    findings,
    { read: findings.length + 5 },
    settings(patch),
    { charge: (u) => (spent += u.costUsd), cancelled },
  );

const written = (statements: { text: string; findings: unknown[] }[], extra: object = {}) => ({
  sections: [{ title: 'Positions', statements }],
  groups: [],
  names: [],
  ...extra,
});

describe('the reconciler', () => {
  it('asks once with the findings as data, the counts and how many posts were read and gave findings', async () => {
    answers = () => written([{ text: 'Both are for it.', findings: [1, 2] }]);
    const result = await run([finding(1), finding(2, { postId: 1 })]);
    expect(result.ok).toBe(true);
    expect(asked).toHaveLength(1);
    expect(asked[0]!.user.posts).toEqual({ read: 7, withFindings: 1 });
    expect(asked[0]!.user.findings[0]).toEqual({
      finding: 1,
      channel: 'Channel 1',
      date: expect.stringMatching(/^2025-10-09 /),
      quote: 'quote number 1',
      translation: 'translation 1',
      values: { Side: 'for', Who: 'Harbour Council' },
    });
    expect(asked[0]!.user.counts.perColumn[0].values[0]).toEqual({ value: 'for', findings: 2, posts: 1, channels: 2 });
    expect(asked[0]!.system).toContain('never orders');
    expect(asked[0]!.system).toContain('Write well.');
    expect(spent).toBeCloseTo(0.002);
  });

  it('takes out numbers that don’t exist or aren’t among the findings given, and says so', async () => {
    // Number 2 is an unverified or excluded finding: it isn't given.
    answers = () => written([{ text: 'A', findings: [1, 2, 99, '#1'] }, { text: 'B', findings: [2] }, { text: 'C', findings: [] }]);
    const result = await run([finding(1), finding(3)]);
    expect(result).toMatchObject({
      ok: true,
      answer: {
        sections: [
          {
            title: 'Positions',
            statements: [
              { text: 'A', findings: [1], takenOut: 2 },
              { text: 'B', findings: [], takenOut: 1 },
              { text: 'C', findings: [], takenOut: 0 },
            ],
          },
        ],
      },
    });
  });

  it('puts every finding in exactly one group, whatever the model leaves out or names twice', async () => {
    answers = () =>
      written([{ text: 'A', findings: [1] }], {
        groups: [
          { text: 'For the wall', findings: [1, 2, 2, 50] },
          { text: 'Also for it', findings: [2, 3] },
          { text: 'Nothing left', findings: [1] },
        ],
      });
    const result = await run([1, 2, 3, 4].map((n) => finding(n)));
    if (!result.ok) throw new Error('failed');
    expect(result.answer.groups.map((g) => [g.text, g.findings])).toEqual([
      ['For the wall', [1, 2]],
      ['Also for it', [3]],
      ['translation 4', [4]],
    ]);
  });

  it('counts for each group the channels and, apart from them, copies of one text and forwards', async () => {
    const same = 'The council said today that the wall along the harbour will be raised by two metres before the winter storms arrive';
    answers = () => written([{ text: 'A', findings: [1] }], { groups: [{ text: 'Raised', findings: [1, 2, 3, 4, 5, 6] }] });
    const result = await run([
      finding(1, { channelId: 'a', text: same }),
      finding(2, { channelId: 'b', text: `${same}!`, isForward: true }),
      finding(3, { channelId: 'c', text: `${same} 🔥`, isForward: true }),
      finding(4, { channelId: 'd', text: same }),
      finding(5, { channelId: 'e', text: 'A quite different report: fishermen oppose raising anything at all this year' }),
      finding(6, { channelId: 'e', postId: 5, text: 'A quite different report: fishermen oppose raising anything at all this year' }),
    ]);
    if (!result.ok) throw new Error('failed');
    expect(result.answer.groups[0]).toMatchObject({ channels: 5, copying: 4, texts: 2, forwards: 2 });
  });

  it('keeps unified names beside values that findings have, and drops what nothing has', async () => {
    answers = () =>
      written([{ text: 'A', findings: [1] }], {
        names: [
          { column: 'who', shownAs: 'Harbour Council', values: ['Harbour Council', 'harbour council.', 'invented'] },
          { column: 'Side', shownAs: 'yes', values: ['for'] },
          { column: 'nothing', shownAs: 'x', values: ['y'] },
        ],
      });
    const result = await run([finding(1), finding(2)]);
    if (!result.ok) throw new Error('failed');
    expect(result.answer.names).toEqual([{ column: 'Who', value: 'harbour council.', shownAs: 'Harbour Council' }]);
  });

  it('asks once more for an answer in another form, and fails when that is wrong too', async () => {
    answers = () => (asked.length === 1 ? { findings: [] } : written([{ text: 'A', findings: [1] }]));
    expect(await run([finding(1)])).toMatchObject({ ok: true });
    expect(asked).toHaveLength(2);
    expect(spent).toBeCloseTo(0.004);

    asked = [];
    answers = () => ({ raw: 'not json' });
    const result = await run([finding(1)]);
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining('couldn’t be read') });
    expect(asked).toHaveLength(2);
  });

  it('asks a cut-off answer once more with more room, then says how to get more', async () => {
    answers = () => ({ raw: '{"sections":[', cutOff: { maxTokens: asked.at(-1)!.maxTokens! } });
    const result = await run([finding(1)]);
    expect(asked.map((c) => c.maxTokens)).toEqual([16_000, 32_000]);
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining('The reconciler’s answer was longer than') });
    expect(spent).toBeCloseTo(0.004);
  });
});

describe('findings that are too long for one request', () => {
  const many = Array.from({ length: 120 }, (_, i) => finding(i + 1));
  const stageOf = (user: Asked) => ('findings' in user ? ('counts' in user ? 'answer' : 'group') : 'posts' in user ? 'write' : 'values' in user ? 'names' : 'merge');

  /** Groups what it is given in pairs, leaves the last out and names one twice. */
  const grouping = (user: Asked) => {
    const stage = stageOf(user);
    if (stage === 'group') {
      const numbers = user.findings.map((f: Asked) => f.finding);
      const groups = [];
      for (let i = 0; i + 1 < numbers.length - 1; i += 2) groups.push({ text: `pair ${numbers[i]}`, findings: [numbers[i], numbers[i + 1], numbers[0]] });
      return { groups };
    }
    if (stage === 'names') return { names: [{ column: 'Who', shownAs: 'Harbour Council', values: ['harbour council.'] }] };
    if (stage === 'merge') {
      const ids = user.groups.map((g: Asked) => g.group);
      return { groups: [{ text: 'merged', groups: ids }] };
    }
    return { sections: [{ title: 'T', statements: [{ text: 'All', findings: user.groups.flatMap((g: Asked) => g.findings) }] }] };
  };

  const numbers = many.map((f) => f.number);

  it.each([1500, 4000, 12_000])('groups them in parts of %i characters, each in exactly one group, all named in the last request', async (inputChars) => {
    answers = grouping;
    const result = await run(many, { inputChars });
    if (!result.ok) throw new Error(result.error);
    const stages = asked.map((c) => stageOf(c.user));
    expect(stages.filter((s) => s === 'write')).toHaveLength(1);
    expect(stages.at(-1)).toBe('write');
    expect(asked.filter((c) => stageOf(c.user) === 'group').flatMap((c) => c.user.findings.map((f: Asked) => f.finding)).sort((a, b) => a - b)).toEqual(numbers);
    const last = asked.at(-1)!.user;
    expect(last.groups.flatMap((g: Asked) => g.findings).sort((a: number, b: number) => a - b)).toEqual(numbers);
    expect(result.answer.groups.flatMap((g) => g.findings).sort((a, b) => a - b)).toEqual(numbers);
    expect(last.counts.perColumn[0].values[0].findings).toBe(120);
    expect(last.posts).toEqual({ read: 125, withFindings: 120 });
    expect(result.answer.names).toEqual([{ column: 'Who', value: 'harbour council.', shownAs: 'Harbour Council' }]);
    // The counts per name are code's, from the mapping made before the answer is written.
    expect(last.counts.perName).toEqual([{ name: 'Who', values: [{ value: 'Harbour Council', findings: 120, posts: 120, channels: 3 }] }]);
    expect(result.answer.sections[0]!.statements[0]!.findings).toHaveLength(120);
    expect(spent).toBeCloseTo(asked.length * 0.002);
    if (inputChars === 1500) expect(stages).toContain('merge');
  });

  it('ends also when nothing can be put together', async () => {
    answers = (user) => (stageOf(user) === 'group' || stageOf(user) === 'merge' ? { groups: [] } : grouping(user));
    const result = await run(many, { inputChars: 100 });
    expect(result).toMatchObject({ ok: true });
    expect(asked.filter((c) => stageOf(c.user) === 'write')).toHaveLength(1);
    expect(asked.length).toBeLessThan(400);
  });

  it('asks no further request once it is cancelled or one has failed', async () => {
    answers = grouping;
    const cancelled = await run(many, { inputChars: 4000, concurrency: 1 }, () => asked.length >= 2);
    expect(cancelled).toMatchObject({ ok: false, cancelled: true });
    expect(asked).toHaveLength(2);

    asked = [];
    answers = () => ({ raw: 'broken' });
    const failed = await run(many, { inputChars: 4000, concurrency: 1 });
    expect(failed).toMatchObject({ ok: false, cancelled: false });
    expect(asked).toHaveLength(2);
  });
});

it('tells what a request will hold before it is made, apart from the counts (#107)', async () => {
  const { fixedChars, findingChars } = await import('../src/server/reconciler/prompt.js');
  const { firstRequest } = await import('../src/server/reconciler/reconcile.js');
  const asking = { question: 'Who speaks about the wall?', language: 'English', columns };
  const findings = [finding(1), finding(2), finding(3)];
  const sent = firstRequest(asking, findings, { read: 3 }, { instructions: 'Write well.', inputChars: 60_000 });
  const { counts, posts } = JSON.parse(sent.user);
  const counted = JSON.stringify({ counts, posts }).length;
  const told = fixedChars(asking, 'Write well.') + findings.reduce((n, f) => n + findingChars(f, columns), 0);
  expect(Math.abs(sent.system.length + sent.user.length - counted - told)).toBeLessThan(10);
});

it('holds up with 700 findings and hundreds of spellings in one column', async () => {
  const long = (n: number) => `${n} ${'as long as a real quote is '.repeat(6)}`;
  const many = Array.from({ length: 700 }, (_, i) =>
    finding(i + 1, {
      channelId: String(i % 70),
      channel: `Channel ${i % 70}`,
      quote: long(i),
      translation: long(i),
      values: [{ value: 'for' }, { value: i % 2 ? `The council of the harbour, spelling ${i % 400}` : 'Harbour Council' }],
    }),
  );
  // Nothing is said twice: the worst case for putting groups together.
  answers = (user) =>
    'posts' in user ? { sections: [{ title: '', statements: [{ text: 'a', findings: [1] }] }] } : 'values' in user ? { names: [] } : { groups: [] };
  const result = await run(many);
  if (!result.ok) throw new Error(result.error);
  expect(result.answer.groups.flatMap((g) => g.findings)).toEqual(many.map((f) => f.number));
  const sizes = asked.map((c) => c.system.length + JSON.stringify(c.user).length);
  // Every request but the last keeps to the budget; the last holds 700 numbers and is cut as far as it goes.
  expect(Math.max(...sizes.slice(0, -1))).toBeLessThanOrEqual(60_000);
  expect(sizes.at(-1)).toBeLessThan(200_000);
  expect(asked.length).toBeLessThan(20);
  expect(asked.filter((c) => 'values' in c.user).flatMap((c) => c.user.values.flatMap((v: Asked) => v.values)).length).toBe(201);
});
