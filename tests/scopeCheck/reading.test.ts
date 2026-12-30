import { describe, expect, it, vi } from 'vitest';
import type { PostRow } from '../../src/server/db/scopeChecks.js';
import { askReader, choosePosts, readingPosts, readingUsd, type Readable } from '../../src/server/scopeCheck/reading.js';
import { tokenPrice } from '../../src/server/selections/estimate.js';
import { bandOf } from '../../src/server/scopeCheck/secondStage.js';

vi.mock('../../src/server/llm.js', async (original) => ({ ...(await original<typeof import('../../src/server/llm.js')>()), chat: vi.fn() }));

/** What the reading of a scope check is expected to cost, and in which order it reads (#147). */

/** DeepSeek's listed price per million tokens on the day of the real try: that of its cheapest provider. */
const LISTED = { prompt: 0.02, completion: 0.1 };

describe('the estimate of a reading', () => {
  // The real try on the owner's machine: 110 posts in 11 requests, 41,642 tokens in, 0.0084 USD paid.
  it('is near what such a reading was billed, not what the listed price says', () => {
    const posts = Array.from({ length: 110 }, () => ({ channel: 'Alpha', text: 'harbour wall '.repeat(105) }));
    const usd = readingUsd(posts, 'Would this post help to answer the question “Who speaks about the wall?”?', LISTED, 10, 'low');
    expect(usd).toBeGreaterThan(0.0076);
    expect(usd).toBeLessThan(0.0095);
  });

  it('counts on the Claude subscription the tokens behind the price, with nothing billed over them', () => {
    const posts = Array.from({ length: 25 }, () => ({ channel: 'Alpha', text: 'harbour wall '.repeat(20) }));
    const listed = readingUsd(posts, 'q?', { prompt: 1, completion: 1 }, 10, 'low');
    // 3.4 is what OpenRouter bills over the list; 600 tokens are Claude Code’s own in each of 3 requests.
    expect(readingUsd(posts, 'q?', tokenPrice('claude-subscription/claude-sonnet-5-5'), 10, 'low')).toBeCloseTo((listed * 1e6) / 3.4 + 3 * 600, 6);
  });

  it('stays on the dear side for an effort nobody measured', () => {
    const posts = [{ channel: 'Alpha', text: 'harbour wall' }];
    expect(readingUsd(posts, 'q?', LISTED, 10, 'high')).toBeGreaterThan(readingUsd(posts, 'q?', LISTED, 10, 'low') * 2);
  });
});

describe('the order posts are read in', () => {
  // Every group and band has posts, some few and some many.
  const sizes: [string, number, number][] = [];
  for (const group of ['selected', 'left_out'] as const) for (const [p, n] of [[0.02, 40], [0.1, 30], [0.2, 25], [0.4, 3], [0.55, 12], [0.7, 1], [0.9, 30]] as const) sizes.push([group, p, n]);
  const rows: PostRow[] = sizes.flatMap(([group, p, n]) => Array.from({ length: n }, () => ({ group, p }))).map(
    ({ group, p }, i): PostRow => ({ postId: i + 1, stratum: group as PostRow['stratum'], place: i, probability: p, failure: null, reader: null }),
  );
  const byId = new Map(rows.map((r) => [r.postId, { channel: 'Alpha', text: 'harbour wall' }]));
  const check: Readable = { seed: 5, postQuestion: 'q?', groups: { selected: 500, leftOut: 900 }, selectedSize: 141, leftOutSize: 141 };
  const chosen = choosePosts(check, rows, byId, { budgetUsd: 1, price: LISTED, perRequest: 10, effort: 'low' }).rows;
  const cell = (r: PostRow) => `${r.stratum} ${bandOf(r.probability!)}`;

  it('takes from every group and band in turn, so that a reading that stops has read them evenly', () => {
    const all = new Map<string, number>();
    for (const r of chosen) all.set(cell(r), (all.get(cell(r)) ?? 0) + 1);
    expect(all.size).toBe(14);
    for (let end = 10; end < chosen.length + 10; end += 10) {
      const read = new Map([...all.keys()].map((k) => [k, 0]));
      for (const r of chosen.slice(0, end)) read.set(cell(r), read.get(cell(r))! + 1);
      const open = [...read].filter(([k, n]) => n < all.get(k)!).map(([, n]) => n);
      // No band that still has posts to read is more than one behind another.
      if (open.length > 0) expect(Math.max(...read.values()) - Math.min(...open)).toBeLessThanOrEqual(1);
    }
    // Each request is mixed.
    expect(new Set(chosen.slice(0, 10).map((r) => r.stratum)).size).toBe(2);
  });

  it('holds fewer posts where the money left is not enough for all', () => {
    const few = choosePosts(check, rows, byId, { budgetUsd: 0.0005, price: LISTED, perRequest: 10, effort: 'low' });
    expect(few.limited).toBe(true);
    expect(few.rows.length).toBeLessThan(chosen.length);
  });

  it('is named for a finished check with at least as many posts as it had planned', () => {
    const planned = { reading: JSON.stringify({ planned: 100_000 }) } as never;
    expect(readingPosts(planned, LISTED, { model: 'test/reader', effort: 'low', postsPerRequest: 10, concurrency: 1 }, 0.1)).toBe(100_000);
  });
});

describe('the limit of a reading', () => {
  const posts = Array.from({ length: 100 }, (_, i) => ({ key: String(i), channel: 'Alpha', text: `harbour ${i}` }));
  const settings = { model: 'test/reader', effort: 'low' as const, postsPerRequest: 10, concurrency: 1 };
  const read = async (budgetUsd: number) => {
    let spent = 0;
    const { answered, stopped, why } = await askReader(posts, { question: { criteria: {}, question: 'q?', yes: 'y', no: 'n' }, settings, budgetUsd, cancelled: () => false, onRequest: (o) => (spent += o.usage.costUsd) });
    return { answered, stopped, spent, why };
  };
  const reply = { model: 'test/reader', text: JSON.stringify(Object.fromEntries(posts.slice(0, 10).map((_, i) => [`p${i}`, true]))), usage: { inputTokens: 1, outputTokens: 1, costUsd: 0.001 } };

  it('asks nothing where there is no post to read', async () => {
    const { chat } = await import('../../src/server/llm.js');
    vi.mocked(chat).mockReset().mockResolvedValue(reply);
    await askReader([], { question: { criteria: {}, question: 'q?', yes: 'y', no: 'n' }, settings, budgetUsd: 1, cancelled: () => false, onRequest: () => {} });
    expect(vi.mocked(chat)).not.toHaveBeenCalled();
  });

  it('starts no request that could take it over', async () => {
    const { chat } = await import('../../src/server/llm.js');
    vi.mocked(chat).mockReset().mockResolvedValue(reply);
    expect(await read(0.0045)).toMatchObject({ answered: 40, stopped: true });
    expect(await read(0)).toMatchObject({ answered: 0, stopped: true, spent: 0 });
  });

  it('counts a request that got no answer as paid: it may have been', async () => {
    const { chat } = await import('../../src/server/llm.js');
    vi.mocked(chat).mockReset().mockResolvedValueOnce(reply).mockRejectedValue(new Error('no answer in time'));
    expect(await read(0.0045)).toMatchObject({ answered: 10, stopped: true });
    expect(vi.mocked(chat)).toHaveBeenCalledTimes(4);
  });

  it('counts a refused request as free, and says why it was refused, not that the limit was reached', async () => {
    const { chat, LlmError } = await import('../../src/server/llm.js');
    vi.mocked(chat).mockReset().mockResolvedValueOnce(reply).mockRejectedValue(new LlmError('refused on purpose', 429));
    expect(await read(0.0045)).toMatchObject({ answered: 10, stopped: false, why: 'OpenRouter says there are too many requests' });
    expect(vi.mocked(chat)).toHaveBeenCalledTimes(10);
  });
});
