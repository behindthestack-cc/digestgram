import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { AnalysisView, FindingView } from '../src/shared/questions.js';
import { commentsApp } from './helpers/commentsApp.js';
import { seedSelection } from './helpers/commentedSelection.js';
import { unzip } from './helpers/unzip.js';

/**
 * A day that doesn't fit (#150) in a finding from a comment: it is compared with what the comment
 * says and when the comment was written, and its post can only explain it.
 */

const sent = vi.hoisted(() => [] as string[]);

vi.mock('../src/server/llm.js', async (original) => ({
  ...(await original<object>()),
  listModels: vi.fn(async () => ({ chat: [], decisions: [] })),
  // A reader notes the first comment of every post, with the day that CLAIMED holds for it.
  chat: vi.fn(async (request: { model: string; user: string }) => {
    sent.push(request.user);
    const usage = { inputTokens: 1, outputTokens: 1, costUsd: 0 };
    const posts = (JSON.parse(request.user.split('\n\nYour previous')[0]!) as { posts?: { post: number; comments?: { comment: number; text: string }[] }[] }).posts;
    const text = Array.isArray(posts)
      ? {
          findings: posts.flatMap((p) => {
            const [c] = p.comments ?? [];
            return c ? [{ post: p.post, comment: c.comment, quote: c.text, translation: c.text, values: { When: CLAIMED.get(c.text) } }] : [];
          }),
        }
      : { sections: [{ title: '', statements: [{ text: 'A.', findings: [1] }] }] };
    return { model: request.model, usage, text: JSON.stringify(text) };
  }),
}));

let t: Awaited<ReturnType<typeof commentsApp>>;
beforeAll(async () => {
  t = await commentsApp();
});
afterAll(() => t.close());

/** The post, what a comment under it says, and the day the reader claims for it. */
const CASES = [
  // The comment names a day without a year, and the reader gave it a year of long ago.
  { post: 'The harbour wall broke.', comment: 'We saw the water come over on 5 October.', claimed: '2019-10-05 (5 October)' },
  // The same, but the post says which year the comment speaks of.
  { post: 'Looking back at the storm of 2018.', comment: 'It was 5 October, I remember it well.', claimed: '2018-10-05 (5 October)' },
  // Right.
  { post: 'The ferry runs again.', comment: 'It ran on 5 October already.', claimed: '2025-10-05 (5 October)' },
];
const CLAIMED = new Map(CASES.map((c) => [c.comment, c.claimed]));

describe('a day in a finding from a comment', () => {
  it('is marked by what the comment says, unless its post explains it, and kept out of the answer', async () => {
    const { selectionId } = await seedSelection(t.fake, [
      { username: 'pier_talk', tgId: '9200', posts: CASES.map((c, i) => ({ msgId: i + 1, text: c.post, comments: 1, thread: { size: 1, comments: [{ text: c.comment }] } })) },
    ]);
    const { setId } = await t.fetchComments(selectionId);
    (await import('../src/server/secrets.js')).setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
    const asked = await t.json<{ analysisId: string; runId: string }>('POST', `/api/selections/${selectionId}/analyses`, {
      question: 'When did the water come over?',
      columns: [{ name: 'When', description: 'the day', type: 'text', values: [] }],
      comments: { set: setId },
    });
    expect(asked.status, JSON.stringify(asked.body)).toBe(202);
    const run = await t.ended(asked.body.runId);
    expect(run.status, run.error).toBe('done');
    const { findings } = (await t.json<{ findings: FindingView[] }>('GET', `/api/analyses/${asked.body.analysisId}/findings`)).body;
    const marks = findings.sort((a, b) => a.postId! - b.postId!).map((f) => f.dayMarks?.[0]?.long ?? null);
    expect(marks).toEqual(['The day doesn’t fit the comment: it says 5 October without a year. Around the day of the comment that is 5 October 2025 or 5 October 2026.', null, null]);
    // The answer is asked without the marked day.
    const toWriter = sent.filter((user) => !user.includes('"comments"')).join('\n');
    expect(toWriter).toContain('2025-10-05');
    expect(toWriter).toContain('2018-10-05');
    expect(toWriter).not.toContain('2019-10-05');
    const files = unzip((await t.app.inject({ url: `/api/analyses/${asked.body.analysisId}/export` })).rawPayload);
    expect(files['findings.csv']!.split('\r\n')[0]).toContain('day doesn’t fit the post or comment');
    expect(files['method.md']).toContain('Marked: a day doesn’t fit the post or comment');

    // A trial marks the same days.
    const tried = await t.json<{ trialId: string; runId: string }>('POST', `/api/selections/${selectionId}/trials`, {
      question: 'When did the water come over?',
      columns: [{ name: 'When', description: 'the day', type: 'text', values: [] }],
      comments: { set: setId },
      draw: 1,
    });
    expect(tried.status, JSON.stringify(tried.body)).toBe(202);
    expect((await t.ended(tried.body.runId)).status).toBe('done');
    const { trial } = (await t.json<{ trial: { findings: FindingView[] } }>('GET', `/api/trials/${tried.body.trialId}`)).body;
    expect(trial.findings.map((f) => f.dayMarks?.[0]?.short).filter(Boolean)).toEqual(['nearest to the comment is 5 Oct 2025']);
  });
});
