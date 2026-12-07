import { describe, expect, it, vi } from 'vitest';
import { asJson, expectGoldenText, fixedChannels, fixedTexts, fixedTextsRu, fixedWindow, loadRealProjects, writerPosts } from './helpers/realProjectsOracle.js';
import { oldTopicPair, oldWriterPrompts } from '../scripts/writerAb/oldWriterPrompt.js';

/**
 * The writer oracles (spec #38, ticket #39). Two snapshot families, kept apart on purpose:
 *
 *  (a) writer-old-prompt.*: the output of the frozen "old writer prompt" module
 *      (scripts/writerAb/oldWriterPrompt.ts) for both rows, fed by the frozen topic pair and an input
 *      built here from the stored project, independent of the live topic helper and of family (b).
 *      Permanent: no later ticket changes it.
 *  (b) writer-input.* (the test's frozen mirror of the writer input the run built before #44),
 *      writer-input-routed.* (the input buildWriterInput builds since #44) and writer-prompts.* (the
 *      live prompts, the only part captured at the gateway boundary; re-recorded by the writer
 *      tickets #44, #45, #47).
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

const projects = await loadRealProjects();
const { writeDigest, buildWriterInput } = await import('../src/server/pipeline/writer.js');
const { getConfig } = await import('../src/server/config.js');

const textSets = [
  { name: 'en-posts', texts: fixedTexts },
  { name: 'ru-posts', texts: fixedTextsRu },
];

/**
 * The writer input a run built before #44 (T4b), frozen: the description and the exclusions went in.
 * writer-input.* pins this "before"; writer-input-routed.* is the new input of buildWriterInput.
 */
function legacyWriterInputFor(project: (typeof projects)[number]['project'], texts: string[]) {
  const pair = oldTopicPair(project);
  return {
    reasoningEffort: project.settings.reasoningEffort,
    projectName: project.name,
    description: project.brief.description,
    topic: pair.topic,
    exclusions: pair.exclusions,
    language: project.settings.language || getConfig().digest.language,
    ...fixedWindow,
    channels: fixedChannels,
    posts: writerPosts(texts),
  };
}

/** Today's writer input: what a run and a replay build with buildWriterInput. */
function writerInputFor(project: (typeof projects)[number]['project'], texts: string[]) {
  return buildWriterInput({
    project,
    reasoningEffort: project.settings.reasoningEffort,
    language: project.settings.language || getConfig().digest.language,
    ...fixedWindow,
    channels: fixedChannels,
    posts: writerPosts(texts),
  });
}

/** The input of family (a): built from the stored project with the frozen topic pair only. */
function oldInputFor(project: (typeof projects)[number]['project'], texts: string[]) {
  const pair = oldTopicPair(project);
  return {
    projectName: project.name,
    description: project.brief.description,
    topic: pair.topic,
    exclusions: pair.exclusions,
    language: project.settings.language || 'auto',
    ...fixedWindow,
    channels: fixedChannels,
    posts: writerPosts(texts),
  };
}

describe.each(projects)('$label', ({ label, project }) => {
  describe.each(textSets)('$name', ({ name, texts }) => {
    const input = writerInputFor(project, texts);

    it('(a) the frozen old writer prompt output', async () => {
      expectGoldenText(`writer-old-prompt.${label}.${name}.json`, asJson(oldWriterPrompts(oldInputFor(project, texts))));
    });

    it("(b) the writer input before #44, frozen as the diff's 'before'", async () => {
      expectGoldenText(`writer-input.${label}.${name}.json`, asJson(legacyWriterInputFor(project, texts)));
    });

    it("(b) today's writer input: no description and no exclusions", async () => {
      expectGoldenText(`writer-input-routed.${label}.${name}.json`, asJson(input));
      expect(input).not.toHaveProperty('description');
      expect(input).not.toHaveProperty('exclusions');
    });

    it("(b) today's writer system and user prompts, at the gateway boundary", async () => {
      recorded.length = 0;
      await writeDigest(input).catch(() => undefined); // the stub answers `{}`, which the writer rejects
      expect(recorded.length).toBeGreaterThanOrEqual(1);
      expectGoldenText(`writer-prompts.${label}.${name}.json`, asJson({ system: recorded[0]!.system, user: recorded[0]!.user }));
    });
  });
});
