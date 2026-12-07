import { describe, expect, it, vi } from 'vitest';
import { fixedChannels, fixedTexts, fixedTextsRu, fixedWindow, loadRealProjects, writerPosts } from './helpers/t0Oracle.js';
import { oldWriterPrompts } from '../scripts/writerAb/oldWriterPrompt.js';

/**
 * The writer oracles (spec #38, ticket #39). Two snapshot families, kept apart on purpose:
 *
 *  (a) writer-old-prompt.*: the output of the frozen "old writer prompt" module
 *      (scripts/writerAb/oldWriterPrompt.ts) for both rows. Permanent: no later ticket changes it.
 *  (b) writer-input.* and writer-prompts.*: today's live writer input and prompts for both rows,
 *      captured at the gateway boundary. #44 (T4b) compares against them; the writer tickets
 *      (#44, #45, #47) re-record them.
 */

type Recorded = { system?: string; user: string };
const recorded: Recorded[] = [];

vi.mock('../src/server/llm.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/server/llm.js')>();
  return {
    ...actual,
    chat: vi.fn(async (opts: Recorded) => {
      recorded.push(opts);
      return { text: '{}', usage: { inputTokens: 1, outputTokens: 1, costUsd: 0 }, model: 'oracle/model' };
    }),
  };
});

const asJson = (value: unknown) => JSON.stringify(value, null, 2) + '\n';
const snap = (name: string) => `./golden/t0/${name}.json`;

const projects = await loadRealProjects();
const { topicForProject } = await import('../src/server/pipeline/jev.js');
const { writeDigest } = await import('../src/server/pipeline/writer.js');
const { getConfig } = await import('../src/server/config.js');

const textSets = [
  { name: 'en-posts', texts: fixedTexts },
  { name: 'ru-posts', texts: fixedTextsRu },
];

/** The writer input exactly as the run builds it (src/server/pipeline/run.ts) for a project. */
function writerInputFor(project: (typeof projects)[number]['project'], texts: string[]) {
  const topic = topicForProject(project);
  return {
    reasoningEffort: project.settings.reasoningEffort,
    projectName: project.name,
    description: project.brief.description,
    topic: topic.topic,
    exclusions: topic.exclusions,
    language: project.settings.language || getConfig().digest.language,
    ...fixedWindow,
    channels: fixedChannels,
    posts: writerPosts(texts),
  };
}

describe.each(projects)('$label', ({ label, project }) => {
  describe.each(textSets)('$name', ({ name, texts }) => {
    const input = writerInputFor(project, texts);

    it('(a) the frozen old writer prompt output', async () => {
      await expect(asJson(oldWriterPrompts(input))).toMatchFileSnapshot(snap(`writer-old-prompt.${label}.${name}`));
    });

    it("(b) today's writer input", async () => {
      await expect(asJson(input)).toMatchFileSnapshot(snap(`writer-input.${label}.${name}`));
    });

    it("(b) today's writer system and user prompts, at the gateway boundary", async () => {
      recorded.length = 0;
      await writeDigest(input).catch(() => undefined); // the stub answers `{}`, which the writer rejects
      expect(recorded.length).toBeGreaterThanOrEqual(1);
      await expect(asJson({ system: recorded[0]!.system, user: recorded[0]!.user })).toMatchFileSnapshot(snap(`writer-prompts.${label}.${name}`));
    });

    // RETIRED by the first ticket that changes the writer (#44 T4b or #45 T2): delete this one
    // test then. The frozen copy must not follow the live writer, so nothing else here changes.
    it('at capture time the frozen copy produces exactly the live writer prompts', async () => {
      recorded.length = 0;
      await writeDigest(input).catch(() => undefined);
      expect({ system: recorded[0]!.system, user: recorded[0]!.user }).toEqual(oldWriterPrompts(input));
    });
  });
});
