import { describe, expect, it, vi } from 'vitest';
import type { ChatOptions } from '../src/server/llm.js';

/** The writer's request with posts in full and further posts as gists (#105). */

const asked: ChatOptions[] = [];
let answer: unknown;
vi.mock('../src/server/llm.js', async (importOriginal) => ({
  ...((await importOriginal()) as object),
  chat: vi.fn(async (opts: ChatOptions) => {
    asked.push(opts);
    return { text: JSON.stringify(answer), model: opts.model, usage: { inputTokens: 1, outputTokens: 1, costUsd: 0 } };
  }),
}));

const { writeDigest, buildWriterInput } = await import('../src/server/pipeline/writer.js');

const full = { key: 'c:1', channel: 'Alpha', username: null, date: 1_700_000_000, views: 5, importance: 5, gist: 'g1', text: 'Full text of one.' };
const gist = { key: 'c:2', channel: 'Beta', date: 1_700_000_000, importance: 2, gist: 'Only a gist of two.' };

const input = (gists: (typeof gist)[] = [gist]) =>
  buildWriterInput({
    project: { name: 'P', brief: { description: '', answers: [], keywords: [], topicStatement: 'T' } },
    language: 'en',
    windowFrom: 'F',
    windowTo: 'G',
    channels: [],
    posts: [full],
    gists,
  });

const doc = (blocks: unknown[], notable: unknown[] = []) => ({
  title: 'A title',
  summary: 'A summary of the window.',
  sections: [{ id: 'a', heading: 'A', blocks }],
  notable,
});

describe('the writer’s request', () => {
  it('lists the posts in full and the further ones as gists, and says what a gist supports', async () => {
    asked.length = 0;
    answer = doc([{ type: 'paragraph', text: 'x' }]);
    await writeDigest(input());
    const { user } = asked[0]!;
    expect(user).toContain('Posts in full (1):');
    expect(user).toContain('Further posts, as gists (1):');
    expect(user).toMatch(/supports only what its gist says/);
    expect(user).toMatch(/never quote it/i);
    const gists = JSON.parse(user.slice(user.indexOf('[', user.indexOf('Further posts, as gists'))));
    expect(gists).toEqual([{ id: 'q1', channel: 'Beta', when: '2023-11-14 22:13', importance: 2, gist: 'Only a gist of two.' }]);
  });

  it('says nothing of two lists when there are no gists', async () => {
    asked.length = 0;
    answer = doc([{ type: 'paragraph', text: 'x' }]);
    await writeDigest(input([]));
    expect(asked[0]!.user).toContain('Posts (1):');
    expect(asked[0]!.user).not.toMatch(/gist says|Further posts/);
  });

  it('gives gists ids of their own, which lead to their posts', async () => {
    answer = doc([{ type: 'paragraph', text: 'x' }], [{ postId: 'q1', why: 'worth it' }, { postId: 'q0', why: 'also' }]);
    const written = await writeDigest(input());
    expect(written.doc.notable.map((n) => n.postId)).toEqual(['c:2', 'c:1']);
    expect(written.unknownIds).toBeUndefined();
  });

  it('counts an id that no post has, and drops it', async () => {
    answer = doc([{ type: 'quote', text: 'words', postId: 'q9' }], [{ postId: 'q7', why: 'no such' }]);
    const written = await writeDigest(input());
    expect(written.unknownIds).toBe(2);
    expect(written.doc.notable).toEqual([]);
  });

  it('keeps no quote of a post that was given as a gist: its words were never given', async () => {
    answer = doc([
      { type: 'quote', text: 'Invented words', postId: 'q1' },
      { type: 'quote', text: 'Full text of one.', postId: 'q0' },
    ]);
    const written = await writeDigest(input());
    expect(written.doc.sections[0]!.blocks).toEqual([{ type: 'quote', text: 'Full text of one.', postId: 'c:1', start: 0, end: 17 }]);
    expect(written.quotes).toMatchObject({ kept: 1, gistOnly: 1, notInPost: 0 });
  });

  it('keeps no quote that names no known post, with gists or without (#118)', async () => {
    const quotes = [{ type: 'quote', text: 'Only a gist of two.' }, { type: 'quote', text: 'Only a gist of two.', postId: 'q9' }];
    answer = doc([{ type: 'paragraph', text: 'x' }, ...quotes]);
    expect((await writeDigest(input())).doc.sections[0]!.blocks).toEqual([{ type: 'paragraph', text: 'x' }]);
    expect((await writeDigest(input([]))).doc.sections[0]!.blocks).toEqual([{ type: 'paragraph', text: 'x' }]);
  });
});

describe('the check of the quotes (#118)', () => {
  const cut = { ...full, text: 'Ships may dock at night. The port fee ris…', cut: true as const };
  const written = (quotes: string[], options?: { prompts: { system: string; user: string } }) => {
    answer = doc([{ type: 'paragraph', text: 'x' }, ...quotes.map((text) => ({ type: 'quote', text, postId: 'q0' }))]);
    return writeDigest({ ...input([]), posts: [cut] }, options);
  };
  const quotesOf = (outcome: Awaited<ReturnType<typeof written>>) => outcome.doc.sections[0]!.blocks.filter((b) => b.type === 'quote');

  it('searches a cut post in what the writer was given of it, up to its last whole word', async () => {
    const outcome = await written(['Ships may dock at night.', 'The port fee ris', 'The port fee rises']);
    expect(quotesOf(outcome)).toMatchObject([{ text: 'Ships may dock at night.', start: 0, end: 24 }]);
    expect(outcome.quotes).toMatchObject({ kept: 1, notInPost: 2 });
  });

  it('leaves the quotes of another prompt than today’s as they were, as release 0.5.0 took them', async () => {
    const outcome = await written(['words nobody wrote'], { prompts: { system: 's', user: 'u' } });
    expect(quotesOf(outcome)).toEqual([{ type: 'quote', text: 'words nobody wrote', postId: 'c:1' }]);
    expect(outcome.quotes).toBeUndefined();
  });
});
