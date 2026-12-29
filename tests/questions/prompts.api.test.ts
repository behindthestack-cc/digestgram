import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { channel, loadPipeline, patchedConfig, setWorld, waitForRun, type Pipeline, type World } from '../fixtures/bubble.js';
import { wholeWords } from '../helpers/wholeWords.js';
import { LANGUAGES, LANGUAGE_CODES } from '../../src/shared/languages.js';
import type { AnalysisView, FindingView, QuestionSummary } from '../../src/shared/questions.js';
import type { PromptEntry, PromptPage, PromptValues } from '../../src/shared/prompts.js';
import { SUPPLIED } from '../../src/server/questions/supplied.js';
import { bodyOf, stateOf } from '../../src/client/questions/draft.js';
import type { QuestionFormData } from '../../src/shared/questionForm.js';
import { appOf, noCheck } from '../helpers/appOf.js';

/** Saved and supplied prompts (#111), over the HTTP API with a fake model gateway. */

fs.writeFileSync(
  process.env.CONFIG_PATH!,
  patchedConfig([
    ["readerModel: ''", 'readerModel: test/reader'],
    ["reconcilerModel: ''", 'reconcilerModel: test/reconciler'],
  ]),
);

let db: Pipeline['db'];
let startRun: Pipeline['startRun'];
let llm: Pipeline['llm'];
let app: FastifyInstance;

interface Sent {
  question: string;
  answerLanguage: string;
  columns: { name: string; values?: string[] }[];
  posts?: { post: number; text: string }[];
}
let readerCalls: { user: Sent; system: string; model: string }[] = [];
let reconcilerCalls: { user: Sent; system: string }[] = [];
let values: (column: string) => string = () => '';
/** Whether the reconciler's one statement names every finding it was given. */
let namesAll = false;

const usage = { inputTokens: 100, outputTokens: 30, costUsd: 0.001 };
const words = (seed: number) => Array.from({ length: 20 }, (_, i) => createHash('sha256').update(`${seed}.${i}`).digest('hex').slice(0, 6)).join(' ');
const world: World = {
  channels: { alpha: channel('1', 'alpha', 'Alpha'), arabic: channel('2', 'arabic', 'Arabic'), russian: channel('3', 'russian', 'Russian') },
  similar: { alpha: [], arabic: [], russian: [] },
  posts: {
    alpha: Array.from({ length: 4 }, (_, i) => ({ text: `Statement ${i} ${words(i)}`, views: 1000 })),
    arabic: ['قال المجلس إن الجسر الجديد سيفتح في الربيع لجميع السكان في المدينة وإنه آمن'].map((text) => ({ text, views: 1000 })),
    russian: ['Совет сообщил, что новый мост через реку откроют весной для всех жителей города', 'Мэр Арне Келлер выступил против платы за проезд, он сказал это вчера на площади', 'Рыбаки требуют, чтобы северный порт не закрывали зимой, как это было раньше'].map(
      (text) => ({ text, views: 1000 }),
    ),
  },
};

beforeAll(async () => {
  ({ db, llm, startRun } = await loadPipeline());
  const { registerQuestions } = await import('../../src/server/questions/routes.js');
  const { registerFindings } = await import('../../src/server/questions/findingRoutes.js');
  const { registerQuestionForm } = await import('../../src/server/questions/formRoutes.js');
  const { registerPrompts } = await import('../../src/server/api/prompts.js');
  const { registerTrials } = await import('../../src/server/questions/trialRoutes.js');
  app = appOf(registerQuestions(noCheck), registerFindings, registerQuestionForm, registerPrompts, registerTrials);
  (await import('../../src/server/secrets.js')).setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
  setWorld(world);
  const fallback = vi.mocked(llm.chat).getMockImplementation()!;
  vi.mocked(llm.chat).mockImplementation(async (opts) => {
    if (opts.model === 'test/reconciler') {
      reconcilerCalls.push({ user: JSON.parse(opts.user), system: opts.system! });
      // Nothing says the same; the request that writes names every finding of its groups where `namesAll`.
      const asked = JSON.parse(opts.user) as { groups?: { findings: number[] }[] };
      const findings = namesAll ? (asked.groups ?? []).flatMap((g) => g.findings ?? []) : [];
      return { model: opts.model, usage, text: JSON.stringify({ groups: [], names: [], sections: [{ title: '', statements: [{ text: 'A.', findings }] }] }) };
    }
    if (opts.model !== 'test/reader') return fallback(opts);
    const user = JSON.parse(opts.user) as Sent;
    readerCalls.push({ user, system: opts.system!, model: opts.model });
    const findings = user.posts!.map((p) => ({
      post: p.post,
      quote: wholeWords(p.text, 0, 20),
      translation: 'T',
      values: Object.fromEntries(user.columns.map((c) => [c.name, values(c.name)])),
    }));
    return { model: opts.model, usage, text: JSON.stringify({ findings }) };
  });
});

beforeEach(() => {
  readerCalls = [];
  reconcilerCalls = [];
  values = () => 'x';
  namesAll = false;
});

const call = async <T = Record<string, unknown>>(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object) => {
  const res = await app.inject({ method, url, payload });
  return { status: res.statusCode, body: res.json() as T & { error?: string } };
};

let count = 0;
const makeProject = (language: string, channels: string[]) =>
  db.createProject({
    name: `Harbour ${++count}`,
    brief: { description: 'd', answers: [], keywords: [], topicStatement: 'harbour life', coverage: ['walls'], sections: ['What happened'], sourceNote: '', filterRules: [] },
    seeds: channels.map((c) => world.channels[c]!).map(({ tgId, username, title, participants }) => ({ tgId, username, title, participants })),
    settings: { depth: 1, lookbackHours: 720, postsPerChannel: 100, maxChannelsTotal: 5, maxSimilarPerChannel: 5, language },
  });

async function walked(language = 'en', channels = ['alpha']) {
  const project = makeProject(language, channels);
  const run = await waitForRun(db, (await startRun(project.id)).runId);
  expect(run.status, run.error ?? '').toBe('done');
  readerCalls = []; // The run's digest has readers of its own.
  return { selectionId: run.selectionId!, projectId: project.id };
}

async function ask(selectionId: string, body: object) {
  const res = await call<{ runId: string; analysisId: string }>('POST', `/api/selections/${selectionId}/analyses`, body);
  expect(res.status, JSON.stringify(res.body)).toBe(202);
  const run = await waitForRun(db, res.body.runId);
  expect(run.status, run.error ?? '').toBe('done');
  return res.body.analysisId;
}

const analysisOf = async (id: string) => (await call<{ analysis: AnalysisView }>('GET', `/api/analyses/${id}`)).body.analysis;
const findingsOf = async (id: string) => (await call<{ findings: FindingView[] }>('GET', `/api/analyses/${id}/findings`)).body.findings;
const prompts = async () => (await call<{ prompts: PromptEntry[] }>('GET', '/api/prompts')).body.prompts;
const page = async (id: string) => (await call<PromptPage>('GET', `/api/prompts/${id}`)).body;
const save = (body: object) => call<{ prompt: PromptEntry }>('POST', '/api/prompts', body);
const saved = async (body: object) => {
  const res = await save(body);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.prompt;
};

const MINE: PromptValues = { question: 'Who speaks about the wall?', columns: [{ name: 'Side', description: 'which side', type: 'list', values: ['for', 'against'] }] };
const positions = SUPPLIED[0]!;

describe('the list of prompts', () => {
  it('has the supplied ones, which are not stored', async () => {
    const list = await prompts();
    expect(list.filter((p) => p.kind === 'supplied').map((p) => [p.id, p.name, p.wording, p.description])).toEqual(
      SUPPLIED.map((p) => [p.id, p.name, p.wording, p.description]),
    );
  });

  it('saves, changes and deletes a prompt; what is left at the default is not stored', async () => {
    const made = await saved({ name: 'Wall', values: MINE });
    expect(made).toMatchObject({ kind: 'saved', name: 'Wall', wording: null, copiedFrom: null });
    expect(Object.keys(made.values).sort()).toEqual(['columns', 'question']);
    const changed = await call<{ prompt: PromptEntry }>('PATCH', `/api/prompts/${made.id}`, { values: { ...MINE, language: 'fr', partChars: 500 } });
    expect(changed.status).toBe(200);
    expect(changed.body.prompt.values).toMatchObject({ language: 'fr', partChars: 500 });
    expect((await call('DELETE', `/api/prompts/${made.id}`)).status).toBe(200);
    expect((await prompts()).map((p) => p.id)).not.toContain(made.id);
    expect((await call('GET', `/api/prompts/${made.id}`)).status).toBe(404);
  });

  it('refuses a name that is taken, a supplied one too, and what the form would refuse', async () => {
    await saved({ name: 'Harbour wall', values: MINE });
    for (const name of ['harbour  WALL', positions.name, positions.name.toUpperCase().replace(' ', '  ')]) {
      const res = await save({ name, values: MINE });
      expect([res.status, res.body.error]).toEqual([409, 'Another prompt already has this name.']);
    }
    expect((await save({ name: ' ', values: MINE })).status).toBe(400);
    const two = { ...MINE, columns: [{ name: 'a' }, { name: 'A' }] };
    expect((await save({ name: 'Other', values: two })).body.error).toBe('Two columns have the same name.');
    const other = await saved({ name: 'Other', values: MINE });
    expect((await call('PATCH', `/api/prompts/${other.id}`, { name: 'Harbour Wall' })).status).toBe(409);
    expect((await call('PATCH', `/api/prompts/${other.id}`, { name: 'OTHER' })).status).toBe(200);
    expect((await call('PATCH', `/api/prompts/${positions.id}`, { name: 'Mine' })).status).toBe(400);
    expect((await call('DELETE', `/api/prompts/${positions.id}`)).status).toBe(400);
  });

  it('shows how a copy differs from the supplied original in its current wording, and goes back', async () => {
    const copy = await saved({ name: 'My positions', copyOf: positions.id });
    expect(copy.copiedFrom).toEqual({ id: positions.id, name: positions.name, wording: positions.wording, improved: false });
    expect((await page(copy.id)).differences).toEqual([]);
    // A copy of the copy still knows the original it comes from.
    expect((await saved({ name: 'My positions again', copyOf: copy.id })).copiedFrom).toEqual(copy.copiedFrom);
    await call('PATCH', `/api/prompts/${copy.id}`, { values: { ...copy.values, question: 'Who wants the wall?', partChars: 900 } });
    const shown = await page(copy.id);
    expect(shown.differences.map((d) => d.key)).toEqual(['question', 'partChars']);
    expect(shown.differences[0]).toMatchObject({ original: positions.values.question, yours: 'Who wants the wall?' });

    // The original was improved since the copy was made: the stored number is older than today's.
    const { getDb } = await import('../../src/server/sqlite.js');
    getDb().prepare('UPDATE prompts SET copied_wording = 0 WHERE id = ?').run(copy.id);
    expect((await page(copy.id)).prompt.copiedFrom).toMatchObject({ wording: 0, improved: true });

    const back = await call<{ prompt: PromptEntry }>('POST', `/api/prompts/${copy.id}/original`);
    expect(back.body.prompt).toMatchObject({ name: 'My positions', copiedFrom: { wording: positions.wording, improved: false } });
    expect((await page(copy.id)).differences).toEqual([]);
  });
});

describe('a copy of a prompt about comments', () => {
  it('is about comments too, so that the form treats both alike', async () => {
    expect((await saved({ name: 'My reactions', copyOf: 'reaction' })).needsComments).toBe(true);
    expect((await saved({ name: 'My timeline', copyOf: 'timeline' })).needsComments).toBeUndefined();
  });
});

describe('a supplied prompt’s own instructions for the answer', () => {
  it('reach the request that writes, from the form and by “Write the answer again”', async () => {
    const { selectionId } = await walked();
    const timeline = SUPPLIED.find((p) => p.id === 'timeline')!;
    const { form } = (await call<{ form: QuestionFormData }>('GET', `/api/selections/${selectionId}/question-form`)).body;
    // What the form sends once the prompt is chosen.
    const state = stateOf((await page(timeline.id)).prompt.values, form, { prompt: timeline.id });
    const id = await ask(selectionId, bodyOf(state, form));
    const writing = () => reconcilerCalls.filter((c) => 'posts' in c.user).map((c) => c.system);
    const own = 'Tell the events in the order they happened, by their “when”, and name the day of each.';
    expect(writing()).toEqual([expect.stringContaining(own)]);

    reconcilerCalls = [];
    const again = await call<{ runId: string }>('POST', `/api/analyses/${id}/rewrite`);
    await waitForRun(db, again.body.runId);
    expect(writing()).toEqual([expect.stringContaining(own)]);
  });
});

describe('a result names its prompt and wording', () => {
  it('says the supplied prompt and its wording, and whether the form was changed', async () => {
    const { selectionId, projectId } = await walked();
    const asIs = await ask(selectionId, { ...positions.values, basedOn: { prompt: positions.id } });
    expect((await analysisOf(asIs)).prompt).toEqual({ id: positions.id, name: positions.name, wording: positions.wording, changedAt: null, changed: false });
    const changed = await ask(selectionId, { ...positions.values, question: 'Who wants the wall?', basedOn: { prompt: positions.id } });
    expect((await analysisOf(changed)).prompt).toMatchObject({ id: positions.id, changed: true });
    const none = await ask(selectionId, MINE);
    expect((await analysisOf(none)).prompt).toBeUndefined();
    const list = (await call<{ analyses: QuestionSummary[] }>('GET', `/api/projects/${projectId}/analyses`)).body.analyses;
    expect(list.map((a) => a.prompt?.name)).toEqual([undefined, positions.name, positions.name]);
    expect((await page(positions.id)).uses.map((u) => u.analysisId).sort()).toEqual([asIs, changed].sort());
  });

  it('keeps the result as it was when the prompt is renamed, changed or deleted, and it can be repeated', async () => {
    const { selectionId } = await walked();
    const prompt = await saved({ name: 'Kept', values: MINE });
    const first = await ask(selectionId, { ...MINE, basedOn: { prompt: prompt.id } });
    const before = await analysisOf(first);
    expect(before.prompt).toEqual({ id: prompt.id, name: 'Kept', wording: null, changedAt: prompt.changedAt, changed: false });
    const sent = readerCalls.map((c) => [c.user, c.system]);

    await call('PATCH', `/api/prompts/${prompt.id}`, { name: 'Renamed', values: { question: 'Something else?', columns: [] } });
    await call('DELETE', `/api/prompts/${prompt.id}`);
    expect(await analysisOf(first)).toEqual(before);

    const from = (await call<{ form: { from: { prompt: unknown; columns: PromptValues['columns']; question: string } } }>('GET', `/api/selections/${selectionId}/question-form?from=${first}`)).body.form.from;
    expect(from.prompt).toEqual(before.prompt);
    readerCalls = [];
    const again = await ask(selectionId, { question: from.question, columns: from.columns, basedOn: { analysis: first } });
    expect(readerCalls.map((c) => [c.user, c.system])).toEqual(sent);
    expect((await analysisOf(again)).prompt).toEqual(before.prompt);
  });

  it('refuses a prompt that is gone, and saves the question of an analysis', async () => {
    const { selectionId } = await walked();
    const res = await call('POST', `/api/selections/${selectionId}/analyses`, { ...MINE, basedOn: { prompt: 'prm_gone' } });
    expect([res.status, res.body.error]).toEqual([400, 'This prompt was deleted meanwhile. Your question is still in the form: ask again to ask it without the prompt.']);
    const id = await ask(selectionId, { ...MINE, partChars: 900 });
    const made = await saved({ name: 'From a result', fromAnalysis: id });
    expect(made.values).toEqual({ question: MINE.question, columns: expect.any(Array), partChars: 900 });
    const fromSupplied = await ask(selectionId, { ...positions.values, basedOn: { prompt: positions.id } });
    expect((await saved({ name: 'From a supplied result', fromAnalysis: fromSupplied })).copiedFrom).toMatchObject({ id: positions.id, wording: positions.wording });
  });
});

describe('the supplied prompts and the languages', () => {
  it.each(LANGUAGE_CODES)('ask readers and reconciler for %s, the project’s language', async (code) => {
    const { selectionId } = await walked(code);
    for (const p of SUPPLIED) {
      readerCalls = [];
      reconcilerCalls = [];
      await ask(selectionId, { ...p.values, basedOn: { prompt: p.id } });
      expect(readerCalls.length).toBeGreaterThan(0);
      for (const c of [...readerCalls, ...reconcilerCalls]) expect(c.user.answerLanguage).toBe(LANGUAGES[code].label);
    }
  });

  it('never ask for the language of the question, which is English, also with a project set to “auto”', async () => {
    const { selectionId } = await walked('auto');
    for (const body of [{ ...positions.values }, { ...positions.values, language: 'auto' }]) {
      readerCalls = [];
      await ask(selectionId, body);
      expect(readerCalls[0]!.user.answerLanguage).toMatch(/the language most of the posts are written in$/);
    }
    readerCalls = [];
    await ask(selectionId, MINE);
    expect(readerCalls[0]!.user.answerLanguage).toBe('the language of the question');
  });

  it('ask every reader and the reconciler for one language, whichever posts a part has', async () => {
    const { selectionId } = await walked('auto', ['arabic', 'russian']);
    const id = await ask(selectionId, { ...positions.values, partChars: 1, basedOn: { prompt: positions.id } });
    expect(readerCalls).toHaveLength(4);
    expect(reconcilerCalls.length).toBeGreaterThan(0);
    const asked = 'Russian, the language most of the posts are written in';
    for (const c of [...readerCalls, ...reconcilerCalls]) expect(c.user.answerLanguage).toBe(asked);
    expect((await analysisOf(id)).language).toBe(asked);

    // It was found out and not chosen: asking again, or a prompt made of it, still says “auto”.
    const form = (await call<{ form: { from: { language: string } } }>('GET', `/api/selections/${selectionId}/question-form?from=${id}`)).body.form;
    expect(form.from.language).toBe('auto');
    expect((await saved({ name: 'From mixed posts', fromAnalysis: id })).values.language).toBeUndefined();
    const again = await ask(selectionId, { ...positions.values, partChars: 1, language: 'auto', basedOn: { analysis: id } });
    expect((await analysisOf(again)).prompt).toEqual((await analysisOf(id)).prompt);
  });

  it('are tried in the language of the whole selection, and the full run after it names the prompt', async () => {
    const { selectionId } = await walked('auto', ['arabic', 'russian']);
    const body = { ...positions.values, partChars: 1, basedOn: { prompt: positions.id } };
    const trial = await call<{ runId: string; trialId: string }>('POST', `/api/selections/${selectionId}/trials`, { ...body, draw: 1 });
    expect(trial.status, JSON.stringify(trial.body)).toBe(202);
    expect((await waitForRun(db, trial.body.runId)).status).toBe('done');
    const tried = readerCalls.map((c) => [c.user, c.system]);
    expect(tried).toHaveLength(4);
    readerCalls = [];
    const id = await ask(selectionId, body);
    expect(readerCalls.map((c) => [c.user, c.system])).toEqual(tried);
    expect((await analysisOf(id)).prompt).toMatchObject({ id: positions.id, name: positions.name });
  });

  it('are in the language of the cited posts, where a follow-up reads only those (#113)', async () => {
    const { selectionId } = await walked('auto', ['arabic', 'russian']);
    namesAll = true;
    const russian = await ask(selectionId, { ...positions.values, partChars: 1 });
    const findings = await findingsOf(russian);
    const arabic = findings.find((f) => f.channel === 'Arabic')!;
    // Only the answer's one finding is cited: the Arabic one.
    const others = findings.filter((f) => f.number !== arabic.number).map((f) => f.number);
    await call('POST', `/api/analyses/${russian}/findings/exclude`, { numbers: others });
    readerCalls = [];
    const id = await ask(selectionId, { ...positions.values, only: { kind: 'analysis', id: russian } });
    expect(readerCalls).toHaveLength(1);
    expect((await analysisOf(id)).language).toBe('Arabic, the language most of the posts are written in');
  });

  it('ask for the values of a list literally, and mark one that was translated', async () => {
    const { selectionId } = await walked('ru');
    values = (column) => (column === 'who says it' ? 'claimed by an opponent' : column === 'how firmly' ? 'твёрдо' : 'x');
    const id = await ask(selectionId, { ...positions.values, basedOn: { prompt: positions.id } });
    expect(readerCalls[0]!.user.columns.find((c) => c.name === 'who says it')!.values).toEqual(['says it', 'reported by others', 'claimed by an opponent', 'unclear']);
    expect(readerCalls[0]!.system).toContain('exactly as it stands in the list');
    const [finding] = await findingsOf(id);
    expect(finding!.values[4]).toEqual({ value: 'claimed by an opponent' });
    expect(finding!.values[3]).toEqual({ value: 'unclear', said: 'твёрдо' });
  });
});
