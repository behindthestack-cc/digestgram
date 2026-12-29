import { afterEach, describe, expect, it, vi } from 'vitest';
import { asks, broken, call, llm, madeOf, refresh, settled } from './helpers/refreshApp.js';
import { analysis, ask, forget, goOn, jev, job, message, preview, readers, report, rows, telegram, walk, portProject } from './helpers/refreshWorld.js';
import { switchChatModels } from '../src/server/appSettings.js';
import { getDb } from '../src/server/sqlite.js';
import { appOf, noCheck } from './helpers/appOf.js';

asks(async () => {
  const { registerProjects } = await import('../src/server/api/projects.js');
  const { registerStartRun } = await import('../src/server/api/startRun.js');
  const { registerNewSelection } = await import('../src/server/api/newSelection.js');
  const { registerQuestions } = await import('../src/server/questions/routes.js');
  const { registerScopeChecks } = await import('../src/server/scopeCheck/routes.js');
  const { registerRefresh } = await import('../src/server/refresh/routes.js');
  return appOf(registerProjects, registerStartRun, registerNewSelection, registerQuestions(noCheck), registerScopeChecks, registerRefresh);
});

/** What a refresh says it costs, and that nothing dearer starts without a question (#161). */

const alpha = () => telegram.channels[0]!;
/** Twenty new posts in the seed, each unlike the others for the prefilter. */
const flood = () => {
  const places = ['Northern', 'Southern', 'Eastern', 'Western', 'Island'];
  const goods = ['timber', 'salt', 'grain', 'coal'];
  alpha().posts.push(...places.flatMap((p, i) => goods.map((g, k) => message(100 + i * 10 + k, `${p} traders unloaded ${g} today; the ${p} ${g} ${g}-${p} office counted it.`, 0.2))));
};
const checksOf = (selectionId: string) => rows('SELECT id, status FROM scope_checks WHERE selection_id = ?', selectionId);
const switchCheck = (automatic: boolean) => call('POST', '/api/scope-check/settings', { automatic });
afterEach(() => call('POST', '/api/scope-check/settings', { automatic: false, automaticDigest: null }));

describe('the price of a refresh', () => {
  it('has a line for each step with its time, and the sum is that of the lines', async () => {
    const w = await walk(await portProject(), 'digest');
    await job(`/api/selections/${w.selectionId}/selections`, { criteria: { coverage: ['the gate'] }, name: 'Gate' });
    await ask(w.selectionId);
    const { lines, total } = await preview(w.collectionId);
    expect(lines.map((l) => [l.kind, l.seconds !== null])).toEqual([['walk', true], ['digest', true], ['question', true], ['selection', true]]);
    for (const of of ['most', 'expected'] as const) {
      expect(lines.every((l) => l.cost[of] !== null)).toBe(true);
      expect(total[of]).toBeCloseTo(lines.reduce((n, l) => n + l.cost[of]!, 0), 12);
    }
    expect(total.seconds).toBe(lines.reduce((n, l) => n + l.seconds!, 0));
    expect(total.expected!).toBeLessThan(total.most!);
    // A run that walked and wrote its digest has one time, of which each line has its part.
    const { durationMs } = w.run.stats;
    expect(lines[0]!.seconds! + lines[1]!.seconds!).toBeLessThanOrEqual(Math.ceil(durationMs! / 1000) + 1);
  });

  it('expects, for results of the Claude subscription, the tokens that the dollars count on OpenRouter', async () => {
    const w = await walk(await portProject(), 'digest');
    await ask(w.selectionId);
    // A dollar a million tokens, both ways, so that a price is a count of tokens.
    const listed = await llm.listModels();
    const list = vi.mocked(llm.listModels);
    list.mockResolvedValue({ ...listed, chat: listed.chat.map((m) => ({ ...m, promptPrice: 1, completionPrice: 1 })) });
    const open = await preview(w.collectionId);
    // The same results, as ones that the subscription made.
    const haiku = 'claude-subscription/claude-haiku-5-5';
    const sonnet = 'claude-subscription/claude-sonnet-5-5';
    const set = (paths: Record<string, string>, kind: string) =>
      getDb().prepare(`UPDATE analyses SET snapshot = json_set(snapshot, ${Object.entries(paths).map(([p, m]) => `'$.models.${p}.recorded', '${m}'`).join(', ')}) WHERE kind = ?`).run(kind);
    set({ reader: haiku, reconciler: sonnet }, 'question');
    set({ reader: haiku, writer: sonnet, proofread: haiku }, 'digest');
    const claude = await preview(w.collectionId, { models: 'original' });
    list.mockResolvedValue(listed);
    const of = (p: typeof open, kind: string) => p.lines.find((l) => l.kind === kind)!.cost;
    expect(of(open, 'question').mostTokens).toBeUndefined();
    // The digest: the readers’, the writer’s and the proofreader’s. The question: the reader’s and those of its answer.
    for (const [kind, requests] of [['digest', 4], ['question', 4]] as const) {
      expect([of(claude, kind).most, of(claude, kind).expected]).toEqual([0, 0]);
      // Claude Code's own 600 tokens a request.
      expect(of(claude, kind).mostTokens).toBe(Math.round(of(open, kind).most! * 1e6) + 600 * requests);
      expect(of(claude, kind).expectedTokens).toBeLessThan(of(claude, kind).mostTokens!);
    }
    expect(claude.total.mostTokens).toBe(of(claude, 'digest').mostTokens! + of(claude, 'question').mostTokens!);
  });

  it('is that of all posts for the refresh of a refresh too, though that asked nothing', async () => {
    const w = await walk();
    const first = (await preview(w.collectionId)).lines[0]!.cost.most!;
    const view = await refresh(w.collectionId);
    expect(jev.texts.length).toBe(8);
    expect((await preview(madeOf(view, 'collection'))).lines[0]!.cost.most!).toBeCloseTo(first, 12);
  });

  it('is unknown where a model has no price, and then the step asks before it starts', async () => {
    const w = await walk();
    await ask(w.selectionId);
    const list = vi.mocked(llm.listModels);
    const now = list.getMockImplementation()!;
    list.mockImplementation(async (...args) => {
      const models = await now(...args);
      return { ...models, chat: models.chat.filter((m) => m.id !== 'test/reader') };
    });
    try {
      const plan = await preview(w.collectionId);
      expect(plan.lines.at(-1)!.cost.most).toBeNull();
      expect(plan.total.most).toBeNull();
      alpha().posts.push(message(9, report(9), 0.1));
      forget();
      const view = await refresh(w.collectionId);
      expect(view.state, JSON.stringify(view.steps)).toBe('asking');
      expect(view.steps.at(-1)!.price).toEqual({ shownUsd: null, nowUsd: null, nowHighUsd: null });
      expect(readers.texts).toEqual([]);
      expect((await goOn(view)).state).toBe('done');
      expect(readers.texts).toEqual([report(9)]);
    } finally {
      list.mockImplementation(now);
    }
  });

  it('is asked about where a step got dearer; no is no, and going on later asks again', async () => {
    const w = await walk();
    await ask(w.selectionId);
    flood();
    forget();
    const view = await refresh(w.collectionId);
    expect(view.state, JSON.stringify(view.steps)).toBe('asking');
    const { shownUsd, nowHighUsd } = view.steps.at(-1)!.price!;
    expect(nowHighUsd!).toBeGreaterThan(shownUsd!);

    expect((await call('POST', `/api/refreshes/${view.id}/cancel`)).status).toBe(202);
    const stopped = await settled(view.id);
    expect(stopped.state).toBe('stopped');
    expect(stopped.steps.at(-1)).toMatchObject({ state: 'cancelled', runId: null });
    expect(readers.texts).toEqual([]);

    const again = await goOn(stopped);
    expect(again.state).toBe('asking');
    const done = await goOn(again);
    expect(done.state, JSON.stringify(done.steps)).toBe('done');
    // What was taken over isn't read.
    expect(readers.texts.length).toBeGreaterThan(10);
    expect(readers.texts.filter((t) => t.startsWith('Report'))).toEqual([]);
  });

  it('is exact once the selection is there, where nothing is left to read', async () => {
    const w = await walk();
    await ask(w.selectionId);
    const [walkLine, question] = (await preview(w.collectionId)).lines;
    expect(walkLine!.kind).toBe('walk');
    const view = await refresh(w.collectionId);
    const { estimate } = await analysis(madeOf(view, 'analysis'));
    expect(estimate).toMatchObject({ posts: 0, requests: 0, reused: 8 });
    expect(estimate!.costHighUsd!).toBeLessThan(question!.cost.most!);
  });

  it('counts the scope checks that start beside a question and a digest, and each is made once', async () => {
    const w = await walk(await portProject(), 'digest');
    await ask(w.selectionId);
    const steps = async (choice: object = {}) => (await preview(w.collectionId, choice)).lines.filter((l) => ['question', 'digest'].includes(l.kind));
    const without = await steps();
    expect(without.map((l) => l.checkUsd)).toEqual([undefined, undefined]);
    expect((await switchCheck(true)).status).toBe(200);
    // A digest's check waits for its button (#151), so a refresh neither makes nor counts one ...
    expect((await steps()).map((l) => [l.kind, l.checkUsd])).toEqual([['digest', undefined], ['question', 0.03]]);
    // ... unless the user lets it start by itself.
    expect((await call('POST', '/api/scope-check/settings', { automaticDigest: true })).status).toBe(200);
    const withChecks = await steps();
    expect(withChecks.map((l) => l.checkUsd)).toEqual([0.03, 0.03]);
    withChecks.forEach((l, i) => expect(l.cost.most! - without[i]!.cost.most!).toBeCloseTo(0.03, 10));
    // On the Claude subscription Jev's part stays in dollars, and a digest's check, which doesn't ask Jev, costs none.
    switchChatModels(true);
    const onClaude = await steps({ models: 'original' });
    switchChatModels(false);
    expect(onClaude.map((l) => l.checkUsd)).toEqual([undefined, 0.03]);
    onClaude.forEach((l, i) => expect(l.cost.most! - without[i]!.cost.most!).toBeCloseTo([0, 0.03][i]!, 10));
    // Each check reads at least one post, in a request of its own.
    for (const { cost } of onClaude) expect(cost.expectedTokens).toBeGreaterThan(600 + 150);

    // The reconciler fails once, so that the question is gone on with.
    broken.at = 'reconciler';
    const stopped = await refresh(w.collectionId);
    expect(stopped.state, JSON.stringify(stopped.steps)).toBe('stopped');
    broken.at = null;
    const view = await goOn(stopped);
    expect(view.state, JSON.stringify(view.steps)).toBe('done');
    const made = madeOf(view, 'selection');
    await vi.waitFor(() => expect(checksOf(made).map((c) => c.status)).toEqual(['done', 'done']), { timeout: 5000 });
  });
});
