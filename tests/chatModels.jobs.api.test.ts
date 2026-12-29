import { beforeAll, describe, expect, it, vi } from 'vitest';
import { unzip } from './helpers/unzip.js';
import { app, asked, asks, broken, call, db, llm, refresh, walked } from './helpers/refreshApp.js';
import { waitForRun } from './fixtures/bubble.js';
import { appOf, noCheck } from './helpers/appOf.js';
import { switchChatModels, writeGlobalSettings } from '../src/server/appSettings.js';
import { madeFromOfDigest } from '../src/server/db/analyses.js';
import { analysisSnapshotJson } from '../src/server/db/questions.js';
import { parseQuestionSnapshot } from '../src/server/snapshot.js';
import { digestSettings } from '../src/shared/snapshotWords.js';
import { valueOf } from '../src/shared/snapshotValue.js';
import type { RefreshPreview } from '../src/shared/refresh.js';

/** A job keeps the models it began with, however the switch is flipped meanwhile (#176). */

asks(async () => {
  const { registerProjects } = await import('../src/server/api/projects.js');
  const { registerStartRun } = await import('../src/server/api/startRun.js');
  const { registerRuns } = await import('../src/server/api/runs.js');
  const { registerAnalyses } = await import('../src/server/analyses/routes.js');
  const { registerDigests } = await import('../src/server/analyses/digestRoutes.js');
  const { registerQuestions } = await import('../src/server/questions/routes.js');
  const { registerPrompts } = await import('../src/server/api/prompts.js');
  const { registerRefresh } = await import('../src/server/refresh/routes.js');
  const { registerExport } = await import('../src/server/export/routes.js');
  const { registerPlanner } = await import('../src/server/api/planner.js');
  const { registerQuestionForm } = await import('../src/server/questions/formRoutes.js');
  const { registerFindings } = await import('../src/server/questions/findingRoutes.js');
  return appOf(registerPlanner, registerQuestionForm, registerFindings, registerExport, registerProjects, registerStartRun, registerRuns, registerAnalyses, registerDigests, registerQuestions(noCheck), registerPrompts, registerRefresh);
});

/** The requests to a model, as the id each was made with. */
let models: string[] = [];
/** Runs once, at the next request to a model, and once at the next list of models, which planning asks for. */
let atRequest: (() => void) | null = null;
let atPlanning: (() => void) | null = null;

/** A model on the subscription is answered as the fake answers the OpenRouter model in its place. */
function standingFor(opts: { model: string; system?: string; user: string }): string {
  if (!opts.model.startsWith('claude-subscription/')) return opts.model;
  if (opts.system?.startsWith('You are the filtering editor') || opts.system?.startsWith('You are a proofreader')) return 'test/filter';
  if (opts.model.includes('haiku')) return 'test/reader';
  return opts.user.includes('"findings"') ? 'test/reconciler' : 'test/writer';
}

beforeAll(() => {
  const chat = vi.mocked(llm.chat).getMockImplementation()!;
  vi.mocked(llm.chat).mockImplementation(async (opts) => {
    models.push(opts.model);
    atRequest?.();
    atRequest = null;
    return chat({ ...opts, model: standingFor(opts) });
  });
  const list = vi.mocked(llm.listModels).getMockImplementation()!;
  vi.mocked(llm.listModels).mockImplementation(async (force) => {
    atPlanning?.();
    atPlanning = null;
    return list(force);
  });
});

const done = async (runId: string) => {
  const run = await waitForRun(db, runId);
  expect(run.status, run.error ?? '').toBe('done');
  return run;
};
const post = async (url: string, payload: object = {}) => {
  const res = await call<{ runId: string }>('POST', url, payload);
  expect(res.status, JSON.stringify(res.body)).toBe(202);
  return done(res.body.runId);
};

/** What a case prepares before the switch is set, and the job itself, which makes its requests. */
type Job = () => Promise<() => Promise<unknown>>;

const jobs: [string, Job][] = [
  ['a question', async () => {
    const { selectionId } = await walked();
    return () => asked(selectionId);
  }],
  ['a digest', async () => {
    const { selectionId } = await walked();
    return () => post(`/api/selections/${selectionId}/digests`);
  }],
  ['a continued digest', async () => {
    const { projectId } = await walked();
    broken.during = (what) => {
      if (what === 'writer') throw Object.assign(new Error('refused'), { status: 402 });
    };
    const stopped = await call<{ runId: string }>('POST', `/api/projects/${projectId}/runs`, { thenRun: 'digest' });
    await waitForRun(db, stopped.body.runId);
    broken.during = null;
    return () => post(`/api/runs/${stopped.body.runId}/continue`);
  }],
  ['a run with its digest', async () => {
    const { projectId } = await walked();
    return () => post(`/api/projects/${projectId}/runs`, { thenRun: 'digest' });
  }],
  ['“Run now” with a prompt', async () => {
    const { projectId } = await walked();
    const prompt = await call<{ prompt: { id: string } }>('POST', '/api/prompts', { name: `Harbour ${projectId}`, values: { question: 'What is said about the harbour?', columns: [] } });
    expect(prompt.status, JSON.stringify(prompt.body)).toBeLessThan(300);
    return async () => {
      const walk = await post(`/api/projects/${projectId}/runs`, { thenRun: prompt.body.prompt.id });
      await done(walk.stats.thenRun!.runId!);
    };
  }],
  ['a refresh of a question and a digest', async () => {
    const { collectionId, selectionId } = await walked();
    await asked(selectionId);
    await post(`/api/selections/${selectionId}/digests`);
    return async () => {
      const view = await refresh(collectionId);
      expect(view.state, JSON.stringify(view.steps)).toBe('done');
    };
  }],
];

const onClaudeIds = () => models.filter((m) => m.startsWith('claude-subscription/'));

describe('a job keeps its models when the switch is flipped', () => {
  it.each(jobs)('%s, flipped to the subscription between planning and its first request', async (_name, job) => {
    switchChatModels(false);
    const run = await job();
    models = [];
    atRequest = null;
    atPlanning = () => switchChatModels(true);
    await run();
    expect(models.length).toBeGreaterThan(0);
    expect(onClaudeIds()).toEqual([]);
  });

  it.each(jobs)('%s, flipped to OpenRouter while it runs', async (_name, job) => {
    switchChatModels(false);
    const run = await job();
    // A digest that is continued, and a refresh, repeat their recorded models: made on OpenRouter, they stay there.
    const repeats = _name.startsWith('a continued') || _name.startsWith('a refresh');
    switchChatModels(true);
    models = [];
    atPlanning = null;
    atRequest = () => switchChatModels(false);
    await run();
    expect(models.length).toBeGreaterThan(0);
    if (!repeats) expect(onClaudeIds()).toEqual(models);
    else expect(onClaudeIds()).toEqual([]);
  });
});

const NOT_SET = 'not set: Claude Code has no option for it';

describe('what a result from the subscription says it was asked with', () => {
  it('is no temperature, and the effort as it was sent', async () => {
    const { selectionId } = await walked();
    switchChatModels(true);
    writeGlobalSettings({ readerReasoningEffort: 'minimal', reconcilerReasoningEffort: 'none', reasoningEffort: 'medium' });
    const analysisId = await asked(selectionId);
    const written = await post(`/api/selections/${selectionId}/digests`);
    writeGlobalSettings({ readerReasoningEffort: null, reconcilerReasoningEffort: null, reasoningEffort: null });
    switchChatModels(false);

    const question = parseQuestionSnapshot(analysisSnapshotJson(analysisId));
    expect(question.temperature).toEqual({ origin: 'unknown' });
    expect(question.reconciler.temperature).toEqual({ origin: 'unknown' });
    expect([valueOf(question.reasoningEffort), valueOf(question.reconciler.reasoningEffort)]).toEqual(['low', null]);

    const rows = Object.fromEntries(digestSettings(madeFromOfDigest(written.digestId!)!.snapshot!).map((f) => [f.label, valueOf(f.value)]));
    expect([rows['Writer temperature'], rows['Reader temperature']]).toEqual([NOT_SET, NOT_SET]);
    expect([rows['Model effort'], rows['Reader effort']]).toEqual(['medium', 'low']);

    const exported = await app.inject({ method: 'GET', url: `/api/analyses/${analysisId}/export?format=md` });
    const note = Object.values(unzip(exported.rawPayload)).join('\n');
    for (const row of ['Reader temperature', 'Reconciler temperature']) expect(note).toMatch(new RegExp(`${row}\\W+${NOT_SET}`));
  });

  it.each([
    ['OpenRouter', false],
    ['the Claude subscription', true],
  ] as const)('is not assumed anew where a digest from %s is refreshed with the switch the other way', async (_name, onClaude) => {
    const { collectionId, selectionId } = await walked();
    switchChatModels(onClaude);
    await post(`/api/selections/${selectionId}/digests`);
    switchChatModels(!onClaude);

    const preview = await call<RefreshPreview>('POST', `/api/collections/${collectionId}/refresh/preview`, {});
    expect(preview.body.assumed.map((a) => a.what).filter((what) => what.includes('temperature'))).toEqual([]);
    switchChatModels(false);
  });
});

const SONNET = 'claude-subscription/claude-sonnet-5-5';
const HAIKU = 'claude-subscription/claude-haiku-5-5';
const description = 'Posts about the harbour wall and who pays for it.';
// A lookup without a model means the planner is not asked further.
const lookup = { factSheet: 'A harbour.', model: 'a/model' };
const summary = { language: 'en', topicStatement: 'The harbour wall.', coverage: [], sections: [], filterRules: [], sourceNote: '', keywords: ['harbour'] };
const sent = async (url: string, payload: object) => void (await call('POST', url, payload));

/** Every role of a chat request, and the models it asks, in the order of the requests. */
const roles: [string, string[], Job][] = [
  ['the planner’s lookup', [SONNET], async () => () => sent('/api/planner/lookup', { description })],
  ['the interview', [SONNET], async () => () => sent('/api/planner/round', { description, lookup, rounds: [], action: 'next' })],
  ['the interview’s summary', [SONNET], async () => () => sent('/api/planner/round', { description, lookup, rounds: [], action: 'good_enough' })],
  ['the topic of a walk', [SONNET], async () => () => sent('/api/planner/walk-topic', { description, lookup, summary })],
  ['the columns of a question', [SONNET], async () => {
    const { selectionId } = await walked();
    return () => sent(`/api/selections/${selectionId}/column-suggestion`, { question: 'What is said?' });
  }],
  ['the sample’s writer and proofreader', [SONNET, HAIKU], async () => () => {
    vi.mocked(llm.chat).mockImplementationOnce(async ({ model }) => {
      models.push(model);
      return { model, usage: { inputTokens: 1, outputTokens: 1, costUsd: 0 }, text: JSON.stringify({ paragraph: 'The wall was discussed.' }) };
    });
    return sent('/api/planner/sample', { brief: { description, topicStatement: 'The harbour wall.' }, seeds: [{ tgId: '1', username: 'alpha', title: 'Alpha', participants: 10 }] });
  }],
  ['the readers and the reconciler', [HAIKU, SONNET], async () => {
    const { selectionId } = await walked();
    return () => asked(selectionId);
  }],
  ['an answer that is written again', [SONNET], async () => {
    const { selectionId } = await walked();
    const analysisId = await asked(selectionId);
    return () => post(`/api/analyses/${analysisId}/rewrite`);
  }],
  ['a digest’s readers, writer and proofreader', [HAIKU, SONNET, HAIKU], async () => {
    const { selectionId } = await walked();
    return () => post(`/api/selections/${selectionId}/digests`);
  }],
];

describe('with the switch on the Claude subscription', () => {
  it.each(roles)('asks %s with its Claude model', async (_name, expected, prepared) => {
    switchChatModels(false);
    const job = await prepared();
    switchChatModels(true);
    models = [];
    await job();
    switchChatModels(false);
    expect(models.filter((model, i) => model !== models[i - 1])).toEqual(expected);
  });
});
