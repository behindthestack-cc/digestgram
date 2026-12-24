import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { commentsApp } from './helpers/commentsApp.js';
import { seedSelection } from './helpers/commentedSelection.js';

/** A selection that has both a question (#67) and comments (#69): what each does to the other. */

vi.mock('../src/server/llm.js', async (original) => ({
  ...(await original<object>()),
  listModels: vi.fn(async () => ({ chat: [], decisions: [] })),
  // A reader quotes the start of every post; the answer is one statement.
  chat: vi.fn(async ({ model, user }: { model: string; user: string }) => {
    const usage = { inputTokens: 1, outputTokens: 1, costUsd: 0 };
    const posts = (JSON.parse(user.split('\n\nYour previous')[0]!) as { posts?: { post: number; text: string }[] }).posts;
    const text = Array.isArray(posts)
      ? { findings: posts.map((p) => ({ post: p.post, quote: p.text, translation: p.text, values: {} })) }
      : { sections: [{ title: '', statements: [{ text: 'A.', findings: [] }] }] };
    return { model, usage, text: JSON.stringify(text) };
  }),
}));

let t: Awaited<ReturnType<typeof commentsApp>>;
beforeAll(async () => {
  t = await commentsApp();
  (await import('../src/server/secrets.js')).setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
});
afterAll(() => t.close());

let next = 0;
/** A selection with one question asked of it and one comment set fetched for it. */
async function both() {
  const n = ++next;
  const made = await seedSelection(t.fake, [
    { username: `mole${n}`, tgId: `${300 + n}`, posts: [{ msgId: 1, comments: 2, thread: { size: 2 } }, { msgId: 2, comments: 'none' }] },
  ]);
  const asked = await t.json('POST', `/api/selections/${made.selectionId}/analyses`, { question: 'Who speaks of the harbour?' });
  expect(asked.status, JSON.stringify(asked.body)).toBe(202);
  const run = await t.ended(asked.body.runId);
  expect(run.status, run.error).toBe('done');
  const fetched = await t.fetchComments(made.selectionId);
  return { ...made, analysisId: asked.body.analysisId as string, setId: fetched.setId, fetched };
}
const remove = async (url: string) => {
  const { body } = await t.json('GET', `${url}/deletion`);
  return { list: body.list, res: await t.json('DELETE', url, { token: body.token }) };
};

describe('a selection with a question and comments', () => {
  it('names both when it is deleted, and takes both', async () => {
    const one = await both();
    const { list, res } = await remove(`/api/selections/${one.selectionId}`);
    expect(list.analyses).toHaveLength(1);
    expect(list.commentSets).toEqual([{ id: one.setId, createdAt: expect.any(String), comments: 2 }]);
    expect(res.status).toBe(200);
    expect((await t.json('GET', `/api/analyses/${one.analysisId}`)).status).toBe(404);
    expect((await t.json('GET', `/api/comments/${one.setId}`)).status).toBe(404);
  });

  it('keeps the comments when the question is deleted, and the question when the comments are', async () => {
    const one = await both();
    const gone = await remove(`/api/analyses/${one.analysisId}`);
    expect(gone.list.commentSets).toBeUndefined();
    expect(gone.res.status).toBe(200);
    expect((await t.json('GET', `/api/comments/${one.setId}`)).status).toBe(200);
    const two = await both();
    expect((await remove(`/api/comments/${two.setId}`)).res.status).toBe(200);
    expect((await t.json('GET', `/api/analyses/${two.analysisId}`)).status).toBe(200);
  });

  it('says of each run what it made was deleted, and of no other', async () => {
    const one = await both();
    await remove(`/api/selections/${one.selectionId}`);
    const runs = (await t.json('GET', '/api/runs')).body.runs as { id: string; kind: string; deleted?: string[] }[];
    const of = (kind: string) => runs.find((r) => r.kind === kind)!;
    expect(of('question').deleted).toEqual(['selection']);
    expect(of('comments').deleted).toEqual(['selection', 'comment_set']);
  });

  it('can fetch comments for a selection chosen from its findings', async () => {
    const one = await both();
    const chosen = await t.json('POST', `/api/analyses/${one.analysisId}/selection`, { filter: '' });
    expect(chosen.status, JSON.stringify(chosen.body)).toBe(201);
    const again = await t.fetchComments(chosen.body.selectionId);
    expect(again.run.status).toBe('done');
    expect(again.set.comments).toBe(2);
  });
});
