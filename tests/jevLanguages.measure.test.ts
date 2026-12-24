import { describe, expect, it } from 'vitest';
import { measuredArm, emptyAnswers, estimateCost, ledgerRow, ledgerTotal, measure, parseMeasureArgs, type Answers, type MeasurePorts } from '../scripts/jevLanguages/measure.js';
import { pickDisagreements, renderReport, thirdOpinion } from '../scripts/jevLanguages/report.js';
import type { UsablePost } from '../scripts/jevLanguages/sample.js';

/** The Jev language measurement end to end on made-up answers: what is asked, what is paid, what is reported. */

const brief = { topicStatement: 'The baking of bread and the ovens that are used for it', coverage: [], filterRules: [] };

/** 200 posts of two projects. Jev scores them 0 to 1; every post from 0.35 up is really relevant. */
const population: UsablePost[] = Array.from({ length: 200 }, (_, i) => {
  const relevance = i / 199;
  return {
    key: `p${i % 2}|c:${i}`,
    projectId: `p${i % 2}`,
    channel: 'Secret channel',
    text: `Secret text ${i}${i % 5 === 0 ? ' long'.repeat(300) : ''}`,
    stored: { relevance, signal: 0.6, kind: 'news', keep: relevance >= 0.55, reason: null },
  };
});
const relevanceOf = (text: string) => Number(/Secret text (\d+)/.exec(text)![1]) / 199;

function fakes(over: Partial<MeasurePorts> = {}) {
  const asked = { judge: [] as string[], jev: [] as { topic: string; posts: number }[], translate: [] as string[], translatePost: [] as string[] };
  const saved: Answers[] = [];
  const ledger: { what: string; model: string; calls: number; costUsd: number }[] = [];
  const ports: MeasurePorts = {
    judge: async (post) => {
      asked.judge.push(post.text);
      const relevant = relevanceOf(post.text) >= 0.35;
      return { verdict: { why: 'secret why', relevant, excluded: false, signal: 2, kind: 'news' }, costUsd: 0.001 };
    },
    askJev: async (posts, b) => {
      asked.jev.push({ topic: b.topicStatement, posts: posts.length });
      const verdicts = new Map(posts.map((p) => [p.key, { relevance: relevanceOf(p.text), signal: 0.6, kind: 'news', keep: true, reason: null }]));
      return { verdicts, calls: 1, costUsd: 0.002 };
    },
    translate: async (b, language) => {
      asked.translate.push(language);
      return { brief: { ...b, topicStatement: `[${language}] ${b.topicStatement}` }, costUsd: 0.003 };
    },
    translatePost: async (text) => {
      asked.translatePost.push(text);
      return { text: `English: ${text}`, costUsd: 0.0001 };
    },
    save: (answers) => void saved.push(structuredClone(answers)),
    charge: (row) => void ledger.push(row),
    ...over,
  };
  return { ports, asked, saved, ledger };
}

const options = { language: 'ru', posts: 100, seed: 1, judgeId: 'test/judge', jevModel: 'test/jev', budgetUsd: 1, concurrency: 4 };
const briefs = new Map([['p0', brief], ['p1', { ...brief, topicStatement: 'Домашняя выпечка хлеба' }]]);

describe('parseMeasureArgs', () => {
  it('needs a database, a language and a folder', () => {
    expect(parseMeasureArgs(['--language', 'fa', '--out', 'x'])).toMatchObject({ ok: false, error: expect.stringContaining('--db') });
    expect(parseMeasureArgs(['--db', 'c.sqlite', '--out', 'x'])).toMatchObject({ ok: false, error: expect.stringContaining('--language') });
    expect(parseMeasureArgs(['--db', 'c.sqlite', '--language', 'fa'])).toMatchObject({ ok: false, error: expect.stringContaining('--out') });
  });

  it('has defaults for the rest and refuses nonsense', () => {
    const base = ['--db', 'c.sqlite', '--language', 'fa', '--out', 'x'];
    expect(parseMeasureArgs(base)).toMatchObject({ ok: true, args: { posts: 300, seed: 1, maxUsd: 1, estimate: false, runs: undefined } });
    expect(parseMeasureArgs([...base, '--posts', '5', '--run', 'a,b', '--estimate'])).toMatchObject({ ok: true, args: { posts: 5, runs: ['a', 'b'], estimate: true } });
    expect(parseMeasureArgs([...base, '--posts', 'many'])).toMatchObject({ ok: false });
    expect(parseMeasureArgs([...base, '--bogus'])).toMatchObject({ ok: false });
  });
});

describe('the ledger', () => {
  it('adds up what earlier runs paid, so the limit holds for the folder', () => {
    const file = ['# Costs', '', ledgerRow({ at: '2030-01-01', language: 'fa', what: 'judge', model: 'a/b', calls: 3, costUsd: 0.25 }), ledgerRow({ at: '2030-01-02', language: 'ru', what: 'jev', model: 'a/b', calls: 3, costUsd: 0.0125 })].join('\n');
    expect(ledgerTotal(file)).toBeCloseTo(0.2625);
    expect(ledgerTotal('')).toBe(0);
  });
});

describe('measure', () => {
  it('judges each sampled post once and asks Jev with the criteria in both languages', async () => {
    const { ports, asked, ledger } = fakes();
    const result = await measure(population, briefs, options, emptyAnswers(), ports);
    expect(result.judged).toHaveLength(100);
    expect(asked.judge).toHaveLength(100);
    // One project's criteria are in English, the other's in Russian: each is translated once, into the other language.
    expect(asked.translate.sort()).toEqual(['en', 'ru']);
    expect(asked.jev.map((c) => c.topic).sort()).toEqual(['Домашняя выпечка хлеба', '[en] Домашняя выпечка хлеба', '[ru] The baking of bread and the ovens that are used for it', brief.topicStatement].sort());
    expect(Object.keys(result.judged[0]!.arms).sort()).toEqual(['english', 'own', 'stored', 'written']);
    // "written" is the answer to the criteria as the project has them, whichever language that is.
    for (const j of result.judged) expect(j.arms.written).toBe(j.post.projectId === 'p0' ? j.arms.english : j.arms.own);
    expect(ledger.reduce((sum, r) => sum + r.costUsd, 0)).toBeCloseTo(0.1 + 4 * 0.002 + 2 * 0.003);
  });

  it('pays for nothing twice: a bigger run asks only about the new posts', async () => {
    const answers = emptyAnswers();
    await measure(population, briefs, { ...options, posts: 10 }, answers, fakes().ports);
    const second = fakes();
    await measure(population, briefs, options, answers, second.ports);
    expect(second.asked.judge).toHaveLength(90);
    expect(second.asked.translate).toEqual([]);
    const third = fakes();
    await measure(population, briefs, options, answers, third.ports);
    expect(third.asked).toEqual({ judge: [], jev: [], translate: [], translatePost: [] });
    expect(third.ledger).toEqual([]);
  });

  it('stops before the budget is spent and measures the posts it has', async () => {
    const { ports, ledger } = fakes({
      judge: async () => ({ verdict: { why: '', relevant: true, excluded: false, signal: 2, kind: 'news' }, costUsd: 0.01 }),
    });
    const result = await measure(population, briefs, { ...options, budgetUsd: 0.3 }, emptyAnswers(), ports);
    expect(result.stopped).toBe(true);
    expect(ledger.reduce((sum, r) => sum + r.costUsd, 0)).toBeLessThanOrEqual(0.3);
    expect(result.judged.length).toBeGreaterThan(5);
  });

  it('leaves out posts without a usable verdict, and records the cost when the judge fails for good', async () => {
    let n = 0;
    const some = fakes({ judge: async () => ({ verdict: n++ % 2 ? null : { why: '', relevant: true, excluded: false, signal: 2, kind: 'news' }, costUsd: 0.001 }) });
    expect((await measure(population, briefs, options, emptyAnswers(), some.ports)).judged).toHaveLength(50);

    let calls = 0;
    const broken = fakes({
      judge: async () => {
        if (++calls > 3) throw new Error('no such model');
        return { verdict: { why: '', relevant: true, excluded: false, signal: 2, kind: 'news' }, costUsd: 0.001 };
      },
    });
    await expect(measure(population, briefs, options, emptyAnswers(), broken.ports)).rejects.toThrow('no such model');
    expect(broken.ledger.at(-1)).toMatchObject({ what: 'judge', costUsd: 0.003 });

    const untranslated = fakes({
      translate: async () => {
        throw Object.assign(new Error('not usable'), { usage: { inputTokens: 1, outputTokens: 1, costUsd: 0.004 } });
      },
    });
    await expect(measure(population, briefs, options, emptyAnswers(), untranslated.ports)).rejects.toThrow('not usable');
    expect(untranslated.ledger.at(-1)).toMatchObject({ what: 'translate the criteria', costUsd: 0.004 });
  });

  it('asks Jev about the posts in English too when a translator is named, with the criteria in English', async () => {
    const answers = emptyAnswers();
    const { ports, asked, ledger } = fakes();
    const result = await measure(population, briefs, { ...options, translator: 'test/translator' }, answers, ports);
    expect(asked.translatePost).toHaveLength(100);
    expect(result.judged).toHaveLength(100);
    expect(result.judged.every((j) => j.arms.translated !== undefined)).toBe(true);
    expect(asked.jev.map((c) => c.topic).filter((t) => t === brief.topicStatement || t.startsWith('[en]'))).toHaveLength(4);
    expect(ledger).toContainEqual({ what: 'translate the posts', model: 'test/translator', calls: 100, costUsd: expect.closeTo(0.01) });
    const text = renderReport({ language: 'ru', population, result, limits: { relevanceThreshold: 0.55, minSignal: 0.35 }, judgeId: 'j', jevModel: 'm', cutAt: 900, main: 'stored', third: null, draws: 20 });
    expect(text).toContain('| translated |');

    const again = fakes();
    await measure(population, briefs, { ...options, translator: 'test/translator' }, answers, again.ports);
    expect(again.ledger).toEqual([]);
  });

  it('counts a post that a filter rule names as not relevant', async () => {
    const { ports } = fakes({ judge: async () => ({ verdict: { why: '', relevant: true, excluded: true, signal: 2, kind: 'news' }, costUsd: 0 }) });
    const result = await measure(population, briefs, options, emptyAnswers(), ports);
    expect(result.judged.every((j) => !j.relevant)).toBe(true);
  });
});

describe('the report', () => {
  const report = async () => {
    const result = await measure(population, briefs, options, emptyAnswers(), fakes().ports);
    return { result, text: renderReport({ language: 'ru', population, result, limits: { relevanceThreshold: 0.55, minSignal: 0.35 }, judgeId: 'test/judge', jevModel: 'test/jev', cutAt: 900, main: 'stored', third: null, draws: 50 }) };
  };

  it('recommends the threshold the rule asks for', async () => {
    // Relevant from 0.35 up, kept from 0.55 up: 20 of 65 hundredths are missed, just under a third.
    expect((await report()).text).toMatch(/Keep the default of 0\.55/);
  });

  it('names no post, channel or project', async () => {
    const { text } = await report();
    expect(text).not.toMatch(/secret/i);
    expect(text).not.toMatch(/\bp0\b|\bp1\b/);
    expect(text).toContain('Project A');
  });

  it('has a table over thresholds, the reasons, the arms and the cut posts', async () => {
    const { text } = await report();
    for (const heading of ['## Relevance threshold', '## Both thresholds', '## Default and recommendation', '## What loses the relevant posts', '## Criteria in English', '## Parts of the sample']) expect(text).toContain(heading);
    expect(text).not.toContain('undefined');
  });
});

describe('the answers a report measures', () => {
  it("are the stored runs' own when the model asked now is theirs", () => {
    expect(measuredArm('test/jev-1', ['test/jev-1', 'test/jev-1'])).toBe('stored');
  });

  it('are the new ones when a stored run used another model, whether the model came from --jev or the config', () => {
    expect(measuredArm('test/jev-2', ['test/jev-1'])).toBe('written');
    expect(measuredArm('test/jev-2', ['test/jev-2', 'test/jev-1'])).toBe('written');
  });
});

describe('disagreements for the third opinion', () => {
  it('picks both directions, says nothing about who said what, and reads the answers back', async () => {
    const result = await measure(population, briefs, options, emptyAnswers(), fakes().ports);
    const limits = { relevanceThreshold: 0.55, minSignal: 0.35 };
    const picked = pickDisagreements(result.judged, limits, 10, 1);
    expect(picked.length).toBe(10);
    expect(picked.every((d) => d.direction === 'missed')).toBe(true); // this made-up Jev never keeps an irrelevant post
    // An id belongs to the post, so answers stay valid when the sample or a verdict changes.
    expect(pickDisagreements(result.judged, limits, 5, 1).every((d) => picked.some((p) => p.id === d.id))).toBe(true);
    const opinion = thirdOpinion(result.judged, 'stored', limits, Object.fromEntries(picked.map((d, i) => [d.id, i < 8])));
    expect(opinion).toEqual({ missed: { read: 10, judgeRight: 8 }, irrelevantKept: { read: 0, judgeRight: 0 } });
  });
});

describe('estimateCost', () => {
  it('grows with the posts and the price', () => {
    const cheap = estimateCost(population.slice(0, 10), briefs, { prompt: 1, completion: 4 });
    expect(cheap).toBeGreaterThan(0);
    expect(estimateCost(population.slice(0, 20), briefs, { prompt: 1, completion: 4 })).toBeGreaterThan(cheap * 1.5);
    expect(estimateCost(population.slice(0, 10), briefs, { prompt: 2, completion: 8 })).toBeCloseTo(cheap * 2);
  });
});
