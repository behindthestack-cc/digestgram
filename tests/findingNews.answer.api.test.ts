import type { CostRange } from '../src/shared/questionForm.js';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { app, asks, call, llm, madeOf, refresh } from './helpers/refreshApp.js';
import { unzip } from './helpers/unzip.js';
import { ask, ended, forget, job, message, readers, remove, report, telegram, walk } from './helpers/refreshWorld.js';
import { getDb } from '../src/server/sqlite.js';
import { setRefreshOf } from '../src/server/db/refreshLine.js';
import type { RefreshOf } from '../src/shared/refresh.js';
import type { NewsView } from '../src/shared/findingNews.js';
import type { AnalysisView } from '../src/shared/questions.js';
import type { ChangeAnswerView, ChangeRuns } from '../src/shared/findingNews.js';
import { appOf, noCheck } from './helpers/appOf.js';
import { switchChatModels } from '../src/server/appSettings.js';

asks(async () => {
  const { registerProjects } = await import('../src/server/api/projects.js');
  const { registerStartRun } = await import('../src/server/api/startRun.js');
  const { registerRuns } = await import('../src/server/api/runs.js');
  const { registerNewSelection } = await import('../src/server/api/newSelection.js');
  const { registerQuestions } = await import('../src/server/questions/routes.js');
  const { registerFindings } = await import('../src/server/questions/findingRoutes.js');
  const { registerExport } = await import('../src/server/export/routes.js');
  const { registerFindingNews } = await import('../src/server/findingNews/routes.js');
  const { registerMerge } = await import('../src/server/combine/routes.js');
  const { registerDeletion } = await import('../src/server/api/deletion.js');
  const { registerRefresh } = await import('../src/server/refresh/routes.js');
  return appOf(registerProjects, registerStartRun, registerRuns, registerNewSelection, registerQuestions(noCheck), registerFindings, registerExport, registerFindingNews, registerMerge, registerDeletion, registerRefresh);
});

/** The written answer to what changed (#164), over the HTTP API: the request is read by the test. */

const usage = { inputTokens: 100, outputTokens: 30, costUsd: 0.002 };
type Sent = { finding: number; text: string; channel: string; sameAs?: number; quote: string; labels?: string[] };
type Request = { groups: Record<'new' | 'gone', { why: string; count: number; findings: Sent[] }[]> & { known: { count: number; examples: Sent[] } }; origins: { origin: string; findings: number; postsRead: number }[]; question: string };
const sent: { system: string; user: string }[] = [];
/** What happens while the answer is on its way. */
let during: (() => Promise<void> | void) | null = null;
/** The translation of every finding. */
let translation = 'T';
/** What the check of new findings against known ones is refused with. */
let refusal: Error | null = null;

beforeAll(() => {
  const chat = vi.mocked(llm.chat).getMockImplementation()!;
  vi.mocked(llm.chat).mockImplementation(async (o) => {
    // A reader that quotes whole posts, so that every finding is verified.
    if (o.model === 'test/reader' && !o.system?.startsWith('You are the filtering editor')) {
      const { posts } = JSON.parse(o.user) as { posts: { post: number; text: string }[] };
      readers.texts.push(...posts.map((p) => p.text));
      return { model: o.model, usage, text: JSON.stringify({ findings: posts.map((p) => ({ post: p.post, quote: p.text, translation, values: {} })) }) };
    }
    if (o.system?.includes('Two readings of the same question')) {
      sent.push({ system: o.system, user: o.user });
      await during?.();
      const { groups } = JSON.parse(o.user) as Request;
      const findings = [...groups.new, ...groups.gone].flatMap((g) => g.findings.map((f) => f.finding));
      const used = o.model.startsWith('claude-subscription/') ? { ...usage, costUsd: 0, subscriptionTokens: 130 } : usage;
      return { model: o.model, usage: used, text: JSON.stringify({ sections: [{ title: 'News', statements: [{ text: 'Something changed.', findings: [...findings, 999] }] }] }) };
    }
    if (o.system?.startsWith('You check sets') && o.model === 'test/reconciler') {
      sent.push({ system: o.system, user: o.user });
      if (refusal) throw refusal;
      const { sets } = JSON.parse(o.user) as { sets: { set: number; findings: { finding: number }[] }[] };
      return { model: o.model, usage, text: JSON.stringify({ sets: sets.map((s) => ({ set: s.set, same: s.findings.slice(1).map((f) => f.finding) })) }) };
    }
    return chat(o);
  });
});

async function chain(change: () => void) {
  const first = await walk();
  const analysisId = await ask(first.selectionId);
  change();
  const view = await refresh(first.collectionId);
  expect(view.state, JSON.stringify(view.steps)).toBe('done');
  sent.length = 0;
  forget();
  return { first: analysisId, second: madeOf(view, 'analysis') };
}

const changes = () => {
  const [alpha, beta] = telegram.channels as [(typeof telegram.channels)[0], (typeof telegram.channels)[0]];
  alpha.posts.splice(2, 1);
  beta.posts.push(message(9, report(9), 0));
};

const answers = async (id: string) => (await call<{ answers: ChangeAnswerView[] }>('GET', `/api/analyses/${id}/news`)).body.answers;

async function writeIt(id: string) {
  const res = await call<{ runId: string }>('POST', `/api/analyses/${id}/news/answer`, {});
  expect(res.status, JSON.stringify(res.body)).toBe(202);
  const run = await ended(res.body.runId);
  expect(run.status, run.error ?? '').toBe('done');
  return run;
}

describe('the written answer to what changed', () => {
  it('has a price before, is one writing request with every new and gone finding, and asks no reader', async () => {
    const { first, second } = await chain(changes);
    const price = await call<{ costUsd: number; costHighUsd: number }>('GET', `/api/analyses/${second}/news/answer`);
    expect(price.status, JSON.stringify(price.body)).toBe(200);
    expect(price.body.costUsd).toBeGreaterThan(0);
    expect(price.body.costHighUsd).toBeGreaterThanOrEqual(price.body.costUsd);
    expect(sent).toEqual([]);

    const run = await writeIt(second);

    const writes = sent.filter((s) => s.system.includes('Two readings'));
    expect(writes).toHaveLength(1);
    expect(readers.texts).toEqual([]);
    expect(writes[0]!.system).toContain('no longer returned');
    expect(writes[0]!.system).toContain('never that it was “deleted”');
    const request = JSON.parse(writes[0]!.user) as Request;
    expect(request.groups.new.map((g) => g.count)).toEqual([1]);
    expect(request.groups.gone.map((g) => [g.why, g.findings.length])).toEqual([['gone, because its post is no longer returned by Telegram', 1]]);
    expect(request.groups.known.count).toBe(7);
    expect(request.origins.map((o) => [o.origin, o.findings])).toEqual([['before', 8], ['now', 8]]);
    expect(run.stats.cost.totalUsd).toBeGreaterThan(0);

    const [answer] = await answers(second);
    expect(answer).toMatchObject({ since: { id: first }, sinceDeleted: false, excludedSince: 0 });
    const statement = answer!.sections[0]!.statements[0]!;
    expect(statement.takenOut).toBe(1);
    expect(statement.counts.now).toEqual({ findings: 1, posts: 1, channels: 1 });
    expect(statement.counts.before).toEqual({ findings: 1, posts: 1, channels: 1 });
    const analysis = (await call<{ analysis: { answer: unknown } }>('GET', `/api/analyses/${second}`)).body.analysis;
    expect(analysis.answer).toBeTruthy();
  });

  it('expects on the Claude subscription the tokens that the dollars count on OpenRouter', async () => {
    const { second } = await chain(changes);
    // A dollar a million tokens, both ways, so that a price is a count of tokens.
    const listed = await llm.listModels();
    const list = vi.mocked(llm.listModels);
    list.mockResolvedValue({ ...listed, chat: listed.chat.map((m) => ({ ...m, promptPrice: 1, completionPrice: 1 })) });
    const priced = async () => (await call<CostRange>('GET', `/api/analyses/${second}/news/answer`)).body;
    const open = await priced();
    // The answer is written by the reconciler that is set now.
    switchChatModels(true);
    const claude = await priced();
    switchChatModels(false);
    list.mockResolvedValue(listed);
    expect(open.tokens).toBeUndefined();
    expect(claude.costUsd).toBe(0);
    // Claude Code's own 600 tokens a request.
    expect(claude.tokens).toBe(Math.round(open.costUsd! * 1e6) + 600 * 1);
  });

  it('is not priced or written where the stored parts of one of the two no longer fit, and no model is asked (#210)', async () => {
    const { first, second } = await chain(changes);
    getDb().prepare("UPDATE analyses SET status = 'unfinished' WHERE id = ?").run(first);
    getDb().prepare('UPDATE analysis_parts SET posts = posts + 1 WHERE analysis_id = ?').run(first);
    const page = await call<{ news: NewsView }>('GET', `/api/analyses/${second}/news`);
    expect(page.status, JSON.stringify(page.body)).toBe(200);
    expect(page.body.news.notCompared).toContain('Nothing is compared.');
    for (const method of ['GET', 'POST'] as const) {
      const res = await call<{ error: string }>(method, `/api/analyses/${second}/news/answer`, method === 'POST' ? {} : undefined);
      expect([res.status, res.body.error]).toEqual([400, page.body.news.notCompared]);
    }
    expect(sent).toEqual([]);
  });

  it('keeps the answer when the older analysis is deleted, and says so, and counts exclusions made since', async () => {
    const { first, second } = await chain(changes);
    await writeIt(second);
    await call('POST', `/api/analyses/${second}/findings/exclude`, { numbers: [1] });
    expect((await answers(second))[0]).toMatchObject({ excludedSince: 1, sinceDeleted: false });
    await remove('analyses', first);
    const [answer] = await answers(second);
    expect(answer).toMatchObject({ sinceDeleted: true, since: { id: first } });
    expect((await call<{ news: unknown }>('GET', `/api/analyses/${second}/news`)).body.news).toBeNull();
  });

  it('is no job of the analysis itself: while it runs and when it fails, state, answer, cost and log of the analysis stay', async () => {
    const { second } = await chain(changes);
    // An analysis that isn't finished would show any job of its own as its state.
    getDb().prepare("UPDATE analyses SET status = 'unfinished' WHERE id = ?").run(second);
    const own = async () => {
      const { analysis } = (await call<{ analysis: AnalysisView }>('GET', `/api/analyses/${second}`)).body;
      return { status: analysis.status, runId: analysis.runId, costUsd: analysis.costUsd, answer: analysis.answer };
    };
    const runs = async () => (await call<{ runs: ChangeRuns; news: unknown }>('GET', `/api/analyses/${second}/news`)).body;
    const before = await own();
    let meanwhile: { own: unknown; shown: Awaited<ReturnType<typeof runs>> } | null = null;
    during = async () => {
      meanwhile = { own: await own(), shown: await runs() };
      // Its findings were taken already, so this one is in the answer.
      await call('POST', `/api/analyses/${second}/findings/exclude`, { numbers: [1] });
    };
    await writeIt(second);
    expect(meanwhile!.own).toEqual(before);
    expect(meanwhile!.shown).toMatchObject({ runs: { status: 'running' }, news: { notCompared: null } });
    expect((await answers(second))[0]).toMatchObject({ excludedSince: 1 });

    during = () => {
      throw new Error('broken on purpose');
    };
    const res = await call<{ runId: string }>('POST', `/api/analyses/${second}/news/answer`, {});
    await ended(res.body.runId);
    during = null;
    expect(await own()).toEqual(before);
    const after = await runs();
    expect(after.runs).toMatchObject({ id: res.body.runId, status: 'failed' });
    expect(after.runs.error).toContain('broken on purpose');
    expect(after.runs.costUsd).toBeGreaterThan(0);
    expect(await answers(second)).toHaveLength(1);
  });

  it.each([
    ['a refused key', () => new llm.LlmError('No more.', 401)],
    ['a failure that says that it stops all', () => Object.assign(new llm.LlmError('No more.'), { stopsAll: true })],
  ])('fails with %s at the check of its new findings', async (_name, refused) => {
    // A new finding that shares words with a known one is checked against it.
    translation = 'The cranes were moved';
    const { second } = await chain(changes);
    refusal = refused();
    const { body } = await call<{ runId: string }>('POST', `/api/analyses/${second}/news/answer`, {});
    const run = await ended(body.runId);
    refusal = null;
    translation = 'T';
    expect(sent.at(-1)!.system).toMatch(/^You check sets/);
    expect(run).toMatchObject({ status: 'failed', error: 'No more.' });
  });

  it('is cancelled before its request, and then asks nothing', async () => {
    const { second } = await chain(changes);
    await writeIt(second);
    sent.length = 0;
    const { body } = await call<{ runId: string }>('POST', `/api/analyses/${second}/news/answer`, {});
    expect((await call('POST', `/api/runs/${body.runId}/cancel`)).status).toBe(200);
    expect(await ended(body.runId)).toMatchObject({ status: 'cancelled', error: null });
    expect(sent.filter((s) => s.system.includes('Two readings'))).toEqual([]);
    // The answer of before stays, and another one can be asked for.
    expect(await answers(second)).toHaveLength(1);
    await writeIt(second);
  });

  it('is cancelled while its request runs: what that cost is counted, and nothing is stored', async () => {
    const { second } = await chain(changes);
    during = async () => {
      const { runs } = (await call<{ runs: ChangeRuns }>('GET', `/api/analyses/${second}/news`)).body;
      expect((await call('POST', `/api/runs/${runs.id}/cancel`)).status).toBe(200);
    };
    const { body } = await call<{ runId: string }>('POST', `/api/analyses/${second}/news/answer`, {});
    const run = await ended(body.runId);
    during = null;
    expect(run.status).toBe('cancelled');
    expect(run.stats.cost.totalUsd).toBeGreaterThanOrEqual(usage.costUsd);
    const shown = (await call<{ runs: ChangeRuns; answers: unknown[] }>('GET', `/api/analyses/${second}/news`)).body;
    expect(shown.answers).toEqual([]);
    expect(shown.runs).toMatchObject({ id: body.runId, status: 'cancelled' });
    expect(shown.runs.costUsd).toBeGreaterThanOrEqual(usage.costUsd);
    const { analysis } = (await call<{ analysis: AnalysisView }>('GET', `/api/analyses/${second}`)).body;
    expect(analysis).toMatchObject({ status: 'finished' });
    expect(analysis.answer).toBeTruthy();
  });

  it('is refused where nothing is new or gone', async () => {
    const { second } = await chain(() => {});
    // The page asks for the price of every repeated analysis: that there is nothing to write is no error.
    const price = await call<{ nothing: string }>('GET', `/api/analyses/${second}/news/answer`);
    expect(price.status).toBe(200);
    expect(price.body).toEqual({ nothing: expect.stringContaining('Nothing is new or gone') });
    const res = await call('POST', `/api/analyses/${second}/news/answer`, {});
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('Nothing is new or gone');
    expect(sent).toEqual([]);
  });
});

/** As if the posts had been read on this day, which is not the day of any analysis. */
const readOn = (analysisId: string, day: string) =>
  getDb()
    .prepare('UPDATE collections SET read_ended = ? WHERE id = (SELECT s.collection_id FROM analyses a JOIN selections s ON s.id = a.selection_id WHERE a.id = ?)')
    .run(JSON.stringify({ origin: 'recorded', recorded: `${day}T12:00:00.000Z` }), analysisId);
const timesAsked = () => (JSON.parse(sent.find((s) => s.system.includes('Two readings'))!.user) as { times: object }).times;

describe('the days of the written answer', () => {
  it('are those on which the two collections were read, not those of the analyses', async () => {
    const { first, second } = await chain(changes);
    readOn(first, '2026-01-05');
    readOn(second, '2026-02-07');
    await writeIt(second);
    expect(timesAsked()).toEqual({ before: '2026-01-05', now: '2026-02-07' });
    const [answer] = await answers(second);
    expect(answer).toMatchObject({ since: { readOn: '2026-01-05' }, now: { readOn: '2026-02-07' } });
    expect(answer!.oneReading).toBeUndefined();
    const files = unzip((await app.inject({ method: 'GET', url: `/api/analyses/${second}/export` })).rawPayload);
    expect(files['answer.md']).toContain('Reading their posts from Telegram ended on 2026-01-05 and 2026-02-07.');
  });

  it('are of a merged collection its own, as what changed in the posts shows them', async () => {
    const one = await walk();
    const two = await walk(one.projectId);
    const merge = await call<{ runId: string }>('POST', `/api/projects/${one.projectId}/merge`, {
      collections: [{ id: one.collectionId, name: 'spring' }, { id: two.collectionId, name: 'summer' }],
    });
    const collectionId = (await ended(merge.body.runId)).collectionId!;
    const { selectionId } = await job<{ selectionId: string }>(`/api/collections/${collectionId}/selections`);
    const first = await ask(selectionId);
    changes();
    const view = await refresh(collectionId);
    expect(view.state, JSON.stringify(view.steps)).toBe('done');
    const second = madeOf(view, 'analysis');
    readOn(first, '2026-01-09');
    readOn(second, '2026-02-11');
    sent.length = 0;
    await writeIt(second);
    expect(timesAsked()).toEqual({ before: '2026-01-09', now: '2026-02-11' });
  });

  it('are one day where both analyses are of the same collection, and said to be one reading', async () => {
    const first = await walk();
    const second = await job<{ selectionId: string }>(`/api/selections/${first.selectionId}/selections`);
    // The earlier selection didn't keep one post that the later one keeps.
    getDb().prepare("UPDATE selection_posts SET prefilter = 'drop' WHERE selection_id = ? AND post_id = (SELECT min(post_id) FROM selection_posts WHERE selection_id = ?)").run(first.selectionId, first.selectionId);
    const older = await ask(first.selectionId);
    const newer = await ask(second.selectionId);
    setRefreshOf('analysis', newer, { id: older } as RefreshOf);
    readOn(newer, '2026-01-05');
    sent.length = 0;
    await writeIt(newer);
    expect(timesAsked()).toEqual({ before: '2026-01-05', now: '2026-01-05', oneReading: true });
    const [answer] = await answers(newer);
    expect(answer).toMatchObject({ oneReading: true });
    const files = unzip((await app.inject({ method: 'GET', url: `/api/analyses/${newer}/export` })).rawPayload);
    expect(files['answer.md']).toContain('Their posts were read from Telegram once; that ended on 2026-01-05.');
  });
});

describe('the numbers of the two that the app writes itself', () => {
  it('are those of the request, on the page and in the method note, without any written answer', async () => {
    const { second } = await chain(changes);
    // An excluded and an unverified finding stand in the groups, and in neither of the two numbers.
    await call('POST', `/api/analyses/${second}/findings/exclude`, { numbers: [1] });
    getDb().prepare('UPDATE findings SET verified = 0 WHERE analysis_id = ? AND number = 2').run(second);
    const view = (await call<{ news: NewsView }>('GET', `/api/analyses/${second}/news`)).body.news;
    expect(sent).toEqual([]);
    const note = unzip((await app.inject({ method: 'GET', url: `/api/analyses/${second}/export` })).rawPayload)['method.md'];
    expect(note).toContain('Before: ');
    expect(note).toContain('A share can move by the model’s reading alone.');
    await writeIt(second);
    const request = JSON.parse(sent.find((s) => s.system.includes('Two readings'))!.user) as { origins: object[] };
    expect(view.numbers).toEqual(request.origins);
    expect(view.numbers![0]).toMatchObject({ origin: 'before', postsRead: 8, channels: 2, postsWithFindings: 8, share: 'too few to compare' });
    expect(view.numbers![1]).toMatchObject({ origin: 'now', postsRead: 8, postsWithFindings: 6, findings: 6 });
    expect(view.counts.reduce((n, c) => n + c.now, 0)).toBe(8);
  });
});

describe('the export of a repeated analysis', () => {
  it('compares with the earlier analysis that the page was set to', async () => {
    const { first, second } = await chain(changes);
    const { collection_id } = getDb().prepare('SELECT s.collection_id FROM analyses a JOIN selections s ON s.id = a.selection_id WHERE a.id = ?').get(second) as { collection_id: string };
    const third = madeOf(await refresh(collection_id), 'analysis');
    const table = async (query: string) => unzip((await app.inject({ method: 'GET', url: `/api/analyses/${third}/export${query}` })).rawPayload)['findings.csv'];
    expect(await table('')).not.toContain('new, from a new post');
    expect(await table(`?since=${first}`)).toContain('new, from a new post');
  });

  it('has the mark in the table, the gone ones in a second one, and the note says which two were compared', async () => {
    const { second } = await chain(changes);
    await writeIt(second);
    const zip = await app.inject({ method: 'GET', url: `/api/analyses/${second}/export` });
    expect(zip.statusCode).toBe(200);
    const files = unzip(zip.rawPayload);
    expect(files['findings.csv']).toContain('compared with the earlier analysis');
    expect(files['findings.csv']).toContain('new, from a new post');
    expect(files['only-before.csv']).toContain('gone, because its post is no longer returned by Telegram');
    expect(files['method.md']).toContain('Compared with the analysis of');
    expect(files['method.md']).toContain('gone, because its post is no longer returned by Telegram: 0 now, 1 before');
    expect(files['method.md']).toContain('1 new finding, 1 finding gone.');
    expect(files['answer.md']).toContain('What changed since the earlier analysis');
  });
});

describe('the written answer to what changed', () => {
  it('is refused with the reason while a limit of the Claude subscription is reached', async () => {
    const { second } = await chain(changes);
    const { setSetting } = await import('../src/server/db.js');
    vi.mocked(llm.chat).mockClear();
    switchChatModels(true);
    setSetting('usage:reached', JSON.stringify({ resetsAt: 1900000000, window: 'seven_day' }));
    try {
      const res = await call<{ error: string }>('POST', `/api/analyses/${second}/news/answer`, {});
      expect([res.status, res.body.error]).toEqual([400, expect.stringContaining('weekly usage limit')]);
      expect(llm.chat).not.toHaveBeenCalled();
    } finally {
      switchChatModels(false);
      setSetting('usage:reached', null);
    }
  });

  it('asks the Claude subscription, where it began, also when the switch is flipped back at once', async () => {
    const { second } = await chain(changes);
    vi.mocked(llm.chat).mockClear();
    switchChatModels(true);
    const started = await call<{ runId: string }>('POST', `/api/analyses/${second}/news/answer`, {});
    switchChatModels(false);
    const run = await ended(started.body.runId);
    expect(run.status, run.error ?? '').toBe('done');
    expect(vi.mocked(llm.chat).mock.calls.map(([o]) => o.model)).toEqual(['claude-subscription/claude-sonnet-5-5']);
  });

  it('says the tokens of all its jobs beside the dollars, and names the model with its source in the export', async () => {
    const { second } = await chain(changes);
    await writeIt(second);
    switchChatModels(true);
    await writeIt(second);
    await writeIt(second);
    switchChatModels(false);
    const { runs, answers: written } = (await call<{ runs: ChangeRuns; answers: ChangeAnswerView[] }>('GET', `/api/analyses/${second}/news`)).body;
    expect(runs).toMatchObject({ costUsd: 0.002, subscriptionTokens: 260 });
    expect(written.map((a) => [a.costUsd, a.subscriptionTokens])).toContainEqual([0, 130]);
    const zip = await app.inject({ method: 'GET', url: `/api/analyses/${second}/export` });
    const answer = unzip(zip.rawPayload)['answer.md']!;
    expect(answer).toContain('by Claude Sonnet 5.5 on your Claude subscription, comparing the analysis of');
    expect(answer).not.toContain('claude-subscription/');
  });
});
