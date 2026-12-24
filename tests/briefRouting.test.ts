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
const { DIGEST_INSTRUCTIONS, digestTask } = await import('../src/server/pipeline/digestTask.js');
const { readerRequest } = await import('../src/server/readers/read.js');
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
const readerPosts = fixedTexts.map((text, i) => ({ postId: i + 1, channelTgId: '1', msgId: i + 1, channel: 'Alpha', date: 1741953600, text }));

/** What a digest's reader is sent about the posts, for a project with these fields. */
function readerOf(p: Project) {
  const { topicStatement, coverage, filterRules } = topicForProject(p);
  const task = digestTask({
    model: 'test/reader', temperature: 0.1, reasoningEffort: null, instructions: DIGEST_INSTRUCTIONS, topicStatement, coverage, filterRules,
  });
  return readerRequest(task, readerPosts);
}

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

describe('a reader of a digest', () => {
  it('gets the topic statement, the ranked coverage and the filter rules', () => {
    expect(JSON.parse(readerOf(NEW).user)).toMatchObject({
      topic: 'Central bank decisions.',
      coverageMostImportantFirst: ['Rates', 'Inflation'],
      filterRules: ['Drop posts that sell courses.', 'Drop memes.'],
    });
    expect(readerOf(NEW).user).not.toContain('SECRET');
  });
  it('gets the exclusions of an old brief as filter rules', () => {
    expect(JSON.parse(readerOf(OLD).user)).toMatchObject({ coverageMostImportantFirst: [], filterRules: ['memes', 'ads'] });
  });
});

describe('a brief in the new shape, pinned as goldens (ADR 0002 routing)', () => {
  it("Jev's request", () => {
    const req = buildRequest(jevPosts, topicForProject(NEW));
    expectGoldenText('jev-request.new-shape.json', asJson({ state: req.state, questions: req.questions }));
  });
  it("the readers' prompts", () => {
    const { system, user } = readerOf(NEW);
    expectGoldenText('reader-prompts.new-shape.json', asJson({ system, user }));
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
