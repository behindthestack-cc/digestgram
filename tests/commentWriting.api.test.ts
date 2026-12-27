import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AnalysisBody } from '../src/client/questions/AnalysisBody.js';
import { commentsApp } from './helpers/commentsApp.js';
import { seedSelection } from './helpers/commentedSelection.js';
import { fakeGateway } from './helpers/fakeGateway.js';
import { unzip } from './helpers/unzip.js';
import type { CommentSpec } from './helpers/fake-comments-telegram.js';
import type { AnalysisView, FindingView } from '../src/shared/questions.js';
import { appOf, noCheck } from './helpers/appOf.js';

/**
 * What the writer of an answer is told of comments, and what code counts beside what it writes (#125):
 * the sides towards the posts, who says what under one post, and statements that rest on counts.
 */

interface SentPost {
  post: number;
  comments?: { comment: number; context?: true; text: string }[];
}
type Body = Record<string, any>;

const models = vi.hoisted(() => ({
  calls: [] as { system: string; user: string }[],
  /** The statements that the writer writes. */
  statements: [{ text: 'A.', findings: [1] }] as { text: string; findings: number[] }[],
}));

/** Every comment is a finding; "#x" in a comment puts its findings into one group. */
const reading = (posts: SentPost[]) => ({
  findings: posts.flatMap((p) =>
    (p.comments ?? []).filter((c) => !c.context).map((c) => ({ post: p.post, comment: c.comment, quote: c.text, translation: c.text, values: { aim: 'another comment or commenter' } })),
  ),
});

const groupsByTag = (findings: { finding: number; text: string }[]) => {
  const by = new Map<string, number[]>();
  for (const f of findings) {
    const tag = /#\w+/.exec(f.text)?.[0];
    if (tag) by.set(tag, [...(by.get(tag) ?? []), f.finding]);
  }
  return [...by.values()].filter((g) => g.length > 1);
};

vi.mock('../src/server/llm.js', async (original) => ({
  ...(await original<object>()),
  listModels: vi.fn(async () => ({ chat: [], decisions: [] })),
  chat: vi.fn(async (request: { model: string; system: string; user: string }) => {
    models.calls.push(request);
    const of = { model: request.model, usage: { inputTokens: 100, outputTokens: 50, costUsd: 0.001 } };
    const body = JSON.parse(request.user.split('\n\nYour previous')[0]!) as Body;
    const text = (value: unknown) => ({ ...of, text: JSON.stringify(value) });
    if (Array.isArray(body.posts)) return text(reading(body.posts));
    if (body.sets) return text({ sets: body.sets.map((s: any) => ({ set: s.set, same: s.findings.map((f: any) => f.finding) })) });
    if (body.findings) return text({ groups: groupsByTag(body.findings) });
    if (body.groups?.[0]?.group !== undefined) return text({ groups: [] });
    if (body.values) return text({ names: [] });
    return text({ sections: [{ title: 'What commenter 7 says', statements: models.statements }] });
  }),
}));

let t: Awaited<ReturnType<typeof commentsApp>>;
const gateway = fakeGateway();
beforeAll(async () => {
  t = await commentsApp(async () => {
    const { registerRuns } = await import('../src/server/api/runs.js');
    const { registerQuestions } = await import('../src/server/questions/routes.js');
    const { registerExport } = await import('../src/server/export/routes.js');
    const { registerComments } = await import('../src/server/comments/routes.js');
    return appOf(registerRuns, registerQuestions(noCheck), registerExport, registerComments);
  }, { llm: { maxConcurrency: 1 } });
  gateway.install();
  (await import('../src/server/secrets.js')).setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
});
beforeEach(() => {
  models.calls.length = 0;
  models.statements = [{ text: 'A.', findings: [1] }];
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await t.close();
});

let next = 0;
const person = (who: number, text: string): CommentSpec => ({ sender: 'person', who, text });

async function analysed(posts: { text: string; comments: CommentSpec[] }[]) {
  const n = ++next;
  const { selectionId } = await seedSelection(t.fake, [
    {
      username: `tern${n}`,
      tgId: `${1200 + n}`,
      posts: posts.map(({ text, comments }, p) => ({ msgId: p + 1, text, comments: comments.length, thread: { comments, size: comments.length } })),
    },
  ]);
  const { setId } = await t.fetchComments(selectionId);
  const columns = [{ name: 'aim', description: '', type: 'list', values: ['the post or what it reports', 'another comment or commenter'] }];
  const { status, body } = await t.json('POST', `/api/selections/${selectionId}/analyses`, { question: 'How do they react?', columns, comments: { set: setId } });
  expect(status, JSON.stringify(body)).toBe(202);
  await t.ended(body.runId);
  const id = body.analysisId as string;
  const analysis = (await t.json('GET', `/api/analyses/${id}`)).body.analysis as AnalysisView;
  const findings = (await t.json('GET', `/api/analyses/${id}/findings`)).body.findings as FindingView[];
  const page = renderToStaticMarkup(createElement(AnalysisBody, { analysis, findings }));
  const zip = unzip((await t.app.inject({ method: 'GET', url: `/api/analyses/${id}/export` })).rawPayload);
  /** The words of the page without its tags. */
  const words = page.replace(/<!-- -->/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  const write = models.calls.filter((c) => !c.user.includes('"posts":[') && !c.user.startsWith('{"columns"')).at(-1)!;
  return { id, setId, selectionId, analysis, findings, page, words, zip, write: { system: write.system, user: JSON.parse(write.user) as Body } };
}

describe('a neutral post under which commenters oppose each other', () => {
  const posts = [
    {
      text: 'The council meets on Monday about the pier.',
      comments: [
        person(1, 'You are wrong, the pier was rebuilt #a'),
        person(2, 'No, it never was, you liar #a'),
        person(3, 'The harbour master should go #b'),
        person(4, 'He should stay #b'),
      ],
    },
  ];

  it('gives no number that says they oppose the post, to the writer or on the page', async () => {
    models.statements = [{ text: 'The commenters argue with each other.', findings: [1, 2] }];
    const { write, words, zip, analysis } = await analysed(posts);
    expect(analysis.comments!.sides).toEqual({ support: 0, oppose: 0, mixed: 0, unrelated: 4, unsure: 0, none: 0 });
    expect(write.user.commentSides).toEqual({ read: 4, forThePost: 0, againstThePost: 0, both: 0, noSide: 4, unsure: 0, notJudged: 0 });
    for (const g of write.user.groups) expect(g.sides).toEqual({ noSide: 2 });
    expect(write.system).toContain('Only "commentSides" and the "sides" of a group say how many');
    expect(write.system).toContain('in the same sentence');
    const sentence = 'How the 4 comments that were read stand to their posts, as Jev had judged when the question was asked: 0 for, 0 against, 4 no side, 0 unsure and 0 not judged.';
    expect(words.split(sentence)).toHaveLength(2);
    expect(words).not.toMatch(/[1-9] against|[1-9] opposes?\b/);
    expect(zip['method.md']).toContain(sentence);
    // A title or statement never names a commenter by a number.
    expect(words).not.toContain('commenter 7');
  });
});

describe('one account that writes four times and a second one', () => {
  const posts = [
    {
      text: 'Post 1 says the pier is closed.',
      comments: [
        person(1, 'Close it #a one'),
        person(1, 'Close it now #a two'),
        person(1, 'It is rotten #b three'),
        person(1, 'Nobody repairs it #b four'),
        person(2, 'It is rotten indeed #c five'),
        person(2, 'Nobody repairs anything #c six'),
      ],
    },
  ];

  it('is told to the writer as one, and counted by code beside every statement, whatever the writer writes', async () => {
    models.statements = [
      { text: 'Several commenters say it, while others disagree.', findings: [1, 2, 3, 4] },
      { text: 'Many say it.', findings: [1, 2, 5] },
    ];
    const { write, words, zip, page, analysis } = await analysed(posts);
    expect(write.user.groups.map((g: Body) => g.saidBy)).toEqual([
      [{ underPost: 1, numbers: [1] }],
      [{ underPost: 1, numbers: [1] }],
      // Said only there: the line beneath a statement says how many commenters it is by.
      undefined,
    ]);
    // All of a group by one person is told, or “several comments” would sound like several people.
    expect(write.user.groups.map((g: Body) => g.in)).toEqual(['comments by the same commenter', 'comments by the same commenter', 'comments by the same commenter']);
    expect(write.system).toContain('“the same commenter”');
    // How many comments gave a finding is a number of its own: the columns count some of them twice.
    expect(write.user.comments).toEqual({ read: 6, of: 6, withFindings: 6 });
    const [one, two] = analysis.answer!.sections[0]!.statements;
    expect(one!.said).toEqual({ comments: { comments: 4, posts: 1, commenters: 1 } });
    expect(two!.said).toEqual({ comments: { comments: 3, posts: 1, commenters: 2 } });
    expect(words).toContain('4 comments, all by one commenter');
    expect(words).toContain('3 comments by 2 commenters');
    // The warning is marked so that it is seen.
    expect(page).toMatch(/<span[^>]*rounded-full[^>]*><bdi[^>]*>4 comments, all by one commenter/);
    // The groups keep to the same rule.
    expect(words).toContain('2 comments, all by one commenter');
    expect(zip['answer.md']).toContain('4 comments, all by one commenter');
    expect(zip['answer.md']).toContain('3 comments by 2 commenters');
  });
});

describe('one account under two posts', () => {
  const posts = [
    { text: 'Post 1 says the pier is closed.', comments: [person(9, 'Nonsense one #a'), person(1, 'Close it #x here'), person(8, 'Other #q')] },
    { text: 'Post 2 says the bridge is closed.', comments: [person(1, 'Close that #x there')] },
  ];

  it('is connected by nothing that the app or a request says', async () => {
    models.statements = [{ text: 'Close them.', findings: [2, 4] }];
    const { write, words, zip, analysis, findings, id } = await analysed(posts);
    const joint = write.user.groups.find((g: Body) => g.findings.length === 2);
    // Each stands in this group alone, under either post: no number of anybody is given.
    expect(joint).not.toHaveProperty('saidBy');
    expect(joint).not.toHaveProperty('commenters');
    expect(analysis.answer!.sections[0]!.statements[0]!.said).toEqual({ comments: { comments: 2, posts: 2 } });
    expect(words).toContain('2 comments under 2 posts');
    expect(words).not.toMatch(/by one commenter|by 1 commenter/);
    for (const said of [JSON.stringify(analysis), JSON.stringify(findings), words, ...Object.values(zip)]) expect(said).not.toMatch(/(?<!comment or )commenter\W{0,2}\d|"saidBy"|underPost/);
    for (const call of models.calls) expect(call.user).not.toMatch(/"commenter" ?: ?[0-9]|commenterId/);
    expect(id).toBeTruthy();
  });
});

describe('comments of commenters, the channel, an admin and a bot', () => {
  const by = (sender: 'self' | 'group' | 'bot', text: string): CommentSpec => ({ sender, who: 0, text });
  const posts = [
    {
      text: 'Post 1 says the pier is closed.',
      comments: [person(1, 'Close it one #a'), person(1, 'Close it two #a'), person(2, 'Close it three'), by('group', 'Close it four'), by('self', 'Close it five'), by('bot', 'Close it six')],
    },
    { text: 'Post 2 says the bridge is closed.', comments: [person(3, 'Close that'), by('self', 'Close that too')] },
  ];

  it('are all counted beneath a statement that cites them, under one and several posts', async () => {
    models.statements = [
      { text: 'Close it.', findings: [1, 2, 3, 4] },
      { text: 'All of it.', findings: [1, 2, 3, 4, 5, 6] },
      { text: 'اسکله', findings: [1, 4, 7, 8] },
    ];
    const { words, zip } = await analysed(posts);
    for (const line of [
      '3 comments by 2 commenters, 1 by an admin',
      '3 comments by 2 commenters, 1 by the channel itself, 1 by an admin, 1 by a bot',
      '4 comments under 2 posts, 1 of them by the channel itself, 1 by an admin',
    ]) {
      expect(words).toContain(line);
      // As a piece of its own: after a text from the right its first number would stand at the end.
      expect(zip['answer.md']).toContain(` — \u2066${line}\u2069`);
    }
    // A group's too.
    expect(zip['answer.md']).toContain(' — **\u20662 comments, all by one commenter\u2069**');
  });
});

describe('a set that Jev hasn’t judged', () => {
  it('says so instead of “none against”, to the writer and on the page', async () => {
    gateway.answer = () => ({});
    const { write, words } = await analysed([{ text: 'Post 1 says the pier is closed.', comments: [person(1, 'Close it [support]'), person(2, 'Keep it [oppose]')] }]).finally(() => (gateway.answer = null));
    expect(write.user.commentSides).toMatchObject({ read: 2, forThePost: 0, againstThePost: 0, notJudged: 2 });
    expect(write.system).toContain('where none was judged, say that, and not that none is against');
    expect(words).toContain('Jev hadn’t judged any of the 2 comments that were read when the question was asked');
    expect(words).not.toMatch(/0 against|How to read these numbers/);
  });
});

describe('a statement that names no finding', () => {
  const posts = [{ text: 'Post 1 says the pier is closed.', comments: [person(1, 'Close it [support] #a'), person(2, 'Keep it [oppose] #a'), person(3, 'Keep [oppose] it')] }];

  it('says it is counted from the table where all its numbers are counts of the request', async () => {
    models.statements = [
      { text: 'Of 3 comments, 1 is for the post and 2 are against it, 0 unsure.', findings: [] },
      { text: '۲ نظر مخالف است.', findings: [] },
      { text: 'As many as 57 oppose it.', findings: [] },
      { text: 'People argue.', findings: [] },
      { text: 'About 2.3 of them.', findings: [] },
      { text: '2% of them.', findings: [] },
      { text: '3 comments say it.', findings: [99] },
      // No count, though its digits are among them.
      { text: '1/3 of them.', findings: [] },
      { text: 'Some 2 percent.', findings: [] },
      { text: 'COVID-2 is the subject.', findings: [] },
      // Of two groups of the request, and of none of the counts of the whole.
      { text: 'Of the commenters 1 and 2, 3 comments.', findings: [] },
    ];
    const { words, zip, analysis } = await analysed(posts);
    expect(analysis.answer!.sections[0]!.statements.map((s) => s.counted ?? false)).toEqual([true, true, false, false, false, false, false, false, false, false, false]);
    expect(words.match(/counted from the table/g)).toHaveLength(2 + 1);
    expect(words.match(/no finding named/g)!.length).toBeGreaterThanOrEqual(4);
    expect(zip['answer.md']).toContain('counted from the table');
  });
});
