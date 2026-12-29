import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { commentsApp } from './helpers/commentsApp.js';
import { seedSelection } from './helpers/commentedSelection.js';
import { claudeStandIn } from './helpers/claudeStandIn.js';
import { appOf } from './helpers/appOf.js';

/** Whole jobs through the real gateway (#176): `fetch` answers for OpenRouter, and the stand-in for Claude Code. */

/** One answer that every chat role can read: each takes the fields it knows. */
const ANSWER = JSON.stringify({
  findings: [1, 2, 3].map((post) => ({ post, quote: 'about the harbour', translation: 'T', values: {} })),
  items: [1, 2, 3].map((post) => ({ post, gist: 'The harbour.', topic: 'harbour', importance: 4 })),
  words: ['harbour'],
  groups: [],
  ...Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`p${i}`, true])),
  title: 'The harbour',
  summary: 'What was said about the harbour.',
  sections: [{ id: 'a', heading: 'A', blocks: [{ type: 'paragraph', text: 'The harbour.' }], title: 'A', statements: [{ text: 'The harbour.', findings: [1] }] }],
});

/** What was sent to OpenRouter apart from looking at its lists: the system prompt of a chat request, or “Jev”. */
let sent: string[] = [];
const claude = claudeStandIn();
let t: Awaited<ReturnType<typeof commentsApp>>;
let flip: (toClaude: boolean) => void;
/** OpenRouter refuses to write an answer from findings. */
let writingRefused = false;

beforeAll(async () => {
  t = await commentsApp(async () => {
    const { registerRuns } = await import('../src/server/api/runs.js');
    const { registerAnalyses } = await import('../src/server/analyses/routes.js');
    const { registerQuestions } = await import('../src/server/questions/routes.js');
    const { checkForRun } = await import('../src/server/scopeCheck/attach.js');
    return appOf(registerRuns, registerAnalyses, registerQuestions(checkForRun));
  }, { scopeCheck: { automatic: true } });
  (await import('../src/server/secrets.js')).setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
  flip = (await import('../src/server/appSettings.js')).switchChatModels;
  vi.stubGlobal('fetch', async (url: string | URL, init?: RequestInit) => {
    const reply = (body: unknown) => new Response(JSON.stringify(body));
    if (init?.method !== 'POST') return reply({ data: String(url).includes('decisions') ? [{ id: 'typesafe/jev-1.16', name: 'Jev', pricing: { prompt: '0.00000002', completion: '0' } }] : [] });
    const body = JSON.parse(String(init.body)) as { model: string; questions?: Record<string, unknown>; messages: { content: string }[] };
    sent.push(body.questions ? 'Jev' : body.messages[0]!.content);
    // Unsure about every post, so that the second model reads them.
    if (writingRefused && body.messages[1]!.content.includes('"findings"')) return new Response('{"error":{"message":"refused"}}', { status: 402 });
    if (body.questions) return reply({ model: body.model, answers: Object.fromEntries(Object.keys(body.questions).map((q) => [q, { type: 'noul', noul: 0.5 }])), usage: { input_tokens: 10, output_tokens: 0, cost: 0.0001 } });
    return reply({ model: body.model, choices: [{ message: { content: ANSWER }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 10, cost: 0.0001 } });
  });
});
afterAll(async () => {
  vi.unstubAllGlobals();
  claude.remove();
  await t.close();
});

let channels = 0;
/** A question with the check beside it, and a digest: what OpenRouter and Claude Code were asked meanwhile. */
async function questionAndDigest(onClaude: boolean) {
  flip(onClaude);
  const tgId = String(++channels);
  const posts = [1, 2, 3, 4, 5, 6].map((msgId) => ({ msgId, kept: msgId < 4, text: `Post ${msgId} is about the harbour.` }));
  const { selectionId } = await seedSelection(t.fake, [{ username: `gull${tgId}`, tgId, posts }]);
  sent = [];
  claude.play({ answers: [{ fixture: 'haiku', text: ANSWER }] });
  for (const [route, body] of [['analyses', { question: 'What is said about the harbour?', columns: [] }], ['digests', {}]] as const) {
    const started = await t.json('POST', `/api/selections/${selectionId}/${route}`, body);
    expect(started.status, JSON.stringify(started.body)).toBe(202);
    const run = await t.ended(started.body.runId);
    expect(run.status, run.error).toBe('done');
  }
  const { getDb, listRuns } = await import('../src/server/db.js');
  await vi.waitFor(() => {
    expect(getDb().prepare('SELECT 1 FROM checks_of_runs WHERE check_id IS NULL AND why IS NULL').get()).toBeUndefined();
    expect(listRuns().filter((r) => r.status === 'running')).toEqual([]);
  }, { timeout: 20_000 });
  return { openRouter: [...sent], started: claude.calls().length, claudeCode: claude.asked().map((c) => c.system) };
}

describe('a question with its check and a digest, through the real gateway', () => {
  it('ask OpenRouter for all with the switch off, and only for Jev with it on, where Claude Code gets the same requests', async () => {
    const off = await questionAndDigest(false);
    expect(off.started).toBe(0);
    const roles = new Set(off.openRouter.filter((system) => system !== 'Jev'));
    // The reader and the reconciler, the check's search words and second model, and the digest's three.
    expect(roles.size).toBeGreaterThanOrEqual(7);

    const on = await questionAndDigest(true);
    expect(new Set(on.openRouter)).toEqual(new Set(['Jev']));
    expect(new Set(on.claudeCode)).toEqual(roles);
  });
});

describe('an analysis with runs of both model sources', () => {
  it('says both: what the reading cost in dollars, and the tokens of the answer written after the switch', async () => {
    flip(false);
    const posts = [1, 2, 3].map((msgId) => ({ msgId, text: `Post ${msgId} is about the harbour.` }));
    const { selectionId } = await seedSelection(t.fake, [{ username: 'tern', tgId: '900', posts }]);
    writingRefused = true;
    const started = await t.json('POST', `/api/selections/${selectionId}/analyses`, { question: 'What is said about the harbour?', columns: [] });
    await t.ended(started.body.runId);
    writingRefused = false;
    const before = (await t.json('GET', `/api/analyses/${started.body.analysisId}`)).body.analysis;
    expect(before).toMatchObject({ answer: null });
    expect(before.subscriptionTokens).toBeUndefined();

    flip(true);
    claude.play({ answers: [{ fixture: 'haiku', text: ANSWER }] });
    const writing = await t.json('POST', `/api/analyses/${before.id}/answer`);
    expect(writing.status, JSON.stringify(writing.body)).toBe(202);
    await t.ended(writing.body.runId);
    const after = (await t.json('GET', `/api/analyses/${before.id}`)).body.analysis;
    expect(after.costUsd).toBe(before.costUsd);
    expect(after.costUsd).toBeGreaterThan(0);
    expect(after.subscriptionTokens).toBeGreaterThan(0);
  });
});
