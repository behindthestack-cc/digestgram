import { describe, expect, it } from 'vitest';
import { DEFAULT_MODELS, HELP, parseAbArgs, renderReport, runWriterAb } from '../scripts/writerAb/ab.js';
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

    const old = result.variants[0];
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
    expect(result.variants[0].error).toBe('boom');
    expect(result.variants[1].error).toBeUndefined();
    expect(result.variants[1].proofreadError).toBe('proofreader down');
    expect(result.totalCostUsd).toBeCloseTo(0.5, 6);
    const report = renderReport({ runId: 'r', models: ['a/one'], language: 'en', result });
    expect(report).toContain('boom');
    expect(report).toContain('proofreader down');
    expect(report).toMatch(/spelling.*not measured/i);
  });
});
