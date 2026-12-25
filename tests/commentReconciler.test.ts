import fs from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { patchedConfig } from './fixtures/bubble.js';
import { DEFAULT_INSTRUCTIONS, RECONCILER_TEMPERATURE } from '../src/server/reconciler/prompt.js';
import type { Evidence } from '../src/server/reconciler/reconcile.js';

/**
 * Where an analysis read comments (#125), what posts say and what comments say never share a group,
 * whatever a model makes of it, and a group of comments counts comments and posts, never channels, and
 * commenters only under one post.
 */

fs.writeFileSync(process.env.CONFIG_PATH!, patchedConfig());
vi.mock('../src/server/llm.js', async (original) => ({ ...(await original<typeof import('../src/server/llm.js')>()), chat: vi.fn() }));

type Comment = [msgId: number, by: 'commenter' | 'channel' | 'bot', commenter: number | null];

const finding = (number: number, postId: number, comment?: Comment, side = 'x'): Evidence => ({
  number,
  postId,
  channelId: String(postId % 3),
  channel: `Channel ${postId % 3}`,
  date: 1_700_000_000 + number,
  quote: 'the pier stays closed',
  translation: 'the pier stays closed',
  values: [{ value: side }],
  text: `post ${postId}`,
  isForward: false,
  ...(comment ? { comment: { msgId: comment[0], by: comment[1], commenter: comment[2] } } : {}),
});

/** Posts 1 and 2 say it, comments under post 1 (two of one account), under posts 2 and 3, the channel and a bot. */
const findings: Evidence[] = [
  finding(1, 1),
  finding(2, 2),
  finding(3, 1, [10, 'commenter', 5]),
  finding(4, 1, [11, 'commenter', 5]),
  finding(5, 1, [12, 'commenter', 8]),
  finding(6, 1, [13, 'channel', null]),
  finding(7, 1, [14, 'bot', null]),
  // Two findings of one comment are never in one group.
  finding(8, 1, [10, 'commenter', 5]),
  // Other values: other sides.
  finding(9, 2, [20, 'commenter', 5], 'y'),
  finding(10, 3, [21, 'commenter', 9], 'y'),
];

async function written(given: Evidence[], inputChars = 100_000) {
  const { reconcile } = await import('../src/server/reconciler/reconcile.js');
  const llm = await import('../src/server/llm.js');
  const requests: { system: string; user: any }[] = [];
  vi.mocked(llm.chat).mockImplementation(async (opts) => {
    const user = JSON.parse(opts.user);
    requests.push({ system: opts.system!, user });
    // The model puts together all it is given.
    const answer = user.sets
      ? { sets: user.sets.map((s: any) => ({ set: s.set, same: s.findings.map((f: any) => f.finding) })) }
      : user.findings
        ? { groups: [user.findings.map((f: any) => f.finding)] }
        : user.groups[0].group !== undefined
          ? { groups: [user.groups.map((g: any) => g.group)] }
          : { sections: [{ title: '', statements: [{ text: 'a', findings: [1] }] }] };
    return { model: opts.model, usage: { inputTokens: 0, outputTokens: 0, costUsd: 0 }, text: JSON.stringify(answer) };
  });
  const asking = { question: 'Q', language: 'English', columns: [{ name: 'A', description: 'a', type: 'list' as const, values: ['x', 'y', 'unclear'] }] };
  const settings = { model: 'm', instructions: DEFAULT_INSTRUCTIONS, temperature: RECONCILER_TEMPERATURE, reasoningEffort: 'low' as const, nearDistance: 6, concurrency: 1, inputChars };
  const result = await reconcile(asking, given, { read: 3, comments: { read: 40, exist: 90, existOpen: false } }, settings, { charge: () => {}, cancelled: () => false });
  if (!result.ok) throw new Error(result.error);
  return { answer: result.answer, requests, write: requests.at(-1)! };
}

describe('the answer to a question that read comments', () => {
  it('keeps posts, commenters, the channel and bots in groups of their own', async () => {
    const { answer } = await written(findings);
    expect(answer.groups.filter((g) => g.findings.length > 1).map((g) => g.findings)).toEqual([
      [1, 2],
      [3, 4, 5],
      [9, 10],
    ]);
  });

  it('counts comments and posts, never channels, and commenters only under one post', async () => {
    const { answer } = await written(findings);
    const [posts, underOne, underTwo] = answer.groups.filter((g) => g.findings.length > 1);
    expect(posts).toMatchObject({ channels: 2 });
    expect(posts).not.toHaveProperty('comments');
    expect(underOne).toMatchObject({ channels: 0, comments: 3, posts: 1, commenters: 2, by: 'commenter' });
    expect(underTwo).toMatchObject({ channels: 0, comments: 2, posts: 2, by: 'commenter' });
    expect(underTwo).not.toHaveProperty('commenters');
    expect(answer.groups.find((g) => g.findings[0] === 6)).toMatchObject({ channels: 0, comments: 1, by: 'channel' });
  });

  it('tells the writer the same, and how many comments were read', async () => {
    const { write } = await written(findings);
    expect(write.user.posts).toEqual({ read: 3, withFindings: 2 });
    expect(write.user.comments).toEqual({ read: 40, of: 90, withFindings: 7 });
    // The counts of posts are of posts alone.
    expect(write.user.counts.perChannel.map((c: any) => c.findings)).toEqual([1, 1]);
    expect(write.user.commentCounts.perColumn[0].values).toEqual([
      { value: 'x', comments: 5, posts: 1 },
      { value: 'y', comments: 2, posts: 2 },
      { value: 'unclear', comments: 0, posts: 0 },
    ]);
    const entries = write.user.groups;
    expect(entries.find((g: any) => g.findings[0] === 3)).toEqual({ text: expect.any(String), days: expect.any(String), values: { A: ['x'] }, in: 'comments', comments: 3, posts: 1, findings: [3, 4, 5] });
    // No number of people: the page says beneath a statement how many they are.
    for (const g of entries) expect(g).not.toHaveProperty('commenters');
    expect(entries.find((g: any) => g.findings[0] === 6).in).toBe('comments by the channel itself');
    expect(JSON.stringify(write.user)).not.toMatch(/"commenter"\s*:/);
    expect(write.system).toContain('Never say how many people wrote comments');
    expect(write.system).toContain('“one comment …, another …”');
    expect(write.system).not.toMatch(/"commenters"|several commenters|commenters under one post/);
  });

  it('tells the writer not to add counts up, and not to explain them', async () => {
    const { write } = await written(findings);
    expect(write.system).toContain('never add counts up');
    expect(write.system).not.toContain('add up to more than the comments');
  });

  it('names a commenter’s number only where it stands in more than one group, under the same post', async () => {
    const voiced = (number: number, postId: number, msgId: number, voice: number, side: string): Evidence => ({
      ...finding(number, postId, [msgId, 'commenter', voice], side),
      comment: { msgId, by: 'commenter', commenter: voice, voice },
    });
    // Voice 1 under post 1 says x and y; voice 2 there says x twice; voice 1 under post 2 is somebody else.
    const given = [voiced(1, 1, 10, 1, 'x'), voiced(2, 1, 11, 2, 'x'), voiced(3, 1, 12, 2, 'x'), voiced(4, 1, 13, 1, 'y'), voiced(5, 2, 20, 3, 'y'), voiced(6, 2, 21, 1, 'x')];
    const { write } = await written(given);
    const saidBy = Object.fromEntries(write.user.groups.map((g: any) => [g.findings.join(), g.saidBy]));
    expect(saidBy['1,2,3,6']).toEqual([{ underPost: 1, numbers: [1] }]);
    expect(saidBy['4,5']).toEqual([{ underPost: 1, numbers: [1] }]);
  });

  it('says of a group whether all of it is by one commenter, under one post only', async () => {
    const inOf = async (...of: [postId: number, msgId: number, commenter: number | null][]) => {
      const { write } = await written(of.map(([postId, msgId, commenter], i) => finding(i + 1, postId, [msgId, 'commenter', commenter])));
      expect(write.user.groups).toHaveLength(1);
      return write.user.groups[0].in;
    };
    expect(await inOf([1, 10, 5], [1, 11, 5])).toBe('comments by the same commenter');
    expect(await inOf([1, 10, 5], [1, 11, 8])).toBe('comments');
    expect(await inOf([1, 10, 5], [2, 20, 5])).toBe('comments');
    expect(await inOf([1, 10, 5])).toBe('comments');
    // Two whose number is missing may be two people.
    expect(await inOf([1, 10, null], [1, 11, null])).toBe('comments');
  });

  it('leaves the counts of posts out where only comments have findings, and says what that means', async () => {
    const { write } = await written(findings.filter((f) => f.comment));
    expect(write.user).not.toHaveProperty('counts');
    expect(write.user.posts.withFindings).toBe(0);
    expect(write.user.commentCounts.perColumn).toHaveLength(1);
    expect(write.system).toContain('There is no "counts": no post has a finding');
    const both = await written(findings);
    expect(both.write.user).toHaveProperty('counts');
    expect(both.write.system).not.toContain('There is no "counts"');
  });

  it('gives no request a number of a commenter, and no channel as the speaker of a comment', async () => {
    const { requests } = await written(findings, 3000);
    for (const { system, user } of requests) {
      expect(system).toContain('comments');
      const comments = (user.findings ?? []).filter((f: any) => f.under_post !== undefined);
      for (const f of comments) expect(Object.keys(f).sort()).toEqual(['day', 'finding', 'text', 'under_post', 'values']);
      expect(JSON.stringify(user)).not.toContain('"commenter"');
    }
    expect(requests.some(({ user }) => user.findings?.some((f: any) => f.under_post !== undefined))).toBe(true);
  });
});
