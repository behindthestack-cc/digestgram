import { describe, expect, it } from 'vitest';
import { DEFAULT_MODELS, HELP, oldPromptInput, oldPromptLanguage, parseAbArgs, renderReport, runWriterAb } from '../scripts/writerAb/ab.js';
import { oldWriterPrompts } from '../scripts/writerAb/oldWriterPrompt.js';
import type { DigestDoc } from '../src/shared/types.js';

/** The writer A/B script: arguments, the four variants, and the Markdown report. */

function doc(text: string): DigestDoc {
  return {
    title: 'Weekly digest title',
    subtitle: '',
    summary: 'A summary sentence for the window.',
    themes: [],
    sections: [{ id: 'what_happened', heading: 'What happened', blocks: [{ type: 'paragraph', text }] }],
    notable: [],
  };
}

describe('parseAbArgs', () => {
  it('requires --db', () => {
    expect(parseAbArgs(['--run', 'r1'])).toEqual({ ok: false, error: expect.stringContaining('--db') });
  });

  it('defaults the models and the output', () => {
    expect(parseAbArgs(['--db', 'copy.sqlite'])).toEqual({
      ok: true,
      args: { db: 'copy.sqlite', run: undefined, models: ['minimax/minimax-m4', 'deepseek/deepseek-v4.1-flash'], out: undefined },
    });
    expect(DEFAULT_MODELS).toEqual(['minimax/minimax-m4', 'deepseek/deepseek-v4.1-flash']);
  });

  it('reads --run, --models a,b and --out', () => {
    expect(parseAbArgs(['--db', 'c.sqlite', '--run', 'run_1', '--models', 'a/x, b/y', '--out', 'report.md'])).toEqual({
      ok: true,
      args: { db: 'c.sqlite', run: 'run_1', models: ['a/x', 'b/y'], out: 'report.md' },
    });
  });

  it('refuses unknown flags and empty model lists', () => {
    expect(parseAbArgs(['--db', 'c', '--bogus'])).toMatchObject({ ok: false });
    expect(parseAbArgs(['--db', 'c', '--models', ' , '])).toMatchObject({ ok: false });
  });

  it('tells the owner to point --db at a copy', () => {
    expect(HELP).toMatch(/--db <path>/);
    expect(HELP).toMatch(/copy/i);
  });
});


describe('runWriterAb and renderReport', () => {
  it('runs old and new prompt for each model, proofreads each, and reports metrics and the total cost', async () => {
    const calls: string[] = [];
    const result = await runWriterAb({
      models: ['a/one', 'b/two'],
      language: 'en',
      write: async (prompt, model) => {
        calls.push(`write:${prompt}:${model}`);
        const text = prompt === 'old' ? 'The bank raisd rates, according to Reuters. Reuters said markets fell.' : 'The bank raised rates. Markets fell.';
        return { doc: doc(text), usage: { inputTokens: 10, outputTokens: 5, costUsd: 0.01 } };
      },
      proofread: async (d) => {
        calls.push('proofread');
        return { doc: JSON.parse(JSON.stringify(d).replace('raisd', 'raised')), usage: { inputTokens: 4, outputTokens: 4, costUsd: 0.001 }, model: 'filter/model' };
      },
      spellChecker: { correct: (w) => w !== 'raisd' },
    });
    expect(calls.filter((c) => c.startsWith('write'))).toEqual(['write:old:a/one', 'write:new:a/one', 'write:old:b/two', 'write:new:b/two']);
    expect(calls.filter((c) => c === 'proofread')).toHaveLength(4);
    expect(result.totalCostUsd).toBeCloseTo(0.044, 6);

    const old = result.variants[0]!;
    expect(old).toMatchObject({ prompt: 'old', model: 'a/one' });
    expect(old.before?.spellingErrors).toBe(1);
    expect(old.after?.spellingErrors).toBe(0);
    expect(old.before?.metrics.attributions.perParagraph).toEqual([2]);

    const report = renderReport({ runId: 'run_1', models: ['a/one', 'b/two'], language: 'en', result });
    expect(report).toContain('# Writer A/B report');
    expect(report).toContain('run_1');
    expect(report).toContain('Total cost: $0.0440');
    expect(report).toMatch(/\| old \| a\/one \|/);
    expect(report).toMatch(/\| new \| b\/two \|/);
    expect(report).toMatch(/Agreement errors.*not measured/i);
    expect(report).toContain('Spelling errors before proofreading');
  });

  it('keeps going when one writer call fails, and reports it', async () => {
    const result = await runWriterAb({
      models: ['a/one'],
      language: 'en',
      write: async (prompt) => {
        if (prompt === 'old') throw new Error('boom');
        return { doc: doc('Markets fell.'), usage: { inputTokens: 1, outputTokens: 1, costUsd: 0.5 } };
      },
      proofread: async () => {
        throw new Error('proofreader down');
      },
      spellChecker: null,
    });
    expect(result.variants[0]!.error).toBe('boom');
    expect(result.variants[1]!.error).toBeUndefined();
    expect(result.variants[1]!.proofreadError).toBe('proofreader down');
    expect(result.totalCostUsd).toBeCloseTo(0.5, 6);
    const report = renderReport({ runId: 'r', models: ['a/one'], language: 'en', result });
    expect(report).toContain('boom');
    expect(report).toContain('proofreader down');
    expect(report).toMatch(/spelling.*not measured/i);
  });
});

describe('cost of an unusable proofreading answer', () => {
  it('counts the usage an error from the proofreading port carries', async () => {
    const result = await runWriterAb({
      models: ['a/one'],
      language: 'en',
      write: async () => ({ doc: doc('Markets fell.'), usage: { inputTokens: 1, outputTokens: 1, costUsd: 0.5 } }),
      proofread: async () => {
        throw Object.assign(new Error('not JSON'), { usage: { inputTokens: 1, outputTokens: 1, costUsd: 0.125 } });
      },
      spellChecker: null,
    });
    expect(result.variants[1]!.costUsd).toBeCloseTo(0.625, 6);
    expect(result.totalCostUsd).toBeCloseTo(1.25, 6);
  });
});

describe('cost of a writer call that failed after its repair round', () => {
  it('counts the usage the error from the write port carries', async () => {
    const result = await runWriterAb({
      models: ['a/one'],
      language: 'en',
      write: async (prompt) => {
        if (prompt === 'old') throw Object.assign(new Error('not a digest'), { usage: { inputTokens: 3, outputTokens: 3, costUsd: 0.25 } });
        return { doc: doc('Markets fell.'), usage: { inputTokens: 1, outputTokens: 1, costUsd: 0.5 } };
      },
      proofread: async (d) => ({ doc: d, usage: { inputTokens: 1, outputTokens: 1, costUsd: 0.125 }, model: 'f/m' }),
      spellChecker: null,
    });
    expect(result.variants[0]!.error).toBe('not a digest');
    expect(result.variants[0]!.costUsd).toBeCloseTo(0.25, 6);
    expect(result.totalCostUsd).toBeCloseTo(0.875, 6);
  });
});

describe('spelling is not measured only when there is no dictionary', () => {
  const failing = {
    models: ['a/one'],
    language: 'en',
    write: async () => {
      throw new Error('boom');
    },
    proofread: async () => {
      throw new Error('unused');
    },
  };

  it('does not blame a missing dictionary when every writer call failed', async () => {
    const result = await runWriterAb({ ...failing, spellChecker: { correct: () => true } });
    expect(result.spellingMeasured).toBe(true);
    expect(renderReport({ runId: 'r', models: ['a/one'], language: 'en', result })).not.toMatch(/no hunspell dictionary/);
  });

  it('says so when there is no dictionary', async () => {
    const result = await runWriterAb({ ...failing, spellChecker: null });
    expect(result.spellingMeasured).toBe(false);
    expect(renderReport({ runId: 'r', models: ['a/one'], language: 'de', result })).toMatch(/no hunspell dictionary for the digest language "de"/);
  });
});

describe('old prompt language note', () => {
  const noPorts = { models: [], write: async () => { throw new Error('x'); }, proofread: async () => { throw new Error('x'); }, spellChecker: null };
  const note = (oldLanguage: string, language: string) => `The old prompt detects only ru and en, so it asked for ${oldLanguage}; its figures are measured as ${language}.`;
  const base = { projectName: 'P', language: 'auto', windowFrom: 'a', windowTo: 'b', channels: [] };
  const posts = (text: string) => [{ key: 'k', channel: 'c', date: 0, views: 0, importance: 0, gist: '', text }];
  const asked = (language: string, text: string) => oldPromptLanguage(oldWriterPrompts({ ...base, language, description: 'D', topic: 'T', exclusions: '', posts: posts(text) }).system);

  it('names the language the old prompt asked for, when it differs from the one measured', async () => {
    const result = await runWriterAb({ ...noPorts, language: 'es' });
    expect(renderReport({ runId: 'r', models: [], language: 'es', oldLanguage: 'en', result })).toContain(note('en', 'es'));
    expect(renderReport({ runId: 'r', models: [], language: 'es', oldLanguage: 'es', result })).not.toContain('The old prompt detects only');
    expect(renderReport({ runId: 'r', models: [], language: 'ru', result })).not.toContain('The old prompt detects only');
  });

  it('reads the language from the frozen old prompt itself', () => {
    expect(asked('es', 'Hola')).toBe('es');
    expect(asked('auto', 'Правительство объявило')).toBe('ru');
    expect(asked('auto', 'The government said')).toBe('en');
  });

  it('on an "auto" Ukrainian bubble the old prompt asked for ru (the cyrillic rule), and the note says so', async () => {
    const result = await runWriterAb({ ...noPorts, language: 'uk' });
    const oldLanguage = asked('auto', 'Уряд учора оголосив, що ціни на енергію зростуть.');
    expect(oldLanguage).toBe('ru');
    expect(renderReport({ runId: 'r', models: [], language: 'uk', oldLanguage, result })).toContain(note('ru', 'uk'));
  });

  it('on "auto" Russian posts heavy with links the old prompt asked for en, and the note appears', async () => {
    const result = await runWriterAb({ ...noPorts, language: 'ru' });
    const links = 'https://www.php.net/releases/8.4/ https://github.com/php/php-src/pull/12345 https://wiki.php.net/rfc/property-hooks https://externals.io/message/123456 Вышел релиз.';
    const oldLanguage = asked('auto', links);
    expect(oldLanguage).toBe('en');
    expect(renderReport({ runId: 'r', models: [], language: 'ru', oldLanguage, result })).toContain(note('en', 'ru'));
  });
});

describe('oldPromptInput', () => {
  const base = { projectName: 'P', language: 'en', windowFrom: 'a', windowTo: 'b', channels: [], posts: [] };
  it('gives the old prompt the filter rules of a brief saved in the new shape as exclusions', () => {
    const input = oldPromptInput({ name: 'P', brief: { description: 'D', topicStatement: 'T', filterRules: ['Drop posts that sell ads', 'Drop memes'] } as never }, base);
    expect(input).toMatchObject({ description: 'D', topic: 'T', exclusions: 'Drop posts that sell ads; Drop memes' });
  });

  it('keeps reading the legacy exclusions of an old-shape brief', () => {
    const input = oldPromptInput({ name: 'P', brief: { description: 'D', exclusions: ['ads', 'memes'] } as never }, base);
    expect(input).toMatchObject({ topic: 'D', exclusions: 'ads; memes' });
  });
});
