import { describe, expect, it, vi } from 'vitest';
import { fixedChannels, fixedTexts, fixedTextsRu, fixedWindow, loadRealProjects, storedRows, writerPosts } from './helpers/t0Oracle.js';

/**
 * The T0 oracles (spec #38, ticket #39): today's behaviour for the two real local projects,
 * committed as snapshots under tests/golden/t0/. Later tickets keep them or re-record them on
 * purpose. A missing snapshot is written on the first run; commit it.
 */

type Recorded = { model?: string; system?: string; user: string; temperature?: number; json?: boolean; maxTokens?: number };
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

const snap = (name: string) => `./golden/t0/${name}.json`;
const asJson = (value: unknown) => JSON.stringify(value, null, 2) + '\n';

const projects = await loadRealProjects();
const { topicForProject, buildRequest } = await import('../src/server/pipeline/jev.js');
const { filterWithLlm } = await import('../src/server/pipeline/llmFilter.js');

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
    await expect(asJson({ topic, state: req.state, questions: req.questions })).toMatchFileSnapshot(snap(`jev-request.${label}`));
  });

  it("the filter model's system and user prompts, at the gateway boundary", async () => {
    recorded.length = 0;
    await filterWithLlm(
      fixedTexts.map((text, i) => ({ key: `fixed:${i + 1}`, channel: i % 2 === 0 ? 'Alpha' : 'Beta', text, views: 1000 * (i + 1), signal: 0.5, relevance: 0.7 })),
      topicForProject(project),
    );
    expect(recorded).toHaveLength(1);
    await expect(asJson(recorded[0])).toMatchFileSnapshot(snap(`filter-prompts.${label}`));
  });
});
