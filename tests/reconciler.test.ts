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
let asked: { user: Asked; system: string; sent: string; maxTokens?: number }[] = [];
let spent = 0;

beforeAll(async () => {
  ({ reconcile } = await import('../src/server/reconciler/reconcile.js'));
  llm = await import('../src/server/llm.js');
  vi.mocked(llm.chat).mockImplementation(async (opts) => {
    const user = JSON.parse(opts.user.split('\n\nYour previous answer was rejected')[0]!) as Asked;
    asked.push({ user, system: opts.system!, sent: opts.user, maxTokens: opts.maxTokens });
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
    const result = await run([finding(1), finding(2, { postId: 1, channelId: '1', channel: 'Channel 1' })]);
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
    expect(asked[0]!.user.counts.perColumn[0].values[0]).toEqual({ value: 'for', findings: 2, posts: 1, channels: 1 });
    expect(asked[0]!.system).toContain('never orders');
    expect(asked[0]!.system).toContain('Write well.');
    expect(spent).toBeCloseTo(0.002, 6);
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
      ['translation 3', [3]],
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

  it('unifies only what belongs together: no name for a single value, none for “unclear”, and one form for each', async () => {
    const who = ['A. Smith', 'Smith', 'Alice Smith', 'Bob', 'unclear', ''];
    answers = () =>
      written([{ text: 'A', findings: [1] }], {
        names: [
          { column: 'Who', shownAs: 'Robert the Great', values: ['Bob', 'Bobby'] },
          { column: 'Who', shownAs: 'Alice Smith', values: ['A. Smith', 'unclear', ''] },
          { column: 'Who', shownAs: 'A. Smith', values: ['Alice Smith', 'Smith'] },
        ],
      });
    const result = await run(who.map((value, i) => finding(i + 1, { values: [{ value: 'for' }, { value }] })));
    if (!result.ok) throw new Error('failed');
    expect(result.answer.names).toEqual([
      { column: 'Who', value: 'A. Smith', shownAs: 'Alice Smith' },
      { column: 'Who', value: 'Smith', shownAs: 'Alice Smith' },
    ]);
  });

  it('lets a group that only one finding is left of say what that finding says', async () => {
    answers = () => written([{ text: 'A', findings: [1] }], { groups: [{ text: 'Everybody wants it', findings: [2, 99] }] });
    const result = await run([finding(1), finding(2)]);
    expect(result).toMatchObject({ answer: { groups: [{ text: 'translation 1' }, { text: 'translation 2', findings: [2] }] } });
  });

  it('says which findings come from copies of one text, so that they aren’t taken for several sources', async () => {
    answers = () => written([{ text: 'A', findings: [1] }]);
    const text = 'The council said today that the wall along the harbour will be raised by two metres before winter';
    await run([finding(1, { channelId: 'a', text }), finding(2, { channelId: 'b', text: `${text}!` }), finding(3, { channelId: 'a', text }), finding(4)]);
    expect(asked[0]!.user.findings.map((f: Asked) => f.sameTextAs)).toEqual([undefined, 1, undefined, undefined]);
    expect(asked[0]!.system).toContain('"sameTextAs"');
  });

  it('drops characters that would turn round the direction of the numbers after a statement', async () => {
    answers = () => written([{ text: 'one \u202etwo\u2066 می\u200cشود', findings: [1] }]);
    expect(await run([finding(1)])).toMatchObject({ answer: { sections: [{ statements: [{ text: 'one two می\u200cشود' }] }] } });
  });

  it('asks once more for an answer in another form, and fails when that is wrong too', async () => {
    answers = () => (asked.length === 1 ? { findings: [] } : written([{ text: 'A', findings: [1] }]));
    expect(await run([finding(1)])).toMatchObject({ ok: true });
    expect(asked).toHaveLength(2);
    expect(spent).toBeCloseTo(0.004, 6);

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
    expect(spent).toBeCloseTo(0.004, 6);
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
    if (stage === 'names') return { names: [{ shownAs: 'Harbour Council', values: Object.keys(user.values[0].values) }] };
    if (stage === 'merge') {
      const ids = user.groups.map((g: Asked) => g.group);
      return { groups: [{ text: 'merged', groups: [...ids.slice(0, 3), 0, 9999] }, { text: 'again', groups: ids.slice(2, 4) }] };
    }
    return { sections: [{ title: 'T', statements: [{ text: 'All', findings: user.groups.flatMap((g: Asked) => g.findings) }] }] };
  };

  const numbers = many.map((f) => f.number);

  it.each([3000, 6000, 12_000])('groups them in parts of %i characters, each in exactly one group, all named in the last request', async (inputChars) => {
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
    expect(spent).toBeCloseTo(asked.length * 0.002, 6);
    // What channels say in different requests is compared, once they all are answered.
    expect(stages).toContain('merge');
    expect(asked.map((c) => c.system.length + c.sent.length > inputChars * (['merge', 'write'].includes(stageOf(c.user)) ? 4 : 1))).not.toContain(true);
  });

  it('ends also when nothing can be put together', async () => {
    answers = (user) => (stageOf(user) === 'group' || stageOf(user) === 'merge' ? { groups: [] } : grouping(user));
    const result = await run(many, { inputChars: 100 });
    expect(result).toMatchObject({ ok: true });
    expect(asked.filter((c) => stageOf(c.user) === 'write')).toHaveLength(1);
    expect(asked.length).toBeLessThan(400);
  });

  it('compares groups of different requests, and shows their channels together', async () => {
    const said = (n: number, channelId: string) => finding(n, { channelId, channel: channelId, text: `Post ${n}: ${'word '.repeat(n)}`, translation: n % 2 ? 'The wall is raised' : `Something else ${n}` });
    answers = (user) => {
      const same = (entries: Asked[], id: string) => entries.filter((e) => e.text === 'The wall is raised').map((e) => e[id]);
      if (stageOf(user) === 'group') return { groups: [{ text: 'The wall is raised', findings: same(user.findings, 'finding') }] };
      if (stageOf(user) === 'merge') return { groups: [{ text: 'The wall is raised', groups: same(user.groups, 'group') }] };
      return grouping(user);
    };
    const result = await run(Array.from({ length: 60 }, (_, i) => said(i + 1, String(Math.floor(i / 6)))), { inputChars: 4000 });
    if (!result.ok) throw new Error(result.error);
    expect(asked.filter((c) => stageOf(c.user) === 'group').length).toBeGreaterThan(1);
    expect(result.answer.groups.filter((g) => g.findings.length > 1)).toMatchObject([{ text: 'The wall is raised', channels: 10 }]);
    expect(result.answer.groups[0]!.findings).toHaveLength(30);
  });

  it('gives the last request what it needs to say who said it and when, by the unified names', async () => {
    answers = grouping;
    await run(many, { inputChars: 6000 });
    const entry = asked.at(-1)!.user.groups[0];
    expect(entry).toMatchObject({ values: { Side: ['for'], Who: ['Harbour Council'] }, channels: 3 });
    expect(entry.days).toMatch(/^2025-10-09( to 2025-10-\d\d)?$/);
  });

  it('waits for what is on its way when another request fails, so that its cost is counted', async () => {
    answers = async (user) => {
      if (stageOf(user) !== 'group') return grouping(user);
      if (user.findings[0].finding === 1) return { raw: 'broken' };
      await new Promise((resolve) => setTimeout(resolve, 60));
      return grouping(user);
    };
    const result = await run(many, { inputChars: 6000, concurrency: 2 });
    expect(result).toMatchObject({ ok: false, cancelled: false });
    expect(asked).toHaveLength(3);
    expect(spent).toBeCloseTo(0.006, 6);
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

it('tells before there are answers what it sends when no two findings say the same (#107)', async () => {
  const { requestsAtMost } = await import('../src/server/reconciler/requests.js');
  const asking = { question: 'Who speaks about the wall?', language: 'English', columns };
  answers = (user) => ('posts' in user ? { sections: [{ title: '', statements: [{ text: 'a', findings: [1] }] }] } : 'values' in user ? { names: [] } : { groups: [] });
  for (const [count, inputChars] of [[3, 60_000], [120, 9000], [120, 4000]] as const) {
    asked = [];
    const findings = Array.from({ length: count }, (_, i) => finding(i + 1));
    expect(await run(findings, { inputChars })).toMatchObject({ ok: true });
    const told = requestsAtMost({ asking, findings, read: count + 5, settings: settings({ inputChars }) });
    const all = (of: { system: string; user: string }[]) => of.map((r) => r.system + r.user).sort();
    expect(all(told)).toEqual(all(asked.map((c) => ({ system: c.system, user: c.sent }))));
  }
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
  // The requests whose answer grows with them keep to the budget, the others to four times as much.
  expect(Math.max(...sizes.slice(0, -2))).toBeLessThanOrEqual(60_000);
  expect(Math.max(...sizes)).toBeLessThanOrEqual(240_000);
  expect(asked.length).toBeLessThan(10);
  expect(asked.filter((c) => 'values' in c.user).flatMap((c) => c.user.values.flatMap((v: Asked) => Object.values(v.values))).length).toBe(201);
});
