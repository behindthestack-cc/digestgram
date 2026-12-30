import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { asked, asks, broken, call, db, llm, madeOf, post as aPost, refresh, seen, settled, standingFor, walked, world } from './helpers/refreshApp.js';
import { setWorld, waitForRun } from './fixtures/bubble.js';
import { claudeStandIn } from './helpers/claudeStandIn.js';
import { appOf, noCheck } from './helpers/appOf.js';
import { switchChatModels } from '../src/server/appSettings.js';
import { getConfig } from '../src/server/config.js';
import { madeFromOfDigest } from '../src/server/db/analyses.js';
import { setSecret } from '../src/server/secrets.js';
import { recorded, type DigestSnapshot } from '../src/server/snapshot.js';
import { valueOf } from '../src/shared/snapshotValue.js';
import { CLAUDE_PROBLEMS } from '../src/shared/claudeWords.js';
import type { RefreshPreview } from '../src/shared/refresh.js';

/** A refresh of results that another model source made (#182): with today's models or with the recorded ones. */

asks(async () => {
  const { registerProjects } = await import('../src/server/api/projects.js');
  const { registerStartRun } = await import('../src/server/api/startRun.js');
  const { registerQuestions } = await import('../src/server/questions/routes.js');
  const { registerFindings } = await import('../src/server/questions/findingRoutes.js');
  const { registerAnalyses } = await import('../src/server/analyses/routes.js');
  const { registerRefresh } = await import('../src/server/refresh/routes.js');
  return appOf(registerProjects, registerStartRun, registerQuestions(noCheck), registerFindings, registerAnalyses, registerRefresh);
});

/** The requests to a model, as the id each was made with. */
let models: string[] = [];
let claude: ReturnType<typeof claudeStandIn>;

beforeAll(() => {
  const chat = vi.mocked(llm.chat).getMockImplementation()!;
  vi.mocked(llm.chat).mockImplementation(async (opts) => {
    models.push(opts.model);
    return chat({ ...opts, model: standingFor(opts) });
  });
});

beforeEach(() => {
  claude = claudeStandIn();
  claude.play({});
});
afterEach(() => {
  claude.remove();
  db.setSetting('usage:reached', null);
  setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
  switchChatModels(false);
});

const NEW = 'The harbour master says the new crane arrives in May and will lift twice as much.';
const onClaudeIds = (ids = models) => ids.filter((m) => m.startsWith('claude-subscription/'));

async function digest(selectionId: string) {
  const written = await call<{ runId: string }>('POST', `/api/selections/${selectionId}/digests`);
  expect(written.status, JSON.stringify(written.body)).toBe(202);
  return (await waitForRun(db, written.body.runId)).analysisId!;
}

/** One new post for the refresh, and nothing asked so far. */
function newPost() {
  const next = world();
  next.posts.beta = [aPost(NEW)];
  setWorld(next);
  models = [];
  seen.readers = [];
}

/** A question and a digest made on the given source, then the switch turned the other way, and one new post. */
async function madeOn(onClaude: boolean) {
  switchChatModels(onClaude);
  const { collectionId, selectionId } = await walked();
  await asked(selectionId);
  const digestId = await digest(selectionId);
  switchChatModels(!onClaude);
  newPost();
  return { collectionId, selectionId, digestId };
}

/** A digest's snapshot as releases before 0.6.0 stored it: a filter model in the place of the readers. */
function beforeReaders({ models: { writer, proofread, jev }, limits, ...now }: DigestSnapshot) {
  const { projectName, topicStatement, coverage, filterRules, criteriaFromProject, sections, sourceNote, language, reasoningEffort, window, proofreading, wording } = now;
  const { writerMaxInputChars, mechanicalGistChars, writerMaxChannels, writerMaxTokens, temperature, sectionIds } = limits;
  const n = recorded(1000);
  const ofFilter = { filterStage: recorded('auto'), autoSkipFilterMaxChars: n, filterInputCap: n, filterBatchPosts: n, filterPostChars: n, filterTemperature: n, postOverheadChars: n, maxItemsForWriter: n, writerPostChars: n };
  return {
    version: 2,
    projectName, topicStatement, coverage, filterRules, criteriaFromProject, sections, sourceNote, language, reasoningEffort, window, proofreading, wording,
    models: { writer, filter: recorded('test/filter'), proofread, jev },
    limits: { ...ofFilter, writerMaxInputChars, mechanicalGistChars, writerMaxChannels, writerMaxTokens, temperature, sectionIds },
  };
}

const preview = async (collectionId: string, choice: object = {}) => {
  const res = await call<RefreshPreview>('POST', `/api/collections/${collectionId}/refresh/preview`, choice);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body;
};

describe.each([
  ['OpenRouter', false, 'claude'],
  ['the Claude subscription', true, 'openrouter'],
] as const)('a refresh of results made on %s, with the switch the other way', (_name, onClaude, current) => {
  it('offers both sources with their amounts, and takes today’s unless told otherwise', async () => {
    const { collectionId } = await madeOn(onClaude);
    const plain = await preview(collectionId);
    const original = await preview(collectionId, { models: 'original' });
    // What is expected goes by the time since the old reading, which passes between two requests.
    const upper = ({ most, mostTokens }: RefreshPreview['total']) => ({ most, mostTokens });
    expect(plain.source).toBe(current);
    expect(upper(plain.total)).toEqual(upper(plain.sources!.current.total as RefreshPreview['total']));
    expect(upper(original.total)).toEqual(upper(plain.sources!.original.total as RefreshPreview['total']));
    expect(plain.sources!.original.models.join()).not.toContain('claude-subscription/');
    // Dollars where OpenRouter is asked, tokens where the subscription is.
    const [dollars, tokens] = onClaude ? [plain.sources!.current.total, plain.sources!.original.total] : [plain.sources!.original.total, plain.sources!.current.total];
    expect(dollars.mostTokens).toBeUndefined();
    expect(tokens.mostTokens).toBeGreaterThan(0);
    expect(plain.sources!.original.why).toBeNull();

    const view = await refresh(collectionId);
    expect(view.state, JSON.stringify(view.steps)).toBe('done');
    expect(onClaudeIds()).toEqual(onClaude ? [] : models);
    // Every post, the two that stayed too.
    expect(seen.readers.flat()).toHaveLength(3);
    // The temperature that the subscription never took is today's, not said to be assumed.
    expect(plain.assumed.map((a) => a.what).filter((what) => what.includes('temperature'))).toEqual([]);
    const snapshot = madeFromOfDigest(madeOf(view, 'digest') as string)!.snapshot!;
    expect(valueOf(snapshot.limits.temperature)).toBe(onClaude ? getConfig().llm.temperature : undefined);
  });

  it('with the original models asks only about the new post', async () => {
    const { collectionId } = await madeOn(onClaude);
    const view = await refresh(collectionId, { models: 'original' });
    expect(view.state, JSON.stringify(view.steps)).toBe('done');
    expect(onClaudeIds()).toEqual(onClaude ? models : []);
    expect(seen.readers).toEqual([[NEW]]);
  });
});

describe('the choice of a refresh', () => {
  it('expects another reader to read every post again, not only the new ones', async () => {
    const { collectionId } = await madeOn(true);
    // With an answer that costs nothing, what is expected is the reading alone.
    const list = vi.mocked(llm.listModels);
    const listed = await llm.listModels();
    list.mockResolvedValue({ ...listed, chat: listed.chat.map((m) => (m.id === 'test/reconciler' ? { ...m, promptPrice: 1e-12, completionPrice: 1e-12 } : m)) });
    const { lines, sources } = await preview(collectionId);
    list.mockResolvedValue(listed);
    expect(sources!.current.otherReader).toBe(true);
    // Were the findings of the posts that stayed taken over, only the new ones would be expected: next to none.
    const { cost } = lines.find((l) => l.kind === 'question')!;
    expect(cost.expected!).toBeGreaterThan(cost.most! / 10);
  });

  it('is not offered where the results are of today’s source', async () => {
    const { collectionId } = await madeOn(false);
    switchChatModels(false);
    expect((await preview(collectionId)).sources).toBeUndefined();
  });

  it.each([
    ['today’s models', 'reader', {}, false],
    ['the original models', 'reader', { models: 'original' }, true],
    ['today’s models', 'reconciler', {}, false],
    ['the original models', 'reconciler', { models: 'original' }, true],
  ] as const)('keeps %s after a stop at the %s, a flip of the switch and a “Go on”', async (_name, stopsAt, choice, originalOnClaude) => {
    const { collectionId } = await madeOn(true);
    broken.during = (what) => {
      if (what === stopsAt) throw Object.assign(new Error('refused'), { stopsAll: true });
    };
    const stopped = await refresh(collectionId, choice);
    broken.during = null;
    expect(stopped.state).toBe('stopped');
    switchChatModels(!originalOnClaude);
    models = [];
    await call('POST', `/api/refreshes/${stopped.id}/go-on`, {});
    const done = await settled(stopped.id);
    expect(done.state, JSON.stringify(done.steps)).toBe('done');
    expect(models.length).toBeGreaterThan(0);
    expect(onClaudeIds()).toEqual(originalOnClaude ? models : []);
  });

  it('replaces the models of the results of the other source only, and counts no result that isn’t ticked', async () => {
    const { collectionId, selectionId } = await walked();
    const open = await asked(selectionId);
    switchChatModels(true);
    const claudes = await asked(selectionId, { question: 'Who speaks of the pier?' });
    newPost();
    expect((await preview(collectionId)).sources!.original.models).toEqual(['test/reader', 'test/reconciler', 'Claude Haiku 5.5 on your Claude subscription', 'Claude Sonnet 5.5 on your Claude subscription']);
    expect((await preview(collectionId, { ticked: [claudes] })).sources).toBeUndefined();
    expect((await preview(collectionId, { ticked: [open] })).sources!.original.models).toEqual(['test/reader', 'test/reconciler']);

    await refresh(collectionId);
    expect(onClaudeIds()).toEqual(models);
    // The question of OpenRouter reads all three posts, that of the subscription only the new one.
    expect(seen.readers.map((texts) => texts.length).sort()).toEqual([1, 3]);
    models = [];
    seen.readers = [];
    await refresh(collectionId, { models: 'original' });
    expect(new Set(models)).toEqual(new Set(['test/reader', 'test/reconciler', 'claude-subscription/claude-haiku-5-5', 'claude-subscription/claude-sonnet-5-5']));
    expect(seen.readers).toEqual([[NEW], [NEW]]);
  });

  it.each([
    ['OpenRouter', 'OpenRouter', false, false],
    ['OpenRouter', 'the subscription', false, true],
    ['the subscription', 'OpenRouter', true, false],
    ['the subscription', 'the subscription', true, true],
  ] as const)('of a question read on %s and answered on the other source, with the switch on %s, reads all again only with another reader', async (_read, _now, readOnClaude, nowOnClaude) => {
    switchChatModels(readOnClaude);
    const { collectionId, selectionId } = await walked();
    const first = await asked(selectionId);
    switchChatModels(!readOnClaude);
    const again = await call<{ runId: string }>('POST', `/api/analyses/${first}/rewrite`);
    const rewritten = (await waitForRun(db, again.body.runId)).analysisId!;
    switchChatModels(nowOnClaude);
    newPost();

    const ticked = [rewritten];
    expect((await preview(collectionId, { ticked })).sources!.current.otherReader).toBe(readOnClaude !== nowOnClaude);
    await refresh(collectionId, { ticked });
    expect(onClaudeIds()).toEqual(nowOnClaude ? models : []);
    expect(seen.readers.flat()).toHaveLength(readOnClaude === nowOnClaude ? 1 : 3);
    models = [];
    seen.readers = [];
    await refresh(collectionId, { ticked, models: 'original' });
    const [reader, ...answer] = models;
    expect(seen.readers).toEqual([[NEW]]);
    expect(onClaudeIds([reader!])).toHaveLength(readOnClaude ? 1 : 0);
    expect(onClaudeIds(answer)).toEqual(readOnClaude ? [] : answer);
  });

  it('has the original of a digest that recorded no reader, from before 0.6.0, read on OpenRouter', async () => {
    const { collectionId, digestId } = await madeOn(false);
    db.getDb().prepare('UPDATE analyses SET snapshot = ? WHERE id = ?').run(JSON.stringify(beforeReaders(db.analysisSnapshot(digestId) as DigestSnapshot)), digestId);
    const view = await refresh(collectionId, { ticked: [digestId], models: 'original' });
    expect(view.state, JSON.stringify(view.steps)).toBe('done');
    expect(models.length).toBeGreaterThan(0);
    expect(onClaudeIds()).toEqual([]);
  });

  it('has the original of a digest that recorded no proofreader proofread at its writer’s source', async () => {
    const { collectionId, digestId } = await madeOn(false);
    const snapshot = db.analysisSnapshot(digestId) as DigestSnapshot;
    snapshot.models.proofread = { origin: 'unknown' };
    db.getDb().prepare('UPDATE analyses SET snapshot = ? WHERE id = ?').run(JSON.stringify(snapshot), digestId);
    const view = await refresh(collectionId, { ticked: [digestId], models: 'original' });
    expect(view.state, JSON.stringify(view.steps)).toBe('done');
    expect(models).toContain('test/filter');
    expect(onClaudeIds()).toEqual([]);
  });

  it.each([
    ['nobody is logged in', true, () => claude.play({ auth: 'logged out' }), CLAUDE_PROBLEMS['not-logged-in']],
    ['the usage stop is reached', true, () => db.setSetting('usage:reached', JSON.stringify({ resetsAt: 1900000000 })), '2030-03-17 17:46 UTC'],
    ['OpenRouter has no key', false, () => setSecret('llm.apiKey', null), 'No OpenRouter key is set'],
  ])('shows the original as not to be had while %s, and doesn’t start with it', async (_name, onClaude, breaks, why) => {
    const { collectionId } = await madeOn(onClaude);
    breaks();
    const shown = await preview(collectionId);
    expect(shown.sources!.original.why).toContain(why);
    expect(shown.blocked).toBeNull();
    const started = await call('POST', `/api/collections/${collectionId}/refresh`, { models: 'original' });
    expect(started.status).toBe(400);
    expect(started.body.error).toContain(why);
    expect(models).toEqual([]);
  });

  it('says before the start that the usage stop will hold back the questions and digests, and until when', async () => {
    const { collectionId } = await madeOn(false);
    expect((await preview(collectionId)).held).toBeUndefined();
    db.setSetting('usage:reached', JSON.stringify({ resetsAt: 1900000000 }));
    const shown = await preview(collectionId);
    expect(shown.held).toContain('Claude Haiku 5.5 can’t be asked until 2030-03-17 17:46 UTC');
    expect(shown.blocked).toBeNull();
    // Neither the walk with its selection nor OpenRouter is held back.
    expect((await preview(collectionId, { ticked: [] })).held).toBeUndefined();
    expect((await preview(collectionId, { models: 'original' })).held).toBeUndefined();

    const view = await refresh(collectionId);
    expect(view.state).toBe('stopped');
    const at = view.steps.findIndex((s) => s.state === 'failed');
    expect(view.steps[at]!.kind).toMatch(/question|digest/);
    expect(view.steps[at]!.error).toContain('2030-03-17 17:46 UTC');
    expect(view.steps.slice(0, at).map((s) => [s.kind, s.state])).toEqual([['walk', 'done'], ['selection', 'done']]);
    expect(models).toEqual([]);

    switchChatModels(false);
    expect((await preview(collectionId)).held).toBeUndefined();
  });

  it('is not started at the amounts of one source when the switch was flipped to the other', async () => {
    const { collectionId } = await madeOn(false);
    const { source } = await preview(collectionId);
    switchChatModels(false);
    const start = (body: object) => call('POST', `/api/collections/${collectionId}/refresh`, body);
    const refused = await start({ source });
    expect(refused.status).toBe(409);
    expect(refused.body.error).toContain('The switch for the chat models was changed');
    expect((await start({ source: (await preview(collectionId)).source })).status).toBe(202);
  });
});
