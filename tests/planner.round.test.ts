import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { appOf } from './helpers/appOf.js';

// The interview rounds and the interview summary through the HTTP API, gateway mocked (spec #38, #51).
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-round-'));
const real = fs.readFileSync(path.join(process.cwd(), 'config', 'config.yaml'), 'utf8');
process.env.CONFIG_PATH = path.join(tmp, 'config.yaml');
fs.writeFileSync(
  process.env.CONFIG_PATH,
  real
    .replace('./data/digestgram.sqlite', path.join(tmp, 'test.sqlite'))
    .replace('./data/telegram.session', path.join(tmp, 'telegram.session')),
);

const chatMock = vi.fn();
vi.mock('../src/server/llm.js', async (orig) => ({ ...(await orig<typeof import('../src/server/llm.js')>()), chat: chatMock }));

const { registerPlanner } = await import('../src/server/api/planner.js');
const { loadConfig } = await import('../src/server/config.js');

const reply = (text: string, costUsd = 0.02, onSubscription: { subscriptionTokens?: number } = {}) => ({ text, model: 'planner/m', usage: { inputTokens: 10, outputTokens: 5, costUsd, ...onSubscription } });
const q = (id: string, target: string, extra: Record<string, unknown> = {}) => ({
  id,
  question: `Question ${id}?`,
  kind: 'text',
  recommended: `rec ${id}`,
  target,
  ...extra,
});
const roundJson = (questions: unknown[]) => JSON.stringify({ questions });
const summaryJson = (extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    language: 'ru',
    topicStatement: 'Новости ИИ.',
    coverage: ['Релизы моделей', 'Исследования'],
    sections: ['Главное', 'Исследования', 'Прогноз'],
    filterRules: ['Исключать посты, которые являются рекламой.'],
    sourceNote: 'Каналы независимых аналитиков.',
    keywords: ['ai news'],
    ...extra,
  });

const description = 'Каналы про новости искусственного интеллекта и машинного обучения';
const lookup = {
  keywords: ['ai news'],
  factSheet: 'Сводка.',
  sources: [],
  channels: [{ tgId: '1', username: 'hub', title: 'Hub', participants: 10, verified: false, about: null, excerpts: ['Вышла новая модель, и это важно для рынка.'] }],
  searchCount: 2,
  costUsd: 0.05,
  warnings: [],
  model: 'planner/m',
};
const answered = (round: number, questions: ReturnType<typeof q>[], how = 'recommended') => ({
  questions,
  answers: questions.map((x) => ({ questionId: x.id, question: x.question, answer: x.recommended, round, how, target: x.target })),
  note: '',
});

describe('POST /api/planner/round', () => {
  let app: FastifyInstance;
  const post = (payload: unknown) => app.inject({ method: 'POST', url: '/api/planner/round', payload: payload as object });
  const next = (rounds: unknown[] = [], extra: Record<string, unknown> = {}) => post({ description, lookup, rounds, action: 'next', ...extra });
  const systemOf = (i: number) => chatMock.mock.calls[i]![0].system as string;
  const userOf = (i: number) => chatMock.mock.calls[i]![0].user as string;

  beforeAll(async () => {
    loadConfig();
    app = appOf(registerPlanner);
    await app.ready();
  });
  afterAll(() => app.close());
  beforeEach(() => chatMock.mockReset());

  it('rejects a malformed request', async () => {
    expect((await post({ description, lookup, rounds: [], action: 'sideways' })).statusCode).toBe(400);
    expect((await post({ lookup, rounds: [], action: 'next' })).statusCode).toBe(400);
  });

  it('leaves a silent channel out of both requests and of the detected language, whatever the page says of it', async () => {
    const now = Math.floor(Date.now() / 1000);
    // The hub posted today in Russian, the other channel a month ago in German.
    const [hub] = lookup.channels;
    const quiet = { ...hub!, tgId: '2', username: 'quiet', excerpts: ['Das ist ein alter Beitrag über die Häfen und die Schiffe, und er ist schon sehr lange her.'], lastPost: now - 30 * 86400, silent: false };
    const mixed = { ...lookup, channels: [quiet, { ...hub!, lastPost: now }] };
    const onlyQuiet = { ...lookup, channels: [quiet] };
    // A description without a word, so the recommendation shows whose excerpts the detector read.
    const wordless = '2026 2026 2026';
    chatMock.mockResolvedValueOnce(reply(roundJson([q('cov', 'brief.coverage')])));
    const body = (await post({ description: wordless, lookup: mixed, rounds: [], action: 'next' })).json();
    expect(userOf(0)).not.toContain('alter Beitrag');
    expect(userOf(0)).toContain('Вышла новая модель');
    expect(userOf(0)).not.toContain('lastPost');
    chatMock.mockResolvedValueOnce(reply(roundJson([q('cov', 'brief.coverage')])));
    const all = (await post({ description: wordless, lookup: onlyQuiet, rounds: [], action: 'next' })).json();
    expect(userOf(1)).toContain('alter Beitrag');
    expect([body.questions[0].recommended, all.questions[0].recommended]).toEqual(['ru', 'de']);
    chatMock.mockResolvedValueOnce(reply(summaryJson()));
    await post({ description, lookup: mixed, rounds: [], action: 'good_enough' });
    expect(userOf(2)).not.toContain('alter Beitrag');
  });

  it('round 1: the digest language is first, recommended by the detector, at most five questions', async () => {
    const six = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => q(id, 'brief.coverage'));
    chatMock.mockResolvedValueOnce(reply(roundJson(six)));
    const res = await next();
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body).toMatchObject({ done: false, round: 1, costUsd: 0.02 });
    expect(body.questions).toHaveLength(5);
    expect(body.questions[0]).toMatchObject({ target: 'settings.language', recommended: 'ru' });
    for (const x of body.questions) {
      expect(['text', 'choice', 'multi']).toContain(x.kind);
      expect(typeof x.recommended).toBe('string');
      expect(x.target).toBeTruthy();
    }
  });

  it('round 1: keeps the model language question and overrides its recommendation with the detected one', async () => {
    chatMock.mockResolvedValueOnce(reply(roundJson([q('lang', 'settings.language', { recommended: 'en' }), q('cov', 'brief.coverage')])));
    const body = (await next()).json();
    expect(body.questions.map((x: { id: string }) => x.id)).toEqual(['lang', 'cov']);
    expect(body.questions[0].recommended).toBe('ru');
  });

  it('uses the planner effort and states the planner rules', async () => {
    chatMock.mockResolvedValueOnce(reply(roundJson([q('cov', 'brief.coverage')])));
    await next();
    expect(chatMock.mock.calls[0]![0]).toMatchObject({ json: true, reasoningEffort: 'high' });
    const sys = systemOf(0);
    expect(sys).toMatch(/facts/i);
    expect(sys).toMatch(/own answer/i);
    expect(sys).toMatch(/doesnt_matter/);
    expect(sys).toMatch(/note/i);
    expect(sys).toMatch(/language of the description/i);
    expect(sys).toMatch(/time window|lookback/i);
    expect(sys).toMatch(/vague|mixed languages|more than five/i);
  });

  it('later rounds read the previous answers, how they were given and the round note', async () => {
    const r1 = answered(1, [q('lang', 'settings.language'), q('cov', 'brief.coverage')]);
    r1.answers[1] = { ...r1.answers[1]!, answer: 'моделі та чипи', how: 'own' };
    r1.note = 'не про крипто';
    chatMock.mockResolvedValueOnce(reply(roundJson([q('x', 'brief.sections')])));
    const body = (await next([r1])).json();
    expect(body).toMatchObject({ done: false, round: 2 });
    expect(userOf(0)).toContain('моделі та чипи');
    expect(userOf(0)).toContain('"own"');
    expect(userOf(0)).toContain('не про крипто');
    // Only the first round asks for the language.
    expect(body.questions[0].target).toBe('brief.sections');
  });

  it('one repair round on bad JSON, then an error response', async () => {
    chatMock.mockResolvedValueOnce(reply('nope')).mockResolvedValueOnce(reply(roundJson([q('cov', 'brief.coverage')])));
    expect((await next()).statusCode).toBe(200);
    expect(chatMock).toHaveBeenCalledTimes(2);

    chatMock.mockReset();
    chatMock.mockResolvedValue(reply('still not json'));
    const bad = await next();
    expect(bad.statusCode).toBe(502);
    expect(chatMock).toHaveBeenCalledTimes(2);
  });

  it('a question with an unknown target is a schema failure', async () => {
    chatMock.mockResolvedValue(reply(roundJson([q('d', 'settings.depth')])));
    expect((await next()).statusCode).toBe(502);
  });

  it('after round 4 the endpoint returns done with the summary and asks no more questions', async () => {
    const rounds = [1, 2, 3, 4].map((n) => answered(n, [q(`q${n}`, 'context')]));
    chatMock.mockResolvedValueOnce(reply(summaryJson()));
    const body = (await next(rounds)).json();
    expect(chatMock).toHaveBeenCalledTimes(1);
    expect(body).toMatchObject({ done: true, costUsd: 0.02 });
    expect(body.summary).toMatchObject({
      language: 'ru',
      topicStatement: 'Новости ИИ.',
      coverage: ['Релизы моделей', 'Исследования'],
      sourceNote: 'Каналы независимых аналитиков.',
      keywords: ['ai news'],
    });
    expect(body.summary.sections).toHaveLength(3);
    expect(body.summary.filterRules).toEqual(['Исключать посты, которые являются рекламой.']);
  });

  it('summary: planner effort, coverage kept whole, written from the lookup', async () => {
    const rounds = [answered(1, [q('lang', 'settings.language', { recommended: 'ru' })])];
    chatMock.mockResolvedValueOnce(reply(summaryJson({ coverage: ['1', '2', '3', '4', '5', '6'] })));
    const res = await post({ description, lookup, rounds, action: 'good_enough' });
    expect(chatMock.mock.calls[0]![0]).toMatchObject({ json: true, reasoningEffort: 'high' });
    expect(res.json().summary.coverage).toEqual(['1', '2', '3', '4', '5', '6']);
    expect(userOf(0)).toContain('Сводка.');
    expect(userOf(0)).toContain('Hub');
    expect(systemOf(0)).toContain('Исключать посты, которые');
    expect(systemOf(0)).toMatch(/digest language/i);
  });

  it('good enough takes the open round recommendations as its answers', async () => {
    const open = { questions: [q('cov', 'brief.coverage', { recommended: 'модели; чипы' })], answers: [], note: '' };
    chatMock.mockResolvedValueOnce(reply(summaryJson()));
    const body = (await post({ description, lookup, rounds: [open], action: 'good_enough' })).json();
    expect(body.done).toBe(true);
    expect(userOf(0)).toContain('модели; чипы');
    expect(userOf(0)).toContain('"recommended"');
  });

  it('a summary needs three to five sections: fewer is repaired once', async () => {
    chatMock
      .mockResolvedValueOnce(reply(summaryJson({ sections: ['Одна'] })))
      .mockResolvedValueOnce(reply(summaryJson()));
    const body = (await post({ description, lookup, rounds: [], action: 'good_enough' })).json();
    expect(chatMock).toHaveBeenCalledTimes(2);
    expect(body.summary.sections).toHaveLength(3);
  });

  it('a summary language outside the table is a failure, built without the planner', async () => {
    chatMock.mockResolvedValue(reply(summaryJson({ language: 'klingon' })));
    const rounds = [answered(1, [q('cov', 'brief.coverage', { recommended: 'модели\nчипы' }), q('f', 'brief.filterRules', { recommended: 'реклама' })])];
    const body = (await post({ description, lookup, rounds, action: 'good_enough' })).json();
    expect(body.summary).toMatchObject({
      topicStatement: description,
      coverage: ['модели', 'чипы'],
      filterRules: ['реклама'],
      sections: [],
      sourceNote: '',
      language: 'ru',
    });
    expect(body.builtWithoutPlanner).toBe(true);
  });

  it('a correction round is allowed once, even after the cap', async () => {
    const rounds = [1, 2, 3, 4].map((n) => answered(n, [q(`q${n}`, 'context')]));
    chatMock.mockResolvedValueOnce(reply(summaryJson({ topicStatement: 'Исправлено.' })));
    const res = await post({ description, lookup, rounds, action: 'correct', correction: 'Только чипы' });
    expect(res.json()).toMatchObject({ done: true, summary: { topicStatement: 'Исправлено.' } });
    expect(userOf(0)).toContain('Только чипы');
    expect(chatMock.mock.calls[0]![0].reasoningEffort).toBe('high');

    const again = await post({
      description,
      lookup,
      rounds: [...rounds, { questions: [], answers: [], note: '', correction: 'Только чипы' }],
      action: 'correct',
      correction: 'Ещё раз',
    });
    expect(again.statusCode).toBe(400);
    expect((await post({ description, lookup, rounds, action: 'correct' })).statusCode).toBe(400);
  });

  it('with the planner unreachable: one simple static round, then a summary built from the answers', async () => {
    const offline = { ...lookup, model: null, channels: [] };
    const first = (await post({ description, lookup: offline, rounds: [], action: 'next' })).json();
    expect(chatMock).not.toHaveBeenCalled();
    expect(first.questions.map((x: { target: string }) => x.target)).toEqual(['settings.language', 'brief.coverage', 'brief.filterRules']);
    expect(first.questions[0].recommended).toBe('ru');
    expect(first.costUsd).toBe(0);

    const done = (await post({ description, lookup: offline, rounds: [answered(1, first.questions)], action: 'next' })).json();
    expect(chatMock).not.toHaveBeenCalled();
    expect(done).toMatchObject({ done: true, builtWithoutPlanner: true });
  });

  // ---------------------------------------------------------------- T11b: validation (#52)
  const own = (round: number, x: ReturnType<typeof q>, answer: string) => ({
    questions: [x],
    answers: [{ questionId: x.id, question: x.question, answer, round, how: 'own', target: x.target }],
    note: '',
  });
  const langQ = q('lang', 'settings.language', { kind: 'choice', recommended: 'ru' });

  it('a language own answer naming no known language leads the next round with an "I read this as" choice', async () => {
    chatMock.mockResolvedValueOnce(reply(roundJson([q('x', 'brief.sections')])));
    const body = (await next([own(1, langQ, 'klingon')])).json();
    const first = body.questions[0];
    expect(first).toMatchObject({ kind: 'choice', target: 'settings.language', recommended: 'ru' });
    expect(first.question).toMatch(/I read this as/);
    expect(first.options).toEqual(expect.arrayContaining(['en', 'ru', 'uk', 'es']));
    expect(body.questions.map((x: { id: string }) => x.id)).toContain('x');
  });

  it('a language own answer naming two languages is confirmed, never guessed', async () => {
    chatMock.mockResolvedValueOnce(reply(roundJson([])));
    const body = (await next([own(1, langQ, 'Spanish and French')])).json();
    expect(body.done).toBe(false);
    expect(body.questions[0]).toMatchObject({ target: 'settings.language', kind: 'choice' });
    expect(body.questions[0].question).toMatch(/I read this as/);
  });

  it('a language own answer with exactly one match is used in the summary', async () => {
    chatMock.mockResolvedValueOnce(reply(summaryJson({ language: 'en' })));
    const body = (await post({ description, lookup, rounds: [own(1, langQ, 'Deutsch')], action: 'good_enough' })).json();
    expect(userOf(0)).toContain('"digestLanguage": "de"');
    expect(body.summary.language).toBe('de');
  });

  it('a recommended language that is not a table code leaves a later language question without a recommendation', async () => {
    const r1 = answered(1, [q('c', 'brief.coverage')]);
    chatMock.mockResolvedValueOnce(reply(roundJson([q('l2', 'settings.language', { kind: 'choice', recommended: 'Spanish' })])));
    const body = (await next([r1])).json();
    expect(body.questions[0]).toMatchObject({ id: 'l2', recommended: '' });
  });

  it('more than five coverage topics make the next round ask to pick and rank five', async () => {
    const cov = q('cov', 'brief.coverage');
    const r1 = own(1, cov, 'a\nb\nc\nd\ne\nf');
    chatMock.mockResolvedValueOnce(reply(roundJson([q('x', 'brief.sections')])));
    const body = (await next([r1])).json();
    expect(body.questions[0]).toMatchObject({ target: 'brief.coverage', recommended: 'a\nb\nc\nd\ne' });
    expect(body.questions[0].question).toMatch(/five/i);
    // Answered: no further pick question.
    const pick = { ...body.questions[0] };
    const r2 = own(2, pick, 'f\na\nb\nc\nd');
    chatMock.mockResolvedValueOnce(reply(roundJson([q('y', 'brief.sections')])));
    const again = (await next([r1, r2])).json();
    expect(again.questions.map((x: { target: string }) => x.target)).toEqual(['brief.sections']);
  });

  it('at the round cap the summary keeps every coverage topic', async () => {
    const rounds = [own(1, q('cov', 'brief.coverage'), '1\n2\n3\n4\n5\n6\n7'), ...[2, 3, 4].map((n) => answered(n, [q(`q${n}`, 'context')]))];
    chatMock.mockResolvedValueOnce(reply(summaryJson({ coverage: ['1', '2', '3', '4', '5', '6', '7'] })));
    const body = (await next(rounds)).json();
    expect(chatMock).toHaveBeenCalledTimes(1);
    expect(body.summary.coverage).toEqual(['1', '2', '3', '4', '5', '6', '7']);

    chatMock.mockReset();
    chatMock.mockResolvedValue(reply('nope'));
    const fallback = (await next(rounds)).json();
    expect(fallback.builtWithoutPlanner).toBe(true);
    expect(fallback.summary.coverage).toHaveLength(7);
  });

  it('own filter-rule answers go to the summary call to be rewritten into drop-rule form', async () => {
    chatMock.mockResolvedValueOnce(reply(summaryJson()));
    await post({ description, lookup, rounds: [own(1, q('f', 'brief.filterRules'), 'no ads please')], action: 'good_enough' });
    expect(userOf(0)).toContain('no ads please');
    expect(userOf(0)).toContain('"target": "brief.filterRules"');
    expect(systemOf(0)).toMatch(/Rewrite every own answer for a "brief\.filterRules" question/);
  });

  it('the planner prompts carry the brief-check examples that name something visible in one post', async () => {
    chatMock.mockResolvedValueOnce(reply(roundJson([q('c', 'brief.coverage')])));
    await next();
    expect(systemOf(0)).toContain('Drop posts that repeat a claim without naming any source');
    expect(systemOf(0)).toMatch(/verifiable/);
    chatMock.mockResolvedValueOnce(reply(summaryJson()));
    await post({ description, lookup, rounds: [], action: 'good_enough' });
    expect(systemOf(1)).toContain('Drop posts that repeat a claim without naming any source');
    expect(systemOf(1)).toContain('Presos políticos');
    expect(systemOf(1)).toMatch(/never a perspective or stance/);
    expect(systemOf(1)).toContain('Renewal of the supreme court');
  });

  it('with the planner unreachable, an unclear language answer is confirmed before the summary; no cadence or depth is asked', async () => {
    const offline = { ...lookup, model: null, channels: [] };
    const first = (await post({ description, lookup: offline, rounds: [], action: 'next' })).json();
    const text = JSON.stringify(first.questions);
    expect(text).not.toMatch(/cadence|depth|how often|daily|weekly/i);
    expect(first.questions[1].question).toMatch(/one per line/i);
    const r1 = answered(1, first.questions);
    r1.answers[0] = { ...r1.answers[0]!, answer: 'klingon', how: 'own' };
    const second = (await post({ description, lookup: offline, rounds: [r1], action: 'next' })).json();
    expect(second).toMatchObject({ done: false, round: 2 });
    expect(second.questions[0].question).toMatch(/I read this as/);
    expect(chatMock).not.toHaveBeenCalled();
  });

  // ---------------------------------------------------------------- review fixes (#51, #52, #50)
  const dm = (round: number, x: ReturnType<typeof q>) => ({
    questions: [x],
    answers: [{ questionId: x.id, question: x.question, answer: '', round, how: 'doesnt_matter', target: x.target }],
    note: '',
  });

  it('a summary built without the planner counts Doesn\'t matter as the recommendation, for every target', async () => {
    chatMock.mockResolvedValue(reply('nope'));
    const rounds = [dm(1, q('cov', 'brief.coverage', { recommended: 'модели\nчипы' })), dm(2, q('f', 'brief.filterRules', { recommended: 'реклама' }))];
    const body = (await post({ description, lookup, rounds, action: 'good_enough' })).json();
    expect(body.builtWithoutPlanner).toBe(true);
    expect(body.summary.coverage).toEqual(['модели', 'чипы']);
    expect(body.summary.filterRules).toEqual(['реклама']);
  });

  it('coverage answered after the pick-and-rank answer is kept; multi answers and filter rules split alike', async () => {
    chatMock.mockResolvedValue(reply('nope'));
    const pick = { questions: [], answers: [{ questionId: 'coverage_pick', question: 'p', answer: 'a\nb\nc', round: 2, how: 'own', target: 'brief.coverage' }], note: '' };
    const early = own(1, q('cov', 'brief.coverage'), 'x\ny\nz\nw\nv\nu');
    const late = own(3, q('more', 'brief.coverage'), 'd; e');
    const rules = own(3, q('f', 'brief.filterRules'), 'ads; memes\njobs');
    const body = (await post({ description, lookup, rounds: [early, pick, { ...late, answers: [...late.answers, ...rules.answers] }], action: 'good_enough' })).json();
    expect(body.summary.coverage).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(body.summary.filterRules).toEqual(['ads', 'memes', 'jobs']);
  });

  it.each([
    ['on OpenRouter', 0.02, {}, undefined],
    ['on the Claude subscription', 0, { subscriptionTokens: 700 }, 1400],
  ])('a summary built without the planner reports what the calls cost %s', async (_source, usd, used, tokens) => {
    chatMock.mockResolvedValue(reply('nope', usd, used));
    const rounds = [answered(1, [q('cov', 'brief.coverage')])];
    const body = (await post({ description, lookup, rounds, action: 'good_enough' })).json();
    expect(body.builtWithoutPlanner).toBe(true);
    expect(body.costUsd).toBeCloseTo(usd * 2);
    expect(body.subscriptionTokens).toBe(tokens);
  });

  it('round 1 and follow-up rounds are phrased by the planner, in the language of the description', async () => {
    chatMock.mockResolvedValueOnce(reply(roundJson([q('lang', 'settings.language', { question: 'На каком языке писать дайджест?', kind: 'choice' }), q('x', 'brief.sections')])));
    await next();
    expect(systemOf(0)).toMatch(/Round 1 opens with the digest language question/);

    chatMock.mockReset();
    chatMock.mockResolvedValueOnce(reply(roundJson([q('language_confirm', 'settings.language', { question: 'Я понял это как испанский, верно?', kind: 'text', recommended: 'xx' }), q('x', 'brief.sections')])));
    const body = (await next([own(1, langQ, 'klingon')])).json();
    expect(systemOf(0)).toMatch(/mustOpenWith/);
    expect(userOf(0)).toContain('"mustOpenWith"');
    // The planner's wording is taken, the server's structure stays.
    expect(body.questions[0]).toMatchObject({ id: 'language_confirm', question: 'Я понял это как испанский, верно?', kind: 'choice', recommended: 'ru' });
    expect(body.questions[0].options).toContain('es');
  });

  it('repair requests carry the description and the reason the answer was rejected', async () => {
    chatMock.mockResolvedValueOnce(reply('nope')).mockResolvedValueOnce(reply(roundJson([q('c', 'brief.coverage')])));
    await next();
    const r1 = chatMock.mock.calls[1]![0].user as string;
    expect(r1).toContain(description);
    expect(r1).toContain('Your previous answer was rejected:');

    chatMock.mockReset();
    chatMock.mockResolvedValueOnce(reply('nope')).mockResolvedValueOnce(reply(summaryJson()));
    await post({ description, lookup, rounds: [], action: 'good_enough' });
    const r2 = chatMock.mock.calls[1]![0].user as string;
    expect(r2).toContain(description);
    expect(r2).toContain('Your previous answer was rejected:');
  });

  it('a question without a recommended answer is repaired, not accepted', async () => {
    const bad = JSON.stringify({ questions: [{ id: 'c', question: 'C?', kind: 'text', target: 'brief.coverage' }] });
    chatMock.mockResolvedValueOnce(reply(bad)).mockResolvedValueOnce(reply(roundJson([q('c', 'brief.coverage')])));
    expect((await next()).statusCode).toBe(200);
    expect(chatMock).toHaveBeenCalledTimes(2);
  });

  it('the summary prompt explains the correction and says filter rules, not exclusions', async () => {
    chatMock.mockResolvedValueOnce(reply(summaryJson()));
    await post({ description, lookup, rounds: [], action: 'correct', correction: 'Только чипы' });
    expect(systemOf(0)).toMatch(/"correction"[^\n]*Not quite[^\n]*Follow it over the answers/);
    expect(systemOf(0)).not.toMatch(/exclusion/i);
  });

  const edited = {
    language: 'ru',
    topicStatement: 'Моя правка.',
    coverage: ['Чипы'],
    sections: ['Один', 'Два', 'Три'],
    filterRules: ['Исключать посты с рекламой.'],
    sourceNote: 'Примечание.',
    keywords: ['ai'],
  };

  it('a correction starts from the edited summary it is sent, and an untouched edited field survives', async () => {
    chatMock.mockResolvedValueOnce(reply(summaryJson({ ...edited, coverage: ['Чипы', 'Модели'] })));
    const res = await post({ description, lookup, rounds: [], action: 'correct', correction: 'Добавь модели', summary: edited });
    expect(res.statusCode).toBe(200);
    expect(userOf(0)).toContain('"currentSummary"');
    expect(userOf(0)).toContain('Моя правка.');
    expect(systemOf(0)).toMatch(/currentSummary[^\n]*change only what the correction touches/i);
    expect(res.json().summary).toMatchObject({ topicStatement: 'Моя правка.', coverage: ['Чипы', 'Модели'] });
  });

  it('without a current summary the correction behaves as before', async () => {
    chatMock.mockResolvedValueOnce(reply(summaryJson()));
    await post({ description, lookup, rounds: [], action: 'correct', correction: 'Только чипы' });
    expect(userOf(0)).not.toContain('currentSummary');
  });

  it('a failing planner keeps the edited summary', async () => {
    chatMock.mockResolvedValue(reply('nope'));
    const body = (await post({ description, lookup, rounds: [], action: 'correct', correction: 'x', summary: edited })).json();
    expect(body.builtWithoutPlanner).toBe(true);
    expect(body.summary).toEqual(edited);
  });

  it('a Russian description gets its language question from the planner in Russian, kept as the first question', async () => {
    chatMock.mockResolvedValueOnce(reply(roundJson([q('lang', 'settings.language', { question: 'На каком языке писать дайджест?', kind: 'choice', recommended: 'ru' }), q('x', 'brief.sections')])));
    const body = (await next()).json();
    expect(body.questions[0].question).toBe('На каком языке писать дайджест?');
    expect(body.questions[0]).toMatchObject({ target: 'settings.language', recommended: 'ru' });
  });

  // ---------------------------------------------------------------- final review fixes (#38)
  it('the round prompt rules out a cadence question (a2)', async () => {
    chatMock.mockResolvedValueOnce(reply(roundJson([q('cov', 'brief.coverage')])));
    await next();
    expect(systemOf(0)).toContain('Never ask how often the digest runs; the schedule is set elsewhere.');
  });

  it('rejects an answer whose round is not a whole number from 1 (J6)', async () => {
    for (const round of [0, 1.5, -1]) {
      const r1 = answered(1, [q('cov', 'brief.coverage')]);
      r1.answers[0] = { ...r1.answers[0]!, round } as never;
      expect((await next([r1])).statusCode).toBe(400);
    }
    expect(chatMock).not.toHaveBeenCalled();
  });

  it('a failed round carries the cost of both paid calls in its 502 (c2)', async () => {
    chatMock.mockResolvedValue(reply('still not json', 0.03));
    const bad = await next();
    expect(bad.statusCode).toBe(502);
    expect(bad.json().costUsd).toBeCloseTo(0.06, 6);
  });

  it('a round whose attempts all came back empty carries their cost in its 502 (#63)', async () => {
    chatMock.mockRejectedValueOnce(Object.assign(new Error('empty response'), { usage: { inputTokens: 10, outputTokens: 5, costUsd: 0.24, subscriptionTokens: 900 } }));
    const bad = await next();
    expect(bad.statusCode).toBe(502);
    expect(bad.json().costUsd).toBeCloseTo(0.24, 6);
    expect(bad.json().subscriptionTokens).toBe(900);
  });

  it('a summary that falls back still reports what its failed attempts cost (#63)', async () => {
    const rounds = [answered(1, [q('lang', 'settings.language', { recommended: 'ru' })])];
    chatMock.mockRejectedValueOnce(Object.assign(new Error('empty response'), { usage: { inputTokens: 10, outputTokens: 5, costUsd: 0.24 } }));
    const body = (await post({ description, lookup, rounds, action: 'good_enough' })).json();
    expect(body).toMatchObject({ done: true, builtWithoutPlanner: true });
    expect(body.costUsd).toBeCloseTo(0.24, 6);
  });

  it('drops a recommendation that matches none of the question options (c4)', async () => {
    chatMock.mockResolvedValueOnce(
      reply(
        roundJson([
          q('lang', 'settings.language'),
          q('one', 'brief.coverage', { kind: 'choice', options: ['AI models', 'Chips'], recommended: 'AI; chips' }),
          q('many', 'brief.coverage', { kind: 'multi', options: ['AI models', 'Chips', 'Robots'], recommended: ['Chips', 'Quantum'] }),
          q('none', 'brief.coverage', { kind: 'multi', options: ['AI models', 'Chips'], recommended: ['Quantum'] }),
          q('ok', 'brief.coverage', { kind: 'choice', options: ['AI models', 'Chips'], recommended: 'Chips' }),
        ]),
      ),
    );
    const byId = Object.fromEntries((await next()).json().questions.map((x: { id: string }) => [x.id, x]));
    expect(byId.one.recommended).toBe('');
    expect(byId.many.recommended).toBe('Chips');
    expect(byId.none.recommended).toBe('');
    expect(byId.ok.recommended).toBe('Chips');
  });

  it('the static fallback round recommends the language of the description, not of the excerpts (c6)', async () => {
    const english = 'The government announced yesterday that energy prices will rise next quarter, while the opposition criticises the measure.';
    const offline = {
      ...lookup,
      model: null,
      channels: [{ ...lookup.channels[0]!, excerpts: [english, english] }],
    };
    const first = (await post({ description, lookup: offline, rounds: [], action: 'next' })).json();
    expect(first.questions[0]).toMatchObject({ target: 'settings.language', recommended: 'ru' });
  });

  describe('a correction accepts the summary as the editor can produce it', () => {
    const base = { language: 'ru', topicStatement: 'Моя правка.', coverage: ['Чипы'], sections: ['Один', 'Два', 'Три'], filterRules: [], sourceNote: '', keywords: [] };
    const correct = (summary: unknown) => post({ description, lookup, rounds: [], action: 'correct', correction: 'Добавь модели', summary });
    const cases: [string, Record<string, unknown>][] = [
      ['a planner-less summary with no sections', { ...base, sections: [] }],
      ['two sections', { ...base, sections: ['Один', 'Два'] }],
      ['six sections', { ...base, sections: ['1', '2', '3', '4', '5', '6'] }],
      ['no coverage at all', { ...base, coverage: [] }],
      ['a blank coverage row', { ...base, coverage: ['Чипы', '  ', ''] }],
    ];
    for (const [name, summary] of cases) {
      it(`${name}: 200, and the correction applies to the cleaned summary`, async () => {
        chatMock.mockReset();
        chatMock.mockResolvedValueOnce(reply(summaryJson()));
        const res = await correct(summary);
        expect(res.statusCode).toBe(200);
        expect(userOf(0)).toContain('Добавь модели');
        const sent = JSON.parse(userOf(0)).currentSummary;
        expect(sent.sections).toEqual((summary.sections as string[]).filter((x) => x.trim()));
        expect(sent.coverage).not.toContain('');
        expect(sent.coverage).not.toContain('  ');
      });
    }

    it('the planner-less fallback summary (no sections) goes back in a correction: 200', async () => {
      chatMock.mockReset();
      chatMock.mockResolvedValue(reply('nope'));
      const built = (await post({ description, lookup, rounds: [answered(1, [q('cov', 'brief.coverage')])], action: 'good_enough' })).json();
      expect(built.builtWithoutPlanner).toBe(true);
      expect(built.summary.sections).toEqual([]);
      chatMock.mockReset();
      chatMock.mockResolvedValueOnce(reply(summaryJson()));
      const res = await post({ description, lookup, rounds: [], action: 'correct', correction: 'Добавь модели', summary: built.summary });
      expect(res.statusCode).toBe(200);
      expect(res.json().builtWithoutPlanner).toBe(false);
    });

    it('a summary with a wrong type, or not an object, is a 400', async () => {
      expect((await correct({ ...base, coverage: 'Чипы' })).statusCode).toBe(400);
      expect((await correct({ ...base, topicStatement: 7 })).statusCode).toBe(400);
      expect((await correct('summary')).statusCode).toBe(400);
    });
  });
});
