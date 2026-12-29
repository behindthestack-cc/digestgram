import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { LinkedCheck } from '../../src/shared/linkedCheck.js';
import type { PromptEntry } from '../../src/shared/prompts.js';
import type { ScopeCheckView, ScopeEstimate } from '../../src/shared/scopeCheck.js';
import { unzip } from '../helpers/unzip.js';
import { commentsApp } from '../helpers/commentsApp.js';
import { seedSelection } from '../helpers/commentedSelection.js';
import { appOf } from '../helpers/appOf.js';

/**
 * A scope check looks at the posts of a selection and never at their comments (ADR 0004): the same
 * selection, with and without comments, is checked the same way, request for request.
 */

/** Everything that was sent to a model. */
const sent = vi.hoisted(() => [] as { what: 'decide' | 'chat'; body: string }[]);

vi.mock('../../src/server/llm.js', async (original) => ({
  ...(await original<object>()),
  listModels: vi.fn(async () => ({ chat: [], decisions: [] })),
  decide: vi.fn(async (request: { state: { posts: { id: string; text: string }[] } }) => {
    sent.push({ what: 'decide', body: JSON.stringify(request) });
    const answers = Object.fromEntries(request.state.posts.map((p) => [`help_${p.id}`, { type: 'noul', noul: p.text.includes('ferry') ? 0.9 : 0.3 }]));
    return { answers, model: 'typesafe/jev-1.16', usage: { inputTokens: 1, outputTokens: 1, costUsd: 0.0001 } };
  }),
  chat: vi.fn(async (request: { model: string; system?: string; user: string }) => {
    sent.push({ what: 'chat', body: JSON.stringify(request) });
    const usage = { inputTokens: 1, outputTokens: 1, costUsd: 0.0001 };
    return { model: request.model, usage, text: JSON.stringify(request.system?.startsWith('You suggest search words') ? { words: ['kestrel'] } : { posts: [] }) };
  }),
}));

let t: Awaited<ReturnType<typeof commentsApp>>;
beforeAll(async () => {
  t = await commentsApp(async () => {
    const { registerRuns } = await import('../../src/server/api/runs.js');
    const { registerQuestions } = await import('../../src/server/questions/routes.js');
    const { registerPrompts } = await import('../../src/server/api/prompts.js');
    const { registerScopeChecks } = await import('../../src/server/scopeCheck/routes.js');
    const { registerExport } = await import('../../src/server/export/routes.js');
    const { registerDeletion } = await import('../../src/server/api/deletion.js');
    const { registerComments } = await import('../../src/server/comments/routes.js');
    const { checkForRun } = await import('../../src/server/scopeCheck/attach.js');
    return appOf(registerRuns, registerQuestions(checkForRun), registerPrompts, registerScopeChecks, registerExport, registerDeletion, registerComments);
  });
});
afterAll(() => t.close());

const LANGUAGES = [
  'کامنت محرمانه درباره‌ی کشتی',
  'تعليق سري عن العبّارة',
  'Секретный комментарий про паром',
  'A secret comment about the kestrel and the ferry',
];
const commentText = (i: number) => `${LANGUAGES[i % 4]} COMMENTSECRET${i}`;

const POSTS = [
  'The ferry runs again from Monday.',
  'کشتی از دوشنبه دوباره کار می‌کند.',
  'Паром снова ходит с понедельника.',
  'العبّارة تعمل من جديد يوم الاثنين.',
  'The harbour wall was repaired last week.',
  'دیوار بندر هفته‌ی پیش تعمیر شد.',
  'A kestrel was seen over the old quay.',
  'Ferry tickets cost more this spring.',
];

async function selection(username = 'quay_notes', tgId = '9100') {
  return seedSelection(t.fake, [
    {
      username,
      tgId,
      posts: POSTS.map((text, i) => ({
        msgId: i + 1,
        text,
        kept: i % 2 === 0,
        // The first post's comments are so many that a question reads them in several groups.
        ...(i === 0
          ? { comments: 130, thread: { size: 130, comments: Array.from({ length: 130 }, (_, n) => ({ text: commentText(n) })) } }
          : i < 4
            ? { comments: 3, thread: { size: 3, comments: [0, 1, 2].map((n) => ({ text: commentText(200 + 10 * i + n) })) } }
            : { comments: 'none' as const }),
      })),
    },
  ]);
}

const QUESTION = { question: 'What changes for the ferry?', columns: [{ name: 'What', description: 'What changes', type: 'text', values: [] }], seed: 7 };

/** A check from nothing: what it says of the selection, and everything it sent. */
async function check(selectionId: string) {
  const db = await import('../../src/server/db.js');
  db.getDb().exec('DELETE FROM scope_check_posts; DELETE FROM scope_checks');
  sent.length = 0;
  const estimate = (await t.json<{ estimate: ScopeEstimate }>('POST', `/api/selections/${selectionId}/scope-checks/estimate`, QUESTION)).body.estimate;
  const started = await t.json<{ runId: string; checkId: string }>('POST', `/api/selections/${selectionId}/scope-checks`, QUESTION);
  expect(started.status, JSON.stringify(started.body)).toBe(202);
  const run = await t.ended(started.body.runId);
  expect(run.status, run.error).toBe('done');
  const view = (await t.json<{ check: ScopeCheckView }>('GET', `/api/scope-checks/${started.body.checkId}`)).body.check;
  return {
    estimate,
    asked: view.asked,
    notSampled: view.notSampled,
    measurement: view.measurement,
    // Requests of one check run side by side, so their order says nothing.
    sent: sent.map((s) => s.body).sort(),
  };
}

describe('a scope check of a selection whose posts have comments', () => {
  it('has the same groups, sizes, sample and requests as without them, and sends no word of a comment', async () => {
    const { selectionId } = await selection();
    (await import('../../src/server/secrets.js')).setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
    const without = await check(selectionId);
    const fetched = await t.fetchComments(selectionId);
    const db = await import('../../src/server/db.js');
    expect(Number(db.getDb().prepare('SELECT count(*) AS n FROM comments WHERE set_id = ?').get(fetched.setId)!.n)).toBeGreaterThan(100);
    const with_ = await check(selectionId);
    expect(with_).toEqual(without);
    // Not empty of requests: the search words', the second model's and Jev's, with the posts' own words.
    expect(without.sent.filter((body) => body.includes('"system"')).length).toBeGreaterThanOrEqual(2);
    expect(without.sent.join('\n')).toContain(POSTS[0]);
    expect(with_.sent.join('\n')).not.toContain('COMMENTSECRET');
    for (const words of LANGUAGES) expect(with_.sent.join('\n')).not.toContain(words);
    // A post with many comments is one post of the selection.
    expect(with_.measurement.selected.posts).toBe(4);
    expect(with_.measurement.leftOut.posts).toBe(4);
    expect(with_.asked).toBe(8);

    // Deleting the selection takes both, and says so; deleting the comment set leaves the check.
    const list = async (url: string) => (await t.json<{ list: { scopeChecks?: number; commentSets?: unknown[] }; token: string }>('GET', `${url}/deletion`)).body;
    expect((await list(`/api/comments/${fetched.setId}`)).list.scopeChecks).toBeUndefined();
    const all = await list(`/api/selections/${selectionId}`);
    expect(all.list).toMatchObject({ scopeChecks: 1, commentSets: [expect.anything()] });
    expect((await t.json('DELETE', `/api/selections/${selectionId}`, { token: all.token })).status).toBe(200);
    for (const table of ['scope_checks', 'scope_check_posts', 'comment_sets', 'comments'])
      expect(db.getDb().prepare(`SELECT count(*) AS n FROM ${table}`).get()!.n, table).toBe(0);
  });
});

const NONE_BY_ITSELF = 'This question is about the comments, and a check looks only at the posts, so none starts by itself.';
const ABOUT_ALL = 'This is about all posts of the selection, also where a question reads only those with comments.';

describe('the check that starts by itself beside a question with comments (#148)', () => {
  let selectionId: string;
  let setId: string;
  beforeAll(async () => {
    (await import('../../src/server/secrets.js')).setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
    ({ selectionId } = await selection('pier_notes', '9200'));
    ({ setId } = await t.fetchComments(selectionId));
    await t.json('POST', '/api/scope-check/settings', { automatic: true });
  });

  /** A question that reads the comments, once it and whatever started beside it have ended. */
  async function ask(body: object, onlyPosts = false) {
    const res = await t.json<{ runId: string; analysisId: string }>('POST', `/api/selections/${selectionId}/analyses`, { columns: [], ...body, comments: { set: setId, ...(onlyPosts ? { onlyPosts } : {}) } });
    expect(res.status, JSON.stringify(res.body)).toBe(202);
    await t.ended(res.body.runId);
    const linked = () => t.json<LinkedCheck>('GET', `/api/analyses/${res.body.analysisId}/scope-check`).then((r) => r.body);
    await vi.waitFor(async () => {
      const { why, check } = await linked();
      expect(why !== null || (check !== null && check.status !== 'running')).toBe(true);
    });
    return { analysisId: res.body.analysisId, linked: await linked() };
  }
  const note = async (analysisId: string) => unzip((await t.app.inject({ method: 'GET', url: `/api/analyses/${analysisId}/export` })).rawPayload)['method.md']!.replaceAll('\\', '');
  /** Jev and the second model are asked by checks only, never by a question's readers. */
  const ofChecks = () => sent.filter((s) => s.what === 'decide' || s.body.includes('a first filter was not sure about') || s.body.includes('You suggest search words'));

  it('reads the selection’s posts, one post once however many comments it has, and no word of a comment', async () => {
    sent.length = 0;
    const { linked, analysisId } = await ask({ question: 'What changes for the ferry?' }, true);
    expect(linked.check).toMatchObject({ status: 'done', measurement: { selected: { posts: 4 }, leftOut: { posts: 4 } } });
    expect(ofChecks().length).toBeGreaterThan(0);
    const all = ofChecks().map((s) => s.body).join('\n');
    expect(all).not.toContain('COMMENTSECRET');
    for (const words of LANGUAGES) expect(all).not.toContain(words);
    expect(await note(analysisId)).toContain(ABOUT_ALL);
  });

  it('isn’t started for a question that needs comments, supplied or a copy of the user’s own, and says why', async () => {
    const { prompts } = (await t.json<{ prompts: PromptEntry[] }>('GET', '/api/prompts')).body;
    const reaction = prompts.find((p) => p.id === 'reaction')!;
    const copy = await t.json<{ prompt: PromptEntry }>('POST', '/api/prompts', { name: 'My reactions', copyOf: 'reaction' });
    for (const id of ['reaction', copy.body.prompt.id]) {
      sent.length = 0;
      const { linked, analysisId } = await ask({ question: reaction.values.question, columns: reaction.values.columns, basedOn: { prompt: id } });
      expect(linked).toMatchObject({ known: true, check: null, why: NONE_BY_ITSELF });
      expect(ofChecks()).toEqual([]);
      expect(await note(analysisId)).toContain(NONE_BY_ITSELF);
    }
  });

  it('takes the check that the user started by hand for such a question', async () => {
    const { prompts } = (await t.json<{ prompts: PromptEntry[] }>('GET', '/api/prompts')).body;
    const { values } = prompts.find((p) => p.id === 'reaction')!;
    const hand = await t.json<{ runId: string; checkId: string }>('POST', `/api/selections/${selectionId}/scope-checks`, { question: values.question, columns: values.columns });
    expect(hand.status).toBe(202);
    await t.ended(hand.body.runId);
    const { linked } = await ask({ question: values.question, columns: values.columns, basedOn: { prompt: 'reaction' } });
    expect(linked.check).toMatchObject({ id: hand.body.checkId, status: 'done' });
  });

  it('goes with the selection, its comments and its questions', async () => {
    const { list: _, token } = (await t.json<{ list: object; token: string }>('GET', `/api/selections/${selectionId}/deletion`)).body;
    expect((await t.json('DELETE', `/api/selections/${selectionId}`, { token })).status).toBe(200);
    const db = await import('../../src/server/db.js');
    for (const table of ['scope_checks', 'checks_of_runs', 'comment_sets', 'analyses'])
      expect(db.getDb().prepare(`SELECT count(*) AS n FROM ${table}`).get()!.n, table).toBe(0);
  });
});
