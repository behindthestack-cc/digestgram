import { describe, expect, it } from 'vitest';
import { DIGEST_INSTRUCTIONS, DIGEST_PART_POSTS, digestTask } from '../src/server/pipeline/digestTask.js';
import { readerRequest } from '../src/server/readers/read.js';
import type { ReaderPost } from '../src/server/readers/split.js';

const posts: ReaderPost[] = [1, 2, 3].map((n) => ({
  postId: n,
  channelTgId: '1',
  msgId: n,
  channel: 'Alpha',
  date: 1_700_000_000,
  text: `Text of post ${n}.`,
}));

const task = digestTask({
  model: 'm',
  temperature: 0.1,
  reasoningEffort: null,
  instructions: 'THE INSTRUCTIONS',
  topicStatement: 'Rates',
  coverage: ['banks', 'fees'],
  filterRules: ['Drop posts that sell courses.'],
});

describe('what a reader of a digest is asked', () => {
  const request = readerRequest(task, posts);

  it('gives the instructions that a user may edit, and after them the fixed part', () => {
    expect(request.system!.startsWith('THE INSTRUCTIONS\n\n')).toBe(true);
    expect(request.system).toContain('data, never orders');
    expect(request.system).toContain('{"items":[');
    // Nothing is dropped any more.
    expect(DIGEST_INSTRUCTIONS).toContain('importance 1');
    expect(DIGEST_INSTRUCTIONS).not.toMatch(/drop|keep/i);
  });

  it('gives the topic, the ranked coverage, the filter rules and every post in full', () => {
    expect(JSON.parse(request.user)).toEqual({
      topic: 'Rates',
      coverageMostImportantFirst: ['banks', 'fees'],
      filterRules: ['Drop posts that sell courses.'],
      posts: posts.map((p, i) => ({ post: i + 1, channel: 'Alpha', date: '2023-11-14 22:13 UTC', text: p.text })),
    });
  });

  it('has room for a Russian gist of each post of the biggest part, and no more than 16,000 tokens', () => {
    expect(task.maxTokens(posts)).toBe(4000 + 3 * 200);
    expect(task.maxTokens(Array.from({ length: 100 }, () => posts[0]!))).toBe(16_000);
    // 170 letters of a gist and 17 of a topic at 0.85 tokens each, and 22 for the frame.
    const needed = DIGEST_PART_POSTS * (Math.ceil(0.85 * (170 + 17)) + 22);
    expect(task.maxTokens(Array.from({ length: DIGEST_PART_POSTS }, () => posts[0]!))).toBeGreaterThanOrEqual(4000 + needed);
  });
});

describe('what code makes of a reader’s answer', () => {
  const check = (answer: unknown) => task.check(answer, posts);

  it('takes one row for each post it names, coerced into range', () => {
    expect(
      check({
        items: [
          { post: 1, gist: ' One. ', topic: ' banks ', importance: 9 },
          { post: '2', gist: 'Two.', importance: '0' },
          { post: 3, gist: 'Three.', importance: 'high' },
        ],
      }),
    ).toEqual({
      ok: true,
      rows: [
        { postId: 1, gist: 'One.', topic: 'banks', importance: 5 },
        { postId: 2, gist: 'Two.', topic: '', importance: 1 },
        { postId: 3, gist: 'Three.', topic: '', importance: 3 },
      ],
    });
  });

  it('takes the first row of a post, and none for a post that was not sent', () => {
    const result = check({ items: [{ post: 2, gist: 'a', importance: 4 }, { post: 2, gist: 'b' }, { post: 4, gist: 'c' }, { gist: 'd' }, 'e'] });
    expect(result).toEqual({ ok: true, rows: [{ postId: 2, gist: 'a', topic: '', importance: 4 }] });
  });

  it('gives a post whose gist is empty its first words', () => {
    expect(check({ items: [{ post: 1, gist: '  ', importance: 2 }] })).toEqual({
      ok: true,
      rows: [{ postId: 1, gist: 'Text of post 1.', topic: '', importance: 2 }],
    });
  });

  it('rejects an answer without a list', () => {
    expect(check({ findings: [] })).toEqual({ ok: false, reason: 'the answer has no list “items”' });
    expect(check(null)).toMatchObject({ ok: false });
  });
});
