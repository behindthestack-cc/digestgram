import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { unzip } from './helpers/unzip.js';
import { app, asked, asks, broken, call, db, llm, post as aPost, refresh, settled, walked, world } from './helpers/refreshApp.js';
import { NEW } from './helpers/refreshInvestigation.js';
import { setWorld, waitForRun } from './fixtures/bubble.js';
import { appOf, noCheck } from './helpers/appOf.js';
import { chooseClaudeModel, claudeSwitchedOn, switchChatModels, writeGlobalSettings } from '../src/server/appSettings.js';
import { getConfig } from '../src/server/config.js';
import { madeFromOfDigest } from '../src/server/db/analyses.js';
import { analysisSnapshotJson } from '../src/server/db/questions.js';
import { parseQuestionSnapshot } from '../src/server/snapshot.js';
import { digestSettings } from '../src/shared/snapshotWords.js';
import { valueOf } from '../src/shared/snapshotValue.js';
import type { RefreshPreview } from '../src/shared/refresh.js';

/** Every chat role follows the switch of the chat models, and a job keeps the models it began with (#176). */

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
/** Those that asked for the web search, the only tool a request can get. */
let searched: string[] = [];
/** Runs once, at the next list of models, which the start of a job asks for. */
let atListing: (() => void) | null = null;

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
    if (opts.webSearch) searched.push(opts.model);
    return chat({ ...opts, model: standingFor(opts) });
  });
  const list = vi.mocked(llm.listModels).getMockImplementation()!;
  vi.mocked(llm.listModels).mockImplementation(async (force) => {
    atListing?.();
    atListing = null;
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

const onClaudeIds = () => models.filter((m) => m.startsWith('claude-subscription/'));

/** A digest whose writer refuses, on the source that is set now: the run that can be continued. */
async function stoppedDigest(): Promise<string> {
  const { projectId } = await walked();
  broken.during = (what) => {
    if (what === 'writer') throw Object.assign(new Error('refused'), { status: 402 });
  };
  const stopped = await call<{ runId: string }>('POST', `/api/projects/${projectId}/runs`, { thenRun: 'digest' });
  await waitForRun(db, stopped.body.runId);
  broken.during = null;
  return stopped.body.runId;
}

/** The jobs whose start waits for the list of models before their models are chosen. */
const starts: [string, Job][] = [
  ['a question', async () => {
    const { selectionId } = await walked();
    return () => asked(selectionId);
  }],
  ['a digest', async () => {
    const { selectionId } = await walked();
    return () => post(`/api/selections/${selectionId}/digests`);
  }],
];

/** The jobs that ask Jev first and choose the models of what follows when that is done. */
const walks: [string, Job][] = [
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
  ['a refresh of a digest that recorded no models', async () => {
    const { collectionId, selectionId } = await walked();
    await post(`/api/selections/${selectionId}/digests`);
    db.getDb().prepare("UPDATE analyses SET snapshot = NULL WHERE selection_id = ? AND kind = 'digest'").run(selectionId);
    const next = world();
    next.posts.beta = [aPost(NEW)];
    setWorld(next);
    return async () => {
      const view = await refresh(collectionId);
      expect(view.state, JSON.stringify(view.steps)).toBe('done');
    };
  }],
];

describe('a job keeps its models when the switch is flipped', () => {
  it.each(starts)('%s, flipped to the subscription while it is planned', async (_name, prepared) => {
    switchChatModels(false);
    const job = await prepared();
    models = [];
    atListing = () => switchChatModels(true);
    await job();
    expect(claudeSwitchedOn()).toBe(true);
    expect(models.length).toBeGreaterThan(0);
    expect(onClaudeIds()).toEqual([]);
  });

  it.each(walks.flatMap(([name, prepared]) => [
    [name, 'OpenRouter', false, prepared] as const,
    [name, 'the Claude subscription', true, prepared] as const,
  ]))('%s, begun on %s and flipped while Jev is asked', async (_name, _source, onClaude, prepared) => {
    switchChatModels(false);
    const job = await prepared();
    switchChatModels(onClaude);
    models = [];
    broken.during = (what) => {
      if (what === 'jev') switchChatModels(!onClaude);
    };
    await job();
    broken.during = null;
    expect(claudeSwitchedOn()).toBe(!onClaude);
    expect(models.length).toBeGreaterThan(0);
    expect(onClaudeIds()).toEqual(onClaude ? models : []);
  });
});

describe('the Claude model chosen for a role', () => {
  const CHOSEN = 'claude-haiku-4-5-20251001';
  afterEach(() => {
    chooseClaudeModel('reader', null);
    switchChatModels(false);
  });

  it('is asked and recorded, and a job keeps it when Settings changes it while Jev is asked', async () => {
    const { projectId } = await walked();
    switchChatModels(true);
    chooseClaudeModel('reader', CHOSEN);
    models = [];
    broken.during = (what) => {
      if (what === 'jev') chooseClaudeModel('reader', null);
    };
    const run = await post(`/api/projects/${projectId}/runs`, { thenRun: 'digest' });
    broken.during = null;
    expect(models).toContain(`claude-subscription/${CHOSEN}`);
    expect(madeFromOfDigest(run.digestId!)!.snapshot).toMatchObject({ models: { reader: { recorded: `claude-subscription/${CHOSEN}` } } });
  });

  it('leaves a prompt saved while the switch is on with OpenRouter’s names only', async () => {
    const { selectionId } = await walked();
    switchChatModels(true);
    const analysisId = await asked(selectionId, { models: { reader: 'own/reader' } });
    const values = { question: 'What is said about the ferry?', columns: [], models: { reader: getConfig().llm.readerModel || getConfig().llm.filterModel, reconciler: 'own/reconciler' } };
    const fromResult = await call<{ prompt: { values: object } }>('POST', '/api/prompts', { name: `Result ${analysisId}`, fromAnalysis: analysisId });
    const fromForm = await call<{ prompt: { values: object } }>('POST', '/api/prompts', { name: `Form ${analysisId}`, values });
    expect(fromResult.body.prompt.values).not.toHaveProperty('models');
    expect(fromForm.body.prompt.values).toMatchObject({ models: { reconciler: 'own/reconciler' } });
    expect(JSON.stringify(fromForm.body.prompt.values)).not.toContain(getConfig().llm.filterModel);
  });
});

describe('a job that repeats what an earlier one recorded', () => {
  it.each([
    ['OpenRouter', false],
    ['the Claude subscription', true],
  ] as const)('asks the models recorded on %s with the switch the other way, and assumes no temperature', async (_name, onClaude) => {
    switchChatModels(onClaude);
    const stopped = await stoppedDigest();
    const { collectionId, selectionId } = await walked();
    await asked(selectionId);
    await post(`/api/selections/${selectionId}/digests`);
    switchChatModels(!onClaude);

    models = [];
    await post(`/api/runs/${stopped}/continue`);
    expect(models.length).toBeGreaterThan(0);
    expect(onClaudeIds()).toEqual(onClaude ? models : []);

    const preview = await call<RefreshPreview>('POST', `/api/collections/${collectionId}/refresh/preview`, {});
    expect(preview.body.assumed.map((a) => a.what).filter((what) => what.includes('temperature'))).toEqual([]);
    models = [];
    const view = await refresh(collectionId);
    expect(view.state, JSON.stringify(view.steps)).toBe('done');
    expect(models.length).toBeGreaterThan(0);
    expect(onClaudeIds()).toEqual(onClaude ? models : []);
    switchChatModels(false);
  });
});

describe('a refresh while a limit of the Claude subscription is reached', () => {
  const UNTIL = '2030-03-17 17:46 UTC';
  const reached = (is: boolean) => db.setSetting('usage:reached', is ? JSON.stringify({ resetsAt: 1900000000 }) : null);
  const goOn = async (refreshId: string) => {
    await call('POST', `/api/refreshes/${refreshId}/go-on`, {});
    return settled(refreshId);
  };
  /** What the readers of the new collection haven't read. */
  const morePosts = (...texts: string[]) => {
    const next = world();
    next.posts.beta = texts.map(aPost);
    setWorld(next);
  };
  const runs = () => db.getDb().prepare('SELECT count(*) n FROM runs').get()!.n as number;

  const { partChars } = getConfig().analysis;
  beforeEach(() => switchChatModels(true));
  afterEach(() => {
    getConfig().analysis.partChars = partChars;
    reached(false);
    switchChatModels(false);
  });

  it.each([
    ['question', (selectionId: string) => asked(selectionId)],
    ['digest', (selectionId: string) => post(`/api/selections/${selectionId}/digests`)],
  ])('walks, starts no %s and says why, and goes on when it has passed', async (_kind, begin) => {
    const { collectionId, selectionId } = await walked();
    await begin(selectionId);
    morePosts(NEW);
    reached(true);
    models = [];
    const before = runs();
    const view = await refresh(collectionId);
    expect(view.steps.map((s) => s.state)).toEqual(['done', 'done', 'failed']);
    expect(view.steps[2]!.error).toContain(UNTIL);
    // The walk's, whose own selection is the one that is needed.
    expect(runs() - before).toBe(1);
    expect((await goOn(view.id)).steps[2]!.error).toContain(UNTIL);
    expect(models).toEqual([]);

    reached(false);
    const later = await goOn(view.id);
    expect(later.state, JSON.stringify(later.steps)).toBe('done');
    expect(onClaudeIds()).toEqual(models);
    expect(models.length).toBeGreaterThan(0);
  });

  it('waits with a question that was read in part, instead of having OpenRouter answer it from that part', async () => {
    const { collectionId, selectionId } = await walked();
    getConfig().analysis.partChars = 100;
    await asked(selectionId);
    morePosts(`${NEW} One.`, `${NEW} Two, about the ferry.`);
    let readers = 0;
    broken.during = (what) => {
      if (what === 'reader' && ++readers === 2) throw Object.assign(new Error('the limit is reached'), { stopsAll: true });
    };
    const view = await refresh(collectionId);
    broken.during = null;
    expect(view.steps[2]).toMatchObject({ state: 'failed', error: expect.stringContaining('the limit is reached') });

    reached(true);
    switchChatModels(false);
    models = [];
    expect((await goOn(view.id)).steps[2]!.error).toContain(UNTIL);
    expect(models).toEqual([]);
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
  ['the ranking of seeds', [SONNET], async () => () => sent('/api/planner/seeds', { channels: [{ tgId: '1', username: 'alpha', title: 'Alpha', participants: 10 }] })],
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
  it.each(roles)('asks %s with its Claude model', async (role, expected, prepared) => {
    switchChatModels(false);
    const job = await prepared();
    switchChatModels(true);
    models = [];
    searched = [];
    await job();
    switchChatModels(false);
    expect(models.filter((model, i) => model !== models[i - 1])).toEqual(expected);
    expect(searched).toEqual(role === 'the planner’s lookup' ? [SONNET] : []);
  });
});
