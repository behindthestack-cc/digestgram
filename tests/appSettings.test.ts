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
}

const calls: ChatCall[] = [];
vi.mock('../src/server/llm.js', () => ({
  chat: vi.fn(async (opts: ChatCall) => {
    calls.push(opts);
    const isBrief = opts.user.includes('"answers"');
    return {
      text: isBrief
        ? '{"topicStatement":"t","exclusions":[],"keywords":["one"]}'
        : '{"questions":[{"id":"scope","question":"q","kind":"text"}],"keywords":["one"],"topicDraft":"d"}',
      model: 'mock',
      usage: { inputTokens: 0, outputTokens: 0, costUsd: 0 },
    };
  }),
  extractJson: (text: string) => JSON.parse(text),
}));

const { globalEffort, plannerEffort, readGlobalSettings, writeGlobalSettings } = await import(
  '../src/server/appSettings.js'
);
const { buildBrief, generateQuestionnaire } = await import('../src/server/planner.js');

beforeEach(() => {
  calls.length = 0;
  writeGlobalSettings({ reasoningEffort: null, plannerReasoningEffort: null });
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

describe('planner effort', () => {
  it('sends high effort for the questionnaire and the brief', async () => {
    await generateQuestionnaire('Channels about Laravel and PHP releases, packages and tooling.');
    await buildBrief({ description: 'd', answers: [{ question: 'q', answer: 'a' }], keywords: [] });
    expect(calls.map((c) => c.reasoningEffort)).toEqual(['high', 'high']);
  });

  it('follows the global setting when it changes', async () => {
    writeGlobalSettings({ plannerReasoningEffort: 'low' });
    await generateQuestionnaire('Channels about Laravel and PHP releases, packages and tooling.');
    expect(calls[0]?.reasoningEffort).toBe('low');
  });
});
