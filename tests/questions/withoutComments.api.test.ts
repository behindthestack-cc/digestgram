import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { commentsApp } from '../helpers/commentsApp.js';
import { seedSelection } from '../helpers/commentedSelection.js';
import { appOf, noCheck } from '../helpers/appOf.js';

/**
 * A question that reads no comments stays as it was before comments could be read (#125): request for
 * request, snapshot for snapshot, number for number. The selection here has a comment set, which the
 * question doesn't choose. The checksums were taken from the code before #125.
 */

const sent = vi.hoisted(() => [] as unknown[]);

vi.mock('../../src/server/llm.js', async (original) => ({
  ...(await original<object>()),
  listModels: vi.fn(async () => ({ chat: [], decisions: [] })),
  chat: vi.fn(async (request: { model: string; system?: string; user: string }) => {
    const { model, system, user } = request;
    sent.push({ model, system, user });
    const body = JSON.parse(user.split('\n\nYour previous')[0]!) as {
      posts?: { post: number; text: string }[];
      findings?: { finding: number }[];
      groups?: { group: number }[];
      sets?: { set: number; findings: { finding: number }[] }[];
    };
    const answer = Array.isArray(body.posts)
      ? { findings: body.posts.map((p) => ({ post: p.post, quote: p.text.slice(0, 30), translation: `T ${p.text.slice(0, 12)}`, values: { who: 'harbour' } })) }
      : body.sets
        ? { sets: body.sets.map((s) => ({ set: s.set, same: s.findings.slice(1).map((f) => f.finding) })) }
        : system!.includes('"groups"')
          ? { groups: [(body.findings?.map((f) => f.finding) ?? body.groups!.map((g) => g.group)).slice(0, 2)] }
          : { sections: [{ title: 'T', statements: [{ text: 'A.', findings: [1] }] }] };
    return { model, usage: { inputTokens: 100, outputTokens: 50, costUsd: 0.001 }, text: JSON.stringify(answer) };
  }),
}));

let t: Awaited<ReturnType<typeof commentsApp>>;
let selectionId: string;
beforeAll(async () => {
  t = await commentsApp(async () => {
    const { registerRuns } = await import('../../src/server/api/runs.js');
    const { registerQuestions } = await import('../../src/server/questions/routes.js');
    const { registerQuestionForm } = await import('../../src/server/questions/formRoutes.js');
    const { registerComments } = await import('../../src/server/comments/routes.js');
    return appOf(registerRuns, registerQuestions(noCheck), registerQuestionForm, registerComments);
  }, { llm: { maxConcurrency: 1 } });
  const posts = Array.from({ length: 24 }, (_, i) => ({
    msgId: i + 1,
    comments: 3,
    thread: { size: 3 },
    text: `Post ${i} about the harbour: ${'the pier is closed and the boats wait '.repeat(1 + (i % 4))}`,
  }));
  ({ selectionId } = await seedSelection(t.fake, [
    { username: 'gull', tgId: '501', posts: posts.slice(0, 12) },
    { username: 'tern', tgId: '502', posts: posts.slice(12) },
  ]));
  await t.fetchComments(selectionId);
  // Only now: with a key, the fetch has its comments judged at OpenRouter.
  (await import('../../src/server/secrets.js')).setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
});
afterAll(async () => {
  await t.close();
});

const sum = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

describe('a question without comments', () => {
  it('is estimated, asked, stored and counted as before', async () => {
    const question = { question: 'What is closed?', columns: [{ name: 'who', type: 'text', description: 'who' }], partChars: 900 };
    const { body: estimated } = await t.json('POST', `/api/selections/${selectionId}/question-estimate`, question);
    sent.length = 0;
    const asked = await t.json('POST', `/api/selections/${selectionId}/analyses`, question);
    expect(asked.status, JSON.stringify(asked.body)).toBe(202);
    const run = await t.ended(asked.body.runId);
    expect(run.status, run.error).toBe('done');
    const db = await import('../../src/server/db.js');
    const id = asked.body.analysisId as string;
    const snapshot = db.getDb().prepare('SELECT snapshot FROM analyses WHERE id = ?').get(id) as { snapshot: string };
    const { analysis } = (await t.json('GET', `/api/analyses/${id}`)).body;
    const { findings } = (await t.json('GET', `/api/analyses/${id}/findings`)).body;
    const numbers = {
      estimate: estimated.estimate,
      posts: [analysis.posts, analysis.postsRead, analysis.findings, analysis.postsWithFindings],
      parts: analysis.parts,
      reading: run.stats.reading,
      groups: analysis.answer.groups,
      findings: findings.map((f: Record<string, unknown>) => ({ ...f, id: 0, postId: 0 })),
    };
    expect({ requests: sent.length, sent: sum(sent), snapshot: sum(snapshot.snapshot), numbers: sum(numbers) }).toEqual({
      requests: 9,
      sent: '3c522f32fc3c34464cb398c49f758d11a73bda984b1c86b3e094af7c1829e47a',
      snapshot: '8db91f684f6a3e58b2c3e0de8fd3165aade5e95f030670c5474b5cb107fca8ca',
      numbers: '6d7262edef730938fd2249a564ffeea90f01a18e2c66adf168716b10fd419961',
    });
  });
});
