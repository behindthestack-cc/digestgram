import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { commentsApp } from './helpers/commentsApp.js';
import { seedSelection } from './helpers/commentedSelection.js';
import { fakeGateway } from './helpers/fakeGateway.js';
import type { CommentSpec } from './helpers/fake-comments-telegram.js';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AnalysisBody } from '../src/client/questions/AnalysisBody.js';
import { facetsOf, filterFindings, filterToParams, NO_FILTER, NO_SORT, paramsToFilter } from '../src/shared/findingFilter.js';
import { parseCsv } from './helpers/parseCsv.js';
import { unzip } from './helpers/unzip.js';
import { reactionOf, type CountedComment } from '../src/shared/commentNumbers.js';
import type { AnalysisView, FindingView } from '../src/shared/questions.js';
import { appOf, noCheck } from './helpers/appOf.js';

/**
 * The side of a comment towards its post (#125) is Jev's, counted by the rules of the comment set. No
 * reader gives it, and it doesn't move once the question was asked.
 */

interface SentPost {
  post: number;
  text: string;
  comments?: { comment: number; by: string; context?: true; text: string }[];
}

const models = vi.hoisted(() => ({ calls: [] as { system: string; user: string }[], broken: 0 }));

/** The reader notes every comment it is asked about, twice where it says "[two]". */
const reading = (posts: SentPost[]) => ({
  findings: posts.flatMap((p) =>
    (p.comments ?? [])
      .filter((c) => !c.context)
      .flatMap((c) =>
        (c.text.includes('[two]') ? ['one', 'another'] : ['one']).map((which) => ({
          post: p.post,
          comment: c.comment,
          quote: c.text,
          translation: `${which}: ${c.text}`,
          values: { echo: which },
        })),
      ),
  ),
});

vi.mock('../src/server/llm.js', async (original) => ({
  ...(await original<object>()),
  listModels: vi.fn(async () => ({ chat: [], decisions: [] })),
  chat: vi.fn(async (request: { model: string; system: string; user: string }) => {
    models.calls.push(request);
    const of = { model: request.model, usage: { inputTokens: 100, outputTokens: 50, costUsd: 0.001 } };
    const body = JSON.parse(request.user.split('\n\nYour previous')[0]!) as { posts?: SentPost[]; findings?: unknown[]; sets?: { set: number }[] };
    if (Array.isArray(body.posts)) {
      if (models.broken > 0) return models.broken--, { ...of, text: 'no' };
      return { ...of, text: JSON.stringify(reading(body.posts)) };
    }
    const answer = body.sets
      ? { sets: body.sets.map((s) => ({ set: s.set, same: [] })) }
      : request.system.includes('"groups"')
        ? { groups: [] }
        : { sections: [{ title: '', statements: [{ text: 'A.', findings: [1] }] }] };
    return { ...of, text: JSON.stringify(answer) };
  }),
}));

let t: Awaited<ReturnType<typeof commentsApp>>;
const gateway = fakeGateway();
beforeAll(async () => {
  t = await commentsApp(async () => {
    const { registerRuns } = await import('../src/server/api/runs.js');
    const { registerQuestions } = await import('../src/server/questions/routes.js');
    const { registerFindings } = await import('../src/server/questions/findingRoutes.js');
    const { registerMissingParts } = await import('../src/server/questions/missingRoutes.js');
    const { registerTrials } = await import('../src/server/questions/trialRoutes.js');
    const { registerExport } = await import('../src/server/export/routes.js');
    const { registerDeletion } = await import('../src/server/api/deletion.js');
    const { registerComments } = await import('../src/server/comments/routes.js');
    const { registerCommentJudging } = await import('../src/server/comments/judgeRoutes.js');
    return appOf(registerRuns, registerQuestions(noCheck), registerFindings, registerMissingParts, registerTrials, registerExport, registerDeletion, registerComments, registerCommentJudging);
  }, { llm: { maxConcurrency: 1 } });
  gateway.install();
  (await import('../src/server/secrets.js')).setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
});
beforeEach(() => {
  models.calls.length = 0;
  models.broken = 0;
  gateway.reset();
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await t.close();
});

let next = 0;
const person = (who: number, text: string): CommentSpec => ({ sender: 'person', who, text });

/** One post with comments per thread; a post whose text is '' has none. */
async function commented(threads: { text?: string; comments: CommentSpec[] }[]) {
  const n = ++next;
  const made = await seedSelection(t.fake, [
    {
      username: `gull${n}`,
      tgId: `${900 + n}`,
      posts: threads.map(({ text, comments }, p) => ({
        msgId: p + 1,
        text: text ?? `Post ${p + 1} says the pier is closed.`,
        comments: comments.length,
        thread: { comments, size: comments.length },
      })),
    },
  ]);
  return made;
}

const ask = async (selectionId: string, setId: string, more: object = {}) => {
  const columns = [{ name: 'echo', description: '', type: 'text', values: [] }];
  const { status, body } = await t.json('POST', `/api/selections/${selectionId}/analyses`, { question: 'What about the pier?', columns, comments: { set: setId }, ...more });
  expect(status, JSON.stringify(body)).toBe(202);
  await t.ended(body.runId);
  return body.analysisId as string;
};
const view = async (id: string): Promise<AnalysisView> => (await t.json('GET', `/api/analyses/${id}`)).body.analysis;
const findingsOf = async (id: string): Promise<FindingView[]> => (await t.json('GET', `/api/analyses/${id}/findings`)).body.findings;

/** The side of every comment finding by what the comment says. */
const sidesByQuote = async (id: string) => Object.fromEntries((await findingsOf(id)).map((f) => [f.quote, f.commentSide]));

/** The numbers that the page of the set has of these posts, from its own answers. */
async function setNumbers(setId: string) {
  const { set } = (await t.json('GET', `/api/comments/${setId}`)).body;
  const of = (key: 'support' | 'oppose' | 'mixed' | 'unrelated' | 'unsure') => set.posts.reduce((n: number, p: any) => n + p.reaction[key], 0);
  return { support: of('support'), oppose: of('oppose'), mixed: of('mixed'), unrelated: of('unrelated'), unsure: of('unsure') };
}

/** A count of its own, from the rows: what Jev stored of each comment the analysis read. */
async function fromRows(setId: string, only?: ReadonlySet<string>) {
  const db = (await import('../src/server/db.js')).getDb();
  const rows = db
    .prepare(
      `SELECT c.sender, c.text, p.text AS post, a.answer FROM comments c
       JOIN collection_posts p ON p.id = c.post_id
       LEFT JOIN comment_answers a ON a.set_id = c.set_id AND a.post_id = c.post_id AND a.msg_id = c.msg_id AND a.question = 'stance'
       WHERE c.set_id = ? AND c.context = 0 AND trim(c.text) <> ''`,
    )
    .all(setId) as { sender: string; text: string; post: string; answer: string | null }[];
  const counts = { support: 0, oppose: 0, mixed: 0, unrelated: 0, unsure: 0, none: 0 };
  for (const r of rows) {
    if (only && !only.has(r.text.trim())) continue;
    const said = r.answer === null ? null : (JSON.parse(r.answer) as { choice: keyof typeof counts; confidence: number } | null);
    if (r.sender !== 'commenter' || r.post.trim() === '' || !said) counts.none++;
    else counts[said.confidence >= 0.6 ? said.choice : 'unsure']++;
  }
  return counts;
}

const THREADS = [
  {
    comments: [
      person(1, 'Good, close it [support] a'),
      person(2, 'No, keep it open [oppose] b'),
      person(3, 'Yes and no [mixed] c'),
      person(4, 'What time is it d'),
      person(5, 'Maybe not [oppose][unsure] e'),
      { sender: 'self', text: 'The channel answers [support] f' } as CommentSpec,
      person(6, 'Twice over [oppose][two] g'),
    ],
  },
  { text: '', comments: [person(1, 'About a picture [oppose] h')] },
];

describe('the side of a comment towards its post', () => {
  it('is Jev’s, on every finding of the comment, and counted per comment as the page of the set counts it', async () => {
    const made = await commented(THREADS);
    const { setId } = await t.fetchComments(made.selectionId, { perPost: 100 });
    const id = await ask(made.selectionId, setId);

    expect(await sidesByQuote(id)).toEqual({
      'Good, close it [support] a': 'support',
      'No, keep it open [oppose] b': 'oppose',
      'Yes and no [mixed] c': 'mixed',
      'What time is it d': 'unrelated',
      'Maybe not [oppose][unsure] e': 'unsure',
      'The channel answers [support] f': 'none',
      'Twice over [oppose][two] g': 'oppose',
      'About a picture [oppose] h': 'none',
    });
    const findings = await findingsOf(id);
    expect(findings.filter((f) => f.commentSide === 'oppose')).toHaveLength(3);
    // Comments are counted, not findings: two opposed comments, and the post without text and the channel not judged.
    const sides = (await view(id)).comments!.sides;
    expect(sides).toEqual({ support: 1, oppose: 2, mixed: 1, unrelated: 1, unsure: 1, none: 2 });
    const { none, ...stances } = sides!;
    expect(stances).toEqual(await setNumbers(setId));
    expect(sides).toEqual(await fromRows(setId));
    // Nothing of it is asked of a reader.
    for (const call of models.calls.filter((c) => c.user.includes('"posts":['))) expect(call.system + call.user).not.toMatch(/stance|takes no side/i);
  });

  it('is the same everywhere for generated sets, whole, in part and narrowed, by a plain count of the rows', async () => {
    let seed = 1250;
    const roll = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const marks = ['[support]', '[oppose]', '[mixed]', '', '[oppose][unsure]', '[support][unsure]', '[oppose][two]', '[silent]'];
    // Jev gives no answer about some.
    gateway.answer = (answers, request) => {
      const silent = new Set(request.state.comments.filter((c) => c.text.includes('[silent]')).map((c) => c.id));
      return Object.fromEntries(Object.entries(answers).filter(([name]) => !silent.has(name.split('_')[1]!)));
    };
    for (let round = 0; round < 6; round++) {
      const made = await commented(
        Array.from({ length: 2 + roll(3) }, (_, p) => ({
          ...(roll(4) === 0 ? { text: '' } : {}),
          comments: Array.from({ length: p === 0 ? 30 : roll(12) }, (_, c): CommentSpec => {
            const text = roll(8) === 0 ? '' : `Said ${round}.${p}.${c} ${marks[roll(marks.length)]}`;
            return roll(9) === 0 ? ({ sender: 'self', text } as CommentSpec) : person(roll(5), text);
          }),
        })),
      );
      const { setId } = await t.fetchComments(made.selectionId, { perPost: 100 });
      // Small parts, so that a post stands in several entries; in some rounds the first one fails.
      models.broken = round % 2 === 0 ? 0 : 2;
      models.calls.length = 0;
      const onlyPosts = roll(2) === 0;
      const id = await ask(made.selectionId, setId, { partChars: 1500, comments: { set: setId, onlyPosts } });
      const { comments } = await view(id);
      const findings = await findingsOf(id);
      // The reader notes every comment it reads, so those with a finding are the ones that were read.
      const read = new Set(findings.map((f) => f.quote.trim()));
      const plain = await fromRows(setId, read);
      expect(comments!.read, `round ${round}`).toBe(read.size);
      expect(comments!.sides, `round ${round}`).toEqual(plain);
      const { support, oppose, mixed, unrelated, unsure, none } = plain;
      const write = JSON.parse(models.calls.map((c) => c.user).find((user) => user.includes('"commentSides"'))!);
      expect(write.commentSides).toEqual({ read: read.size, forThePost: support, againstThePost: oppose, both: mixed, noSide: unrelated, unsure, notJudged: none });
      const inTable = { support: 0, oppose: 0, mixed: 0, unrelated: 0, unsure: 0, none: 0 };
      for (const side of new Map(findings.map((f) => [f.quote, f.commentSide!])).values()) inTable[side]++;
      expect(inTable, `round ${round}`).toEqual(plain);
      if (round % 2 === 0) expect(plain).toMatchObject(await setNumbers(setId));
    }
  });

  it('has a column of its own in the table, the filter, the dialog, the trial and the CSV', async () => {
    const made = await commented(THREADS);
    const { setId } = await t.fetchComments(made.selectionId, { perPost: 100 });
    const id = await ask(made.selectionId, setId);
    const analysis = await view(id);
    const findings = await findingsOf(id);
    const page = renderToStaticMarkup(createElement(AnalysisBody, { analysis, findings }));
    expect(page).toContain('>The comment</');
    expect(page).toContain('against the post');

    const against = filterFindings(findings, paramsToFilter(new URLSearchParams('side=oppose')).filter, analysis.columns);
    expect(against.map((f) => f.quote).sort()).toEqual(['No, keep it open [oppose] b', 'Twice over [oppose][two] g', 'Twice over [oppose][two] g']);
    expect(facetsOf(findings, NO_FILTER, analysis.columns).sides).toEqual([
      { value: 'support', count: 1 },
      { value: 'oppose', count: 3 },
      { value: 'mixed', count: 1 },
      { value: 'unrelated', count: 1 },
      { value: 'unsure', count: 1 },
      { value: 'none', count: 2 },
    ]);
    expect(filterToParams({ ...NO_FILTER, side: 'unsure' }, NO_SORT).toString()).toBe('side=unsure');

    const { post } = (await t.json('GET', `/api/analyses/${id}/findings/${against[0]!.number}/post`)).body;
    expect(post.comment.side).toBe('oppose');

    const zip = unzip((await t.app.inject({ method: 'GET', url: `/api/analyses/${id}/export` })).rawPayload);
    const [header, ...rows] = parseCsv(zip['findings.csv']!);
    const column = header!.indexOf('the comment: side towards the post');
    expect(column).toBeGreaterThan(header!.indexOf('author of the comment') - 1);
    const sideOf = Object.fromEntries(rows.map((r) => [r[header!.indexOf('quote')], r[column]]));
    expect(sideOf['No, keep it open [oppose] b']).toBe('against the post');
    expect(sideOf['The channel answers [support] f']).toBe('not judged');

    const trial = await t.json('POST', `/api/selections/${made.selectionId}/trials`, { question: 'What about the pier?', comments: { set: setId }, draw: 1 });
    expect(trial.status, JSON.stringify(trial.body)).toBe(202);
    await t.ended(trial.body.runId);
    const tried = (await t.json('GET', `/api/trials/${trial.body.trialId}`)).body.trial;
    expect(tried.findings.find((f: FindingView) => f.quote.includes('[oppose] b')).commentSide).toBe('oppose');
  });

  it('opens an analysis whose findings have no side, which says so', async () => {
    const made = await commented(THREADS);
    const { setId } = await t.fetchComments(made.selectionId, { perPost: 100 });
    const id = await ask(made.selectionId, setId);
    // As an analysis was stored before the side was recorded.
    const db = (await import('../src/server/db.js')).getDb();
    db.prepare('UPDATE findings SET comment_side = NULL WHERE analysis_id = ?').run(id);
    db.prepare("UPDATE analyses SET snapshot = json_remove(snapshot, '$.comments.sidesByPost') WHERE id = ?").run(id);
    const analysis = await view(id);
    const findings = await findingsOf(id);
    expect(analysis.comments).not.toHaveProperty('sides');
    expect(renderToStaticMarkup(createElement(AnalysisBody, { analysis, findings }))).toContain('not recorded');
  });

  it('stays as it was asked: asking Jev again and deleting the set move nothing', async () => {
    const made = await commented([{ comments: [person(1, 'Close it [support] i'), person(2, 'Keep it [oppose] j'), person(3, 'Leave it [oppose] k')] }]);
    // Jev answers nothing about the second and third comment of the thread.
    gateway.answer = (answers, request) => {
      const silent = new Set(request.state.comments.filter((c) => !c.text.includes('[support]')).map((c) => `stance_${c.id}`));
      return Object.fromEntries(Object.entries(answers).filter(([name]) => !silent.has(name)));
    };
    const { setId } = await t.fetchComments(made.selectionId);
    const id = await ask(made.selectionId, setId);
    const before = { sides: (await view(id)).comments!.sides, of: await sidesByQuote(id) };
    expect(before.sides).toMatchObject({ support: 1, oppose: 0, none: 2 });

    gateway.answer = null;
    const judged = await t.json('POST', `/api/comments/${setId}/judgement`, {});
    expect(judged.status, JSON.stringify(judged.body)).toBe(202);
    await t.ended(judged.body.runId);
    expect(await setNumbers(setId)).toMatchObject({ support: 1, oppose: 2 });
    expect({ sides: (await view(id)).comments!.sides, of: await sidesByQuote(id) }).toEqual(before);

    const { token } = (await t.json('GET', `/api/comments/${setId}/deletion`)).body;
    expect((await t.json('DELETE', `/api/comments/${setId}`, { token })).status).toBe(200);
    expect({ sides: (await view(id)).comments!.sides, of: await sidesByQuote(id) }).toEqual(before);
  });

  it('counts only what was read, also after the missing parts are read', async () => {
    const comments = Array.from({ length: 40 }, (_, i) => person(i % 7, `${['Fine [support]', 'No [oppose]', 'Eh', 'No? [oppose][unsure]'][i % 4]} ${i}`));
    const made = await commented([{ comments }, { comments: [person(1, 'Sure [support] last')] }]);
    const { setId } = await t.fetchComments(made.selectionId);
    // Nothing readable comes for the first request, nor for its repair.
    models.broken = 2;
    const id = await ask(made.selectionId, setId, { partChars: 2000 });
    const early = (await view(id)).comments!;
    expect(early.read).toBeLessThan(41);
    expect(Object.values(early.sides!).reduce((a, b) => a + b, 0)).toBe(early.read);
    const missing = await t.json('POST', `/api/analyses/${id}/missing-parts`);
    expect(missing.status, JSON.stringify(missing.body)).toBe(202);
    await t.ended(missing.body.runId);
    expect((await view(id)).comments!.sides).toEqual(await fromRows(setId));
    const expected = reactionOf(
      comments.map((c): CountedComment => {
        const text = c.text!;
        const stance = text.includes('[support]') ? 'support' : text.includes('[oppose]') ? 'oppose' : 'unrelated';
        return { sender: 'commenter', text: true, stance, confidence: text.includes('[unsure]') ? 0.4 : 0.7, hostile: 0 };
      }),
      { postHasText: true, hostileFrom: 0.5, sureFrom: 0.6 },
    );
    expect((await view(id)).comments!.sides).toMatchObject({ support: expected.support + 1, oppose: expected.oppose, unsure: expected.unsure });
  });

  it('counts the posts that only were asked about, and tells the writer the numbers the page shows', async () => {
    const made = await commented([
      { comments: [person(1, 'Close it [support] m'), person(2, 'Keep it [oppose] n')] },
      { comments: [person(3, 'Keep that too [oppose] o'), person(4, 'Never [oppose] p'), person(5, 'Hm q')] },
    ]);
    const { setId } = await t.fetchComments(made.selectionId);
    // The answer of the first cites one finding, so the follow-up reads one post of the two.
    const first = await ask(made.selectionId, setId);
    models.calls.length = 0;
    const id = await ask(made.selectionId, setId, { only: { kind: 'analysis', id: first } });
    const analysis = await view(id);
    expect(analysis.posts).toBe(1);

    const findings = await findingsOf(id);
    const plain = { support: 0, oppose: 0, mixed: 0, unrelated: 0, unsure: 0, none: 0 };
    for (const f of new Map(findings.map((f) => [f.quote, f.commentSide!])).values()) plain[f as keyof typeof plain]++;
    expect(analysis.comments!.sides).toEqual(plain);
    expect(analysis.comments!.read).toBe(findings.length);

    const write = models.calls.map((c) => c.user).find((user) => user.includes('"commentSides"'))!;
    const { support, oppose, mixed, unrelated, unsure, none } = plain;
    expect(JSON.parse(write).commentSides).toEqual({ read: findings.length, forThePost: support, againstThePost: oppose, both: mixed, noSide: unrelated, unsure, notJudged: none });
  });

  it('counts just the posts with these comments, also among cited ones, as the page of the set counts them', async () => {
    const made = await commented([
      { text: 'The crane stays.', comments: [person(1, 'Good [support] r'), person(2, 'Bad [oppose] s')] },
      { text: 'Nobody answers this.', comments: [] },
      { text: 'The ferry goes.', comments: [person(3, 'Bad too [oppose] t'), person(4, 'Who knows [oppose][unsure] u'), person(5, 'Hm v')] },
    ]);
    const { setId } = await t.fetchComments(made.selectionId);
    const written = () => models.calls.filter((c) => c.user.includes('"commentSides"')).at(-1)!;
    const sent = (s: { support: number; oppose: number; mixed: number; unrelated: number; unsure: number; none: number }) => ({ forThePost: s.support, againstThePost: s.oppose, both: s.mixed, noSide: s.unrelated, unsure: s.unsure, notJudged: s.none });

    const narrowed = await ask(made.selectionId, setId, { comments: { set: setId, onlyPosts: true } });
    const all = await view(narrowed);
    expect(all).toMatchObject({ posts: 2, comments: { onlyOf: 3, read: 5 } });
    expect(all.comments!.sides).toEqual({ ...(await setNumbers(setId)), none: 0 });
    expect(all.comments!.sides).toEqual(await fromRows(setId));
    const write = written();
    expect(JSON.parse(write.user).posts).toEqual({ read: 2, withFindings: 0, of: 3 });
    expect(JSON.parse(write.user).commentSides).toEqual({ read: 5, ...sent(all.comments!.sides!) });
    // The lines of both, each once: the rules of comments, then which posts were read, then what isn't sent.
    const at = ['"commentSides" says', 'Only the posts whose comments were fetched were read', 'There is no "counts"'].map((line) => {
      expect(write.system.split(line), line).toHaveLength(2);
      return write.system.indexOf(line);
    });
    expect([...at].sort((a, b) => a - b)).toEqual(at);

    // The answer of the first cites one finding, so only that finding's post is asked about.
    const cited = await ask(made.selectionId, setId, { comments: { set: setId, onlyPosts: true }, only: { kind: 'analysis', id: narrowed } });
    const one = await view(cited);
    expect(one.posts).toBe(1);
    const { set } = (await t.json('GET', `/api/comments/${setId}`)).body;
    const quotes = (await findingsOf(cited)).map((f) => f.quote);
    const page = set.posts.find((p: any) => p.excerpt === (quotes.includes('Good [support] r') ? 'The crane stays.' : 'The ferry goes.')).reaction;
    const { support, oppose, mixed, unrelated, unsure } = page;
    expect(one.comments!.sides).toEqual({ support, oppose, mixed, unrelated, unsure, none: 0 });
    expect(JSON.parse(written().user).commentSides).toEqual({ read: quotes.length, ...sent(one.comments!.sides!) });
  });
});
