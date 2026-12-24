import { describe, expect, it, vi } from 'vitest';
import { asJson, expectGoldenText, fixedTexts, loadRealProjects, storedRows } from './helpers/realProjectsOracle.js';

/**
 * The real-projects oracles (spec #38, ticket #39): today's behaviour for the two real local
 * projects, committed as goldens under tests/golden/real-projects/. Later tickets keep them or
 * re-record them on purpose, with scripts/capture-golden.ts; a missing golden fails.
 */

type Recorded = { model?: string; system?: string; user: string; temperature?: number; reasoningEffort?: string | null; json?: boolean; maxTokens?: number };
const recorded: Recorded[] = [];

// The gateway boundary: the model gateway's chat() is replaced, everything above it is real.
vi.mock('../src/server/llm.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/server/llm.js')>();
  return {
    ...actual,
    chat: vi.fn(async (opts: Recorded) => {
      recorded.push(opts);
      return { text: '{"items":[]}', usage: { inputTokens: 1, outputTokens: 1, costUsd: 0 }, model: 'oracle/model' };
    }),
  };
});

const projects = await loadRealProjects();
const { buildRequest } = await import('../src/server/pipeline/jev.js');
const { topicForProject } = await import('../src/server/pipeline/brief.js');
const { DIGEST_INSTRUCTIONS, digestTask } = await import('../src/server/pipeline/digestTask.js');
const { readParts } = await import('../src/server/readers/read.js');

describe('the real project fixtures', () => {
  it('keep their brief and settings exactly as stored', () => {
    for (const row of storedRows()) {
      const project = projects.find((p) => p.project.id === row.id)!.project;
      expect(JSON.stringify(project.brief)).toBe(row.brief_json);
      expect(JSON.stringify(project.settings)).toBe(row.settings_json);
      expect(project.name).toBe(row.name);
    }
  });
});

describe.each(projects)('$label', ({ label, project }) => {
  it("Jev's request for a fixed batch of posts", async () => {
    const topic = topicForProject(project);
    const req = buildRequest(
      fixedTexts.map((text, i) => ({ key: `fixed:${i + 1}`, channel: i % 2 === 0 ? 'Alpha' : 'Beta', text })),
      topic,
    );
    expectGoldenText(`jev-request.${label}.json`, asJson({ state: req.state, questions: req.questions }));
  });

  it("a reader's system and user prompts, at the gateway boundary", async () => {
    recorded.length = 0;
    const { topicStatement, coverage, filterRules } = topicForProject(project);
    const task = digestTask({
      model: 'test/reader', temperature: 0.1, reasoningEffort: 'low', instructions: DIGEST_INSTRUCTIONS, topicStatement, coverage, filterRules,
    });
    const posts = fixedTexts.map((text, i) => ({ postId: i + 1, channelTgId: '1', msgId: i + 1, channel: i % 2 === 0 ? 'Alpha' : 'Beta', date: 1741953600 + i * 60, text }));
    await readParts([posts], task, 1, { cancelled: () => false, charge: () => {}, sentAgain: () => {}, done: () => {} });
    expect(recorded).toHaveLength(1);
    expectGoldenText(`reader-prompts.${label}.json`, asJson(recorded[0]));
  });
});
