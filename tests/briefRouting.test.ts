import { describe, expect, it, vi } from 'vitest';
import { asJson, expectGoldenText, fixedChannels, fixedTexts, fixedWindow, writerPosts } from './helpers/realProjectsOracle.js';
import type { Project } from '../src/shared/types.js';

/**
 * Brief routing (spec #38, ticket #44, ADR 0002): each stage sees only the brief fields it can act on.
 * Checked at the seams the models see: Jev's request, the filter model's and the writer's prompts.
 */

type Recorded = { system?: string; user: string };
const recorded: Recorded[] = [];
vi.mock('../src/server/llm.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/server/llm.js')>();
  return {
    ...actual,
    chat: vi.fn(async (opts: Recorded) => {
      recorded.push(opts);
      return { text: '{}', usage: { inputTokens: 1, outputTokens: 1, costUsd: 0 }, model: 'm' };
    }),
  };
});

const { buildRequest } = await import('../src/server/pipeline/jev.js');
const { topicForProject } = await import('../src/server/pipeline/brief.js');
const { filterWithLlm } = await import('../src/server/pipeline/llmFilter.js');
const { writeDigest, buildWriterInput } = await import('../src/server/pipeline/writer.js');

function project(brief: object): Project {
  return {
    id: 'prj_t',
    name: 'Bub',
    brief: { description: 'SECRET-DESCRIPTION', answers: [{ question: 'q', answer: 'SECRET-ANSWER' }], keywords: ['SECRET-KEYWORD'], topicStatement: '', ...brief },
    seeds: [],
    settings: { language: 'en', reasoningEffort: null },
  } as unknown as Project;
}

const NEW = project({
  topicStatement: 'Central bank decisions.',
  coverage: ['Rates', 'Inflation'],
  sections: ['What happened', 'Outlook'],
  filterRules: ['Drop posts that sell courses.', 'Drop memes.'],
  sourceNote: 'The channels are independent analysts.',
});
const OLD = project({ topicStatement: 'Central bank decisions.', exclusions: ['memes', 'ads'] });

const jevPosts = fixedTexts.map((text, i) => ({ key: `k${i}`, channel: 'Alpha', text }));
const filterPosts = fixedTexts.map((text, i) => ({ key: `k${i}`, channel: 'Alpha', text, views: 1, signal: 0.5, relevance: 0.7 }));

describe('topicForProject', () => {
  it("returns the brief's fields, reading exclusions as filter rules when there are none", () => {
    expect(topicForProject(NEW)).toEqual({
      topicStatement: 'Central bank decisions.',
      coverage: ['Rates', 'Inflation'],
      sections: ['What happened', 'Outlook'],
      filterRules: ['Drop posts that sell courses.', 'Drop memes.'],
      sourceNote: 'The channels are independent analysts.',
    });
    expect(topicForProject(OLD)).toMatchObject({ coverage: [], sections: [], filterRules: ['memes', 'ads'], sourceNote: '' });
  });
});

describe('Jev', () => {
  it('gets the topic statement plus ranked coverage, and the filter rules as excluded_from_digest', () => {
    const state = buildRequest(jevPosts, topicForProject(NEW)).state as Record<string, unknown>;
    expect(state.digest_topic).toBe('Central bank decisions. Covers: Rates; Inflation');
    expect(state.excluded_from_digest).toBe('Drop posts that sell courses.; Drop memes.');
  });
  it('gets the topic statement alone for a brief without coverage', () => {
    const state = buildRequest(jevPosts, topicForProject(OLD)).state as Record<string, unknown>;
    expect(state.digest_topic).toBe('Central bank decisions.');
    expect(state.excluded_from_digest).toBe('memes; ads');
  });
});

describe('the filter model', () => {
  it('gets the topic statement, the ranked coverage and the filter rules', async () => {
    recorded.length = 0;
    await filterWithLlm(filterPosts, topicForProject(NEW), {});
    const lines = recorded[0]!.user.split('\n');
    expect(lines.slice(0, 3)).toEqual([
      'Digest topic: Central bank decisions.',
      'Coverage, most important first: 1. Rates; 2. Inflation',
      'Exclude: Drop posts that sell courses.; Drop memes.',
    ]);
  });
  it('adds the coverage line only when the brief has coverage', async () => {
    recorded.length = 0;
    await filterWithLlm(filterPosts, topicForProject(OLD), {});
    expect(recorded[0]!.user).not.toContain('Coverage');
    expect(recorded[0]!.user.split('\n').slice(0, 2)).toEqual(['Digest topic: Central bank decisions.', 'Exclude: memes; ads']);
  });
});

describe('a brief in the new shape, pinned as goldens (ADR 0002 routing)', () => {
  it("Jev's request", () => {
    const req = buildRequest(jevPosts, topicForProject(NEW));
    expectGoldenText('jev-request.new-shape.json', asJson({ state: req.state, questions: req.questions }));
  });
  it("the filter model's prompts", async () => {
    recorded.length = 0;
    await filterWithLlm(filterPosts, topicForProject(NEW), {});
    expectGoldenText('filter-prompts.new-shape.json', asJson({ system: recorded[0]!.system, user: recorded[0]!.user }));
  });
  it('the writer input and prompts', async () => {
    const input = buildWriterInput({ project: NEW, language: 'en', ...fixedWindow, channels: fixedChannels, posts: writerPosts(fixedTexts), reasoningEffort: null });
    expectGoldenText('writer-input-routed.new-shape.json', asJson(input));
    recorded.length = 0;
    await writeDigest(input).catch(() => undefined);
    expectGoldenText('writer-prompts.new-shape.json', asJson({ system: recorded[0]!.system, user: recorded[0]!.user }));
  });
});

describe('the writer', () => {
  it('treats a stored language that is an Object.prototype key as auto (#45)', async () => {
    recorded.length = 0;
    await writeDigest(buildWriterInput({ project: OLD, language: 'constructor', ...fixedWindow, channels: fixedChannels, posts: writerPosts(fixedTexts), reasoningEffort: null })).catch(() => undefined);
    expect(recorded[0]!.system).not.toContain('undefined');
  });

  const input = (p: Project) =>
    buildWriterInput({ project: p, language: 'en', ...fixedWindow, channels: fixedChannels, posts: writerPosts(fixedTexts), reasoningEffort: null });

  it('gets the topic statement, ranked coverage, sections and source note, and nothing else of the brief', async () => {
    recorded.length = 0;
    await writeDigest(input(NEW)).catch(() => undefined);
    const user = recorded[0]!.user;
    expect(user).toContain('What the reader wants: Central bank decisions.');
    expect(user).toContain('Coverage, most important first: 1. Rates; 2. Inflation');
    expect(user).toContain('Source note: The channels are independent analysts.');
    expect(user).toContain('Requested sections, in this order: What happened | Outlook');
    for (const secret of ['SECRET', 'sell courses', 'memes', 'Drop ']) {
      expect(user).not.toContain(secret);
      expect(recorded[0]!.system).not.toContain(secret);
    }
  });
  it('falls back to the config section ids when the brief has no sections', async () => {
    recorded.length = 0;
    await writeDigest(input(OLD)).catch(() => undefined);
    const user = recorded[0]!.user;
    expect(user).toContain('(use these ids): what_happened, signals, notable_posts');
    expect(user).not.toContain('Coverage');
    expect(user).not.toContain('Source note');
    expect(user).not.toContain('SECRET');
    expect(user).not.toContain('memes');
  });
});
