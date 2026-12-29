import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { asked, asks, broken, call, db, llm, madeOf, post as aPost, refresh, seen, settled, standingFor, walked, world } from './helpers/refreshApp.js';
import { setWorld, waitForRun } from './fixtures/bubble.js';
import { claudeStandIn } from './helpers/claudeStandIn.js';
import { appOf, noCheck } from './helpers/appOf.js';
import { switchChatModels } from '../src/server/appSettings.js';
import { getConfig } from '../src/server/config.js';
import { madeFromOfDigest } from '../src/server/db/analyses.js';
import { valueOf } from '../src/shared/snapshotValue.js';
import { CLAUDE_PROBLEMS } from '../src/shared/claudeWords.js';
import type { RefreshPreview } from '../src/shared/refresh.js';

/** A refresh of results that another model source made (#182): with today's models or with the recorded ones. */

asks(async () => {
  const { registerProjects } = await import('../src/server/api/projects.js');
  const { registerStartRun } = await import('../src/server/api/startRun.js');
  const { registerQuestions } = await import('../src/server/questions/routes.js');
  const { registerAnalyses } = await import('../src/server/analyses/routes.js');
  const { registerRefresh } = await import('../src/server/refresh/routes.js');
  return appOf(registerProjects, registerStartRun, registerQuestions(noCheck), registerAnalyses, registerRefresh);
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
  switchChatModels(false);
});

const NEW = 'The harbour master says the new crane arrives in May and will lift twice as much.';
const onClaudeIds = (ids = models) => ids.filter((m) => m.startsWith('claude-subscription/'));

/** A question and a digest made on the given source, then the switch turned the other way, and one new post. */
async function madeOn(onClaude: boolean) {
  switchChatModels(onClaude);
  const { collectionId, selectionId } = await walked();
  await asked(selectionId);
  const written = await call<{ runId: string }>('POST', `/api/selections/${selectionId}/digests`);
  expect(written.status, JSON.stringify(written.body)).toBe(202);
  await waitForRun(db, written.body.runId);
  switchChatModels(!onClaude);
  const next = world();
  next.posts.beta = [aPost(NEW)];
  setWorld(next);
  models = [];
  seen.readers = [];
  return { collectionId, selectionId };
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
    expect(plain.sources!.current.source).toBe(current);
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
    ['today’s models', {}, false],
    ['the original models', { models: 'original' }, true],
  ] as const)('keeps %s after a flip of the switch and a “Go on”', async (_name, choice, originalOnClaude) => {
    const { collectionId } = await madeOn(true);
    let first = true;
    broken.during = (what) => {
      if (what === 'reader' && first) {
        first = false;
        throw Object.assign(new Error('refused'), { stopsAll: true });
      }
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

  it.each([
    ['nobody is logged in', () => claude.play({ auth: 'logged out' }), CLAUDE_PROBLEMS['not-logged-in']],
    ['the usage stop is reached', () => db.setSetting('usage:reached', JSON.stringify({ resetsAt: 1900000000 })), '2030-03-17 17:46 UTC'],
  ])('shows the original as not to be had while %s, and doesn’t start with it', async (_name, breaks, why) => {
    const { collectionId } = await madeOn(true);
    breaks();
    const shown = await preview(collectionId);
    expect(shown.sources!.original.why).toContain(why);
    expect(shown.blocked).toBeNull();
    const started = await call('POST', `/api/collections/${collectionId}/refresh`, { models: 'original' });
    expect(started.status).toBe(400);
    expect(started.body.error).toContain(why);
    expect(models).toEqual([]);
  });
});
