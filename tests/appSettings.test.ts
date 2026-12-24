import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// A throwaway config and database, so the test never touches the user's data.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'digestgram-settings-'));
const real = fs.readFileSync(path.join(process.cwd(), 'config', 'config.yaml'), 'utf8');
process.env.CONFIG_PATH = path.join(tmp, 'config.yaml');
fs.writeFileSync(
  process.env.CONFIG_PATH,
  real
    .replace('./data/digestgram.sqlite', path.join(tmp, 'test.sqlite'))
    .replace('./data/telegram.session', path.join(tmp, 'telegram.session')),
);

interface ChatCall {
  reasoningEffort?: string | null;
  user: string;
  system?: string;
}

const calls: ChatCall[] = [];
vi.mock('../src/server/llm.js', () => ({
  chat: vi.fn(async (opts: ChatCall) => {
    calls.push(opts);
    const system = opts.system ?? '';
    const round = '{"questions":[{"id":"cov","question":"q","kind":"text","recommended":"r","target":"brief.coverage"}]}';
    const summary = '{"language":"en","topicStatement":"t","coverage":[],"sections":["a","b","c"],"filterRules":[],"sourceNote":"","keywords":["one"]}';
    return {
      text: system.includes('You interview someone')
        ? round
        : system.includes('finished interview')
          ? summary
          : '{"keywords":["one"],"factSheet":"f"}',
      model: 'mock',
      usage: { inputTokens: 0, outputTokens: 0, costUsd: 0 },
    };
  }),
  extractJson: (text: string) => JSON.parse(text),
}));

const { globalEffort, plannerEffort, readGlobalSettings, writeGlobalSettings } = await import(
  '../src/server/appSettings.js'
);
const { lookupBubble } = await import('../src/server/planner.js');
const { runInterviewRound } = await import('../src/server/interview.js');

beforeEach(() => {
  calls.length = 0;
  writeGlobalSettings({ reasoningEffort: null, plannerReasoningEffort: null, readerReasoningEffort: null, reconcilerReasoningEffort: null });
});

describe('global reasoning effort', () => {
  it('falls back to config.yaml until the app overrides it', () => {
    expect(readGlobalSettings()).toMatchObject({
      reasoningEffort: 'low',
      plannerReasoningEffort: 'high',
      source: { reasoningEffort: 'yaml', plannerReasoningEffort: 'yaml' },
    });
    expect(globalEffort()).toBe('low');
    expect(plannerEffort()).toBe('high');
  });

  it('lets the app override a value and go back to the file', () => {
    const saved = writeGlobalSettings({ reasoningEffort: 'medium', plannerReasoningEffort: 'minimal' });
    expect(saved).toMatchObject({
      reasoningEffort: 'medium',
      plannerReasoningEffort: 'minimal',
      source: { reasoningEffort: 'app', plannerReasoningEffort: 'app' },
      yaml: { reasoningEffort: 'low', plannerReasoningEffort: 'high' },
    });
    expect(globalEffort()).toBe('medium');
    expect(plannerEffort()).toBe('minimal');

    const reset = writeGlobalSettings({ reasoningEffort: null });
    expect(reset.reasoningEffort).toBe('low');
    expect(reset.source.reasoningEffort).toBe('yaml');
    expect(reset.plannerReasoningEffort).toBe('minimal');
  });

  it('"none" means no reasoning field at all', () => {
    writeGlobalSettings({ reasoningEffort: 'none', plannerReasoningEffort: 'none' });
    expect(globalEffort()).toBeNull();
    expect(plannerEffort()).toBeNull();
  });
});

describe('the readers’ effort', () => {
  it('is low until the app says otherwise, and is not moved by the default effort', async () => {
    const { readerEffort } = await import('../src/server/appSettings.js');
    writeGlobalSettings({ reasoningEffort: 'high' });
    expect(readerEffort()).toBe('low');
    const saved = writeGlobalSettings({ readerReasoningEffort: 'medium' });
    expect(saved).toMatchObject({ readerReasoningEffort: 'medium', source: { readerReasoningEffort: 'app' }, yaml: { readerReasoningEffort: 'low' } });
    expect(readerEffort()).toBe('medium');
    expect(writeGlobalSettings({ readerReasoningEffort: 'none' }).readerReasoningEffort).toBe('none');
    expect(readerEffort()).toBeNull();
    expect(writeGlobalSettings({ readerReasoningEffort: null }).source.readerReasoningEffort).toBe('yaml');
  });
});

describe('the reconciler’s effort', () => {
  it('is low until the app says otherwise, and is not moved by the default effort', async () => {
    const { reconcilerEffort } = await import('../src/server/appSettings.js');
    writeGlobalSettings({ reasoningEffort: 'high' });
    expect(reconcilerEffort()).toBe('low');
    const saved = writeGlobalSettings({ reconcilerReasoningEffort: 'medium' });
    expect(saved).toMatchObject({ reconcilerReasoningEffort: 'medium', source: { reconcilerReasoningEffort: 'app' }, yaml: { reconcilerReasoningEffort: 'low' } });
    expect(reconcilerEffort()).toBe('medium');
    expect(writeGlobalSettings({ reconcilerReasoningEffort: 'none' }).reconcilerReasoningEffort).toBe('none');
    expect(reconcilerEffort()).toBeNull();
    expect(writeGlobalSettings({ reconcilerReasoningEffort: null }).source.reconcilerReasoningEffort).toBe('yaml');
  });
});

describe('planner effort', () => {
  it('sends high effort for the lookup, the round and the summary', async () => {
    const lookup = { keywords: [], factSheet: '', sources: [], channels: [], searchCount: 0, costUsd: 0, warnings: [], model: 'mock' };
    await lookupBubble('Channels about Laravel and PHP releases, packages and tooling.');
    await runInterviewRound({ description: 'Channels about Laravel and PHP releases', lookup, rounds: [], action: 'next' });
    await runInterviewRound({ description: 'Channels about Laravel and PHP releases', lookup, rounds: [], action: 'good_enough' });
    expect(calls.map((c) => c.reasoningEffort)).toEqual(['high', 'high', 'high']);
  });

  it('follows the global setting when it changes', async () => {
    writeGlobalSettings({ plannerReasoningEffort: 'low' });
    await lookupBubble('Channels about Laravel and PHP releases, packages and tooling.');
    expect(calls[0]?.reasoningEffort).toBe('low');
  });
});
