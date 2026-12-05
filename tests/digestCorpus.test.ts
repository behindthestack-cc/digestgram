import { describe, expect, it } from 'vitest';
import {
  FILTER_INPUT_CAP,
  POST_OVERHEAD_CHARS,
  selectDigestCorpus,
  type CorpusPorts,
  type CorpusSettings,
  type FilterPort,
} from '../src/server/pipeline/digestCorpus.js';
import { topicForProject } from '../src/server/pipeline/jev.js';
import type { ChannelRecord, LlmVerdict, PostRecord } from '../src/shared/types.js';

const SETTINGS: CorpusSettings = {
  filterStage: 'always',
  autoSkipFilterMaxChars: 1000,
  maxItemsForWriter: 100,
  writerMaxInputChars: 100_000,
  writerPostChars: 1000,
};

const ZERO = { inputTokens: 0, outputTokens: 0, costUsd: 0 };

function post(n: number, over: Partial<PostRecord> = {}, signal = 0.5, relevance = 0.5): PostRecord {
  return {
    id: n,
    channelTgId: 'c1',
    channelTitle: 'Chan',
    channelUsername: 'chan',
    msgId: n,
    date: 1000 + n,
    text: `post ${n}`,
    views: 10,
    forwards: 0,
    isForward: false,
    hasMedia: false,
    links: [],
    url: `https://t.me/chan/${n}`,
    prefilter: 'keep',
    prefilterReason: null,
    jev: { relevance, signal, kind: null, keep: true, reason: null },
    llm: null,
    ...over,
  };
}

const key = (n: number) => `c1:${n}`;

function lv(importance: number, gist = `gist ${importance}`, keep = true): LlmVerdict {
  return { keep, gist, topic: 't', importance };
}

function channel(tgId: string, status: ChannelRecord['status']): ChannelRecord {
  return {
    tgId,
    username: `u${tgId}`,
    title: `T${tgId}`,
    about: null,
    participants: 5,
    depth: 0,
    discoveredVia: null,
    status,
    score: null,
    reason: null,
    stats: { postsFetched: 0, postsAfterPrefilter: 0, postsAfterJev: 0, meanRelevance: 0, meanSignal: 0, keptRatio: 0 } as unknown as ChannelRecord['stats'],
  };
}

function stubFilter(verdicts: Record<string, LlmVerdict>, calls = 2): FilterPort & { seen: string[][] } {
  const seen: string[][] = [];
  const fn: FilterPort = async (inputs) => {
    seen.push(inputs.map((i) => i.key));
    return { verdicts: new Map(Object.entries(verdicts)), calls, usage: { inputTokens: 3, outputTokens: 4, costUsd: 0.5 } };
  };
  return Object.assign(fn, { seen });
}

function recorder() {
  const log: unknown[][] = [];
  const reporter: CorpusPorts['reporter'] = {
    filterStarted: () => void log.push(['filterStarted']),
    event: (level, message, data) => void log.push(['event', level, message, data]),
    onBatch: () => {},
    onBatchError: () => {},
  };
  return { log, reporter };
}

function run(
  posts: PostRecord[],
  filter: FilterPort,
  settings: Partial<CorpusSettings> = {},
  channels: ChannelRecord[] = [],
) {
  const r = recorder();
  const out = selectDigestCorpus(
    { posts, channels, settings: { ...SETTINGS, ...settings } },
    { filter, reporter: r.reporter },
  );
  return out.then((o) => ({ ...o, log: r.log }));
}

const keys = (o: { selection: { key: string }[] }) => o.selection.map((p) => p.key);

describe('selectDigestCorpus', () => {
  describe('stage decision', () => {
    const posts = [post(1, { text: 'x'.repeat(10) }), post(2, { text: 'y'.repeat(10) })]; // 20 chars

    it('never skips the filter', async () => {
      const f = stubFilter({});
      const o = await run(posts, f, { filterStage: 'never' });
      expect(f.seen).toEqual([]);
      expect(o.filterUsed).toBe(false);
      expect(o.calls).toBe(0);
      expect(o.usage).toEqual(ZERO);
      expect(o.verdicts).toEqual([]);
      expect(o.log).toEqual([
        ['event', 'info', 'LLM filter disabled by configuration — the writer model reads the posts directly.', { chars: 20, skipped: true }],
      ]);
    });

    it('always runs the filter', async () => {
      const f = stubFilter({ [key(1)]: lv(3) });
      const o = await run(posts, f, { filterStage: 'always', autoSkipFilterMaxChars: 1_000_000 });
      expect(f.seen).toEqual([[key(1), key(2)]]);
      expect(o.filterUsed).toBe(true);
    });

    it('auto skips at the threshold (equality) and below', async () => {
      for (const max of [20, 21]) {
        const f = stubFilter({});
        const o = await run(posts, f, { filterStage: 'auto', autoSkipFilterMaxChars: max });
        expect(f.seen).toEqual([]);
        expect(o.filterUsed).toBe(false);
        expect(o.log).toEqual([
          ['event', 'info', 'Corpus is small (20 chars) — skipping the filter model, the writer reads the posts directly.', { chars: 20, skipped: true }],
        ]);
      }
    });

    it('auto runs the filter above the threshold', async () => {
      const f = stubFilter({ [key(1)]: lv(3) });
      const o = await run(posts, f, { filterStage: 'auto', autoSkipFilterMaxChars: 19 });
      expect(f.seen).toHaveLength(1);
      expect(o.filterUsed).toBe(true);
    });

    it('formats the corpus size with thousands separators', async () => {
      const o = await run([post(1, { text: 'x'.repeat(1234) })], stubFilter({}), { filterStage: 'auto', autoSkipFilterMaxChars: 5000 });
      expect(o.log[0]?.[2]).toContain('(1,234 chars)');
    });
  });

  describe('filter run', () => {
    it('reports filterStarted, batch callbacks pass through, then returns calls and usage', async () => {
      const r = recorder();
      const seenCallbacks: unknown[] = [];
      const filter: FilterPort = async (_inputs, callbacks) => {
        seenCallbacks.push(callbacks.onBatch, callbacks.onBatchError);
        return { verdicts: new Map([[key(1), lv(3)]]), calls: 7, usage: { inputTokens: 1, outputTokens: 2, costUsd: 0.25 } };
      };
      const o = await selectDigestCorpus(
        { posts: [post(1)], channels: [], settings: SETTINGS },
        { filter, reporter: r.reporter },
      );
      expect(r.log).toEqual([['filterStarted']]);
      expect(seenCallbacks).toEqual([r.reporter.onBatch, r.reporter.onBatchError]);
      expect(o.calls).toBe(7);
      expect(o.usage).toEqual({ inputTokens: 1, outputTokens: 2, costUsd: 0.25 });
    });

    it('maps rank, channel, text, views and scores into the filter inputs', async () => {
      let captured: unknown;
      const filter: FilterPort = async (inputs) => {
        captured = inputs;
        return { verdicts: new Map(), calls: 0, usage: ZERO };
      };
      await run([post(1, { channelTitle: undefined, views: 42, text: 'hello' }, 0.2, 0.4)], filter);
      expect(captured).toEqual([{ key: key(1), channel: 'c1', text: 'hello', views: 42, signal: 0.2, relevance: 0.4 }]);
    });

    it('ignores stale llm verdicts on the input posts', async () => {
      const f = stubFilter({ [key(2)]: lv(4, 'fresh') });
      const o = await run(
        [post(1, { llm: lv(5, 'stale') }), post(2, { llm: lv(1, 'stale2', false) })],
        f,
      );
      expect(keys(o)).toEqual([key(2)]);
      expect(o.selection[0]?.gist).toBe('fresh');
      expect(o.verdicts).toEqual([{ channelTgId: 'c1', msgId: 2, verdict: lv(4, 'fresh') }]);
    });

    it('ignores stale llm verdicts when the filter is skipped', async () => {
      const o = await run([post(1, { text: 'abc', llm: lv(5, 'stale') })], stubFilter({}), { filterStage: 'never' });
      expect(o.selection[0]?.importance).toBe(1 + Math.round(4 * 0.5));
      expect(o.selection[0]?.gist).toBe('abc');
    });

    it('returns every verdict in surviving-post order, drops included', async () => {
      // rank order: 3 (0.9), 1 (0.5), 2 (0.1)
      const posts = [post(1), post(2, {}, 0.1, 0.1), post(3, {}, 0.9, 0.9)];
      const f = stubFilter({ [key(1)]: lv(2), [key(2)]: lv(1, 'g', false), [key(3)]: lv(5) });
      const o = await run(posts, f);
      expect(o.verdicts.map((v) => v.msgId)).toEqual([3, 1, 2]);
    });

    it('sends at most the first 400 ranked posts to the filter', async () => {
      expect(FILTER_INPUT_CAP).toBe(400);
      // higher msgId => higher rank, so the 5 lowest-ranked are posts 1..5
      const posts = Array.from({ length: 405 }, (_, i) => post(i + 1, {}, (i + 1) / 1000, (i + 1) / 1000));
      const f = stubFilter({});
      await run(posts, f);
      const sent = f.seen[0] ?? [];
      expect(sent).toHaveLength(400);
      expect(sent[0]).toBe(key(405));
      expect(sent).not.toContain(key(5));
      expect(sent).toContain(key(6));
    });
  });

  describe('ordering', () => {
    it('ranks by 0.55 signal + 0.45 relevance, ties on views, when the filter is skipped', async () => {
      const posts = [
        post(1, { views: 1 }, 0.5, 0.5),
        post(2, { views: 9 }, 0.5, 0.5),
        post(3, {}, 1, 1),
        post(4, {}, 0, 1), // 0.45
        post(5, {}, 1, 0), // 0.55
      ];
      const o = await run(posts, stubFilter({}), { filterStage: 'never' });
      expect(keys(o)).toEqual([key(3), key(5), key(2), key(1), key(4)]);
    });

    it('orders kept posts by verdict importance, then rank', async () => {
      const posts = [post(1, {}, 0.1, 0.1), post(2, {}, 0.9, 0.9), post(3, {}, 0.5, 0.5), post(4, {}, 0.8, 0.8)];
      const f = stubFilter({ [key(1)]: lv(5), [key(2)]: lv(2), [key(3)]: lv(5), [key(4)]: lv(3, 'x', false) });
      const o = await run(posts, f);
      expect(keys(o)).toEqual([key(3), key(1), key(2)]);
      expect(o.corpus.map((p) => p.msgId)).toEqual([3, 1, 2]);
    });

    it('does not use verdicts of posts the filter did not return', async () => {
      const o = await run([post(1), post(2)], stubFilter({ [key(2)]: lv(3) }));
      expect(keys(o)).toEqual([key(2)]);
    });
  });

  describe('kept nothing fallback', () => {
    it('falls back to the surviving posts with derived importance and mechanical gists', async () => {
      const posts = [post(1, { text: 'a  b\n\nc' }, 1, 1), post(2, { text: 'z'.repeat(300) }, 0, 0)];
      const f = stubFilter({ [key(1)]: lv(5, 'g', false) });
      const o = await run(posts, f);
      expect(o.filterUsed).toBe(true);
      expect(keys(o)).toEqual([key(1), key(2)]);
      expect(o.selection.map((p) => p.importance)).toEqual([5, 1]);
      expect(o.selection[0]?.gist).toBe('a b c');
      expect(o.selection[1]?.gist).toBe('z'.repeat(160).slice(0, 159) + '…');
      expect(o.corpus).toHaveLength(2);
      expect(o.log).toEqual([
        ['filterStarted'],
        ['event', 'warn', 'The filter model kept nothing — falling back to the Jev-approved posts.', undefined],
      ]);
    });
  });

  describe('writer selection', () => {
    const base = (text = 'x'.repeat(100)) => [1, 2, 3, 4].map((n) => post(n, { text }, 1 - n / 10, 1 - n / 10));

    it('admits the first post even over budget', async () => {
      const o = await run(base(), stubFilter({}), { filterStage: 'never', writerMaxInputChars: 10 });
      expect(keys(o)).toEqual([key(1)]);
    });

    it('stops at the budget, counting text, gist and 160 overhead per post', async () => {
      expect(POST_OVERHEAD_CHARS).toBe(160);
      // each post costs 100 + 100 (mechanical gist is not counted: no llm gist) + ... => 100 + 160 = 260
      const three = await run(base(), stubFilter({}), { filterStage: 'never', writerMaxInputChars: 780 });
      expect(keys(three)).toEqual([key(1), key(2), key(3)]);
      const two = await run(base(), stubFilter({}), { filterStage: 'never', writerMaxInputChars: 779 });
      expect(keys(two)).toEqual([key(1), key(2)]);
    });

    it('counts the filter gist length in the budget', async () => {
      const posts = [post(1, { text: 'x'.repeat(100) }), post(2, { text: 'x'.repeat(100) }, 0, 0)];
      const f = stubFilter({ [key(1)]: lv(3, 'g'.repeat(40)), [key(2)]: lv(2, 'g') });
      // post1 costs 300; post2 costs 261
      expect(keys(await run(posts, f, { writerMaxInputChars: 561 }))).toEqual([key(1), key(2)]);
      expect(keys(await run(posts, f, { writerMaxInputChars: 560 }))).toEqual([key(1)]);
    });

    it('applies the item cap', async () => {
      const o = await run(base(), stubFilter({}), { filterStage: 'never', maxItemsForWriter: 2 });
      expect(keys(o)).toEqual([key(1), key(2)]);
    });

    it('truncates post text to writerPostChars and budgets the truncated length', async () => {
      const o = await run([post(1, { text: 'w'.repeat(500) })], stubFilter({}), { filterStage: 'never', writerPostChars: 50 });
      expect(o.selection[0]?.text).toBe('w'.repeat(49) + '…');
      expect(o.selection[0]?.text).toHaveLength(50);
    });

    it('maps post fields into the writer post', async () => {
      const p = post(7, { channelTitle: undefined, channelUsername: undefined, date: 555, views: 9, text: 'hi' });
      const o = await run([p], stubFilter({}), { filterStage: 'never' });
      expect(o.selection).toEqual([
        { key: key(7), channel: 'c1', username: null, date: 555, views: 9, importance: 3, gist: 'hi', text: 'hi' },
      ]);
    });
  });

  describe('channels', () => {
    it('drops queued and failed channels and maps the rest', async () => {
      const channels = [
        channel('a', 'fetched'),
        channel('b', 'queued'),
        channel('c', 'failed'),
        channel('d', 'gated_out'),
        channel('e', 'expanded'),
      ];
      const o = await run([post(1)], stubFilter({}), { filterStage: 'never' }, channels);
      expect(o.channels).toEqual([
        { title: 'Ta', username: 'ua', participants: 5 },
        { title: 'Td', username: 'ud', participants: 5 },
        { title: 'Te', username: 'ue', participants: 5 },
      ]);
    });
  });

  describe('topicForProject', () => {
    it('prefers the trimmed topic statement, then the description, then a name fallback', () => {
      const brief = (b: object) => ({ name: 'Bub', brief: b as never });
      expect(topicForProject(brief({ topicStatement: ' TS ', description: 'D', exclusions: ['a', '', 'b'] }))).toEqual({
        topic: 'TS',
        exclusions: 'a; b',
      });
      expect(topicForProject(brief({ topicStatement: ' ', description: ' D ' })).topic).toBe('D');
      expect(topicForProject(brief({ description: '' }))).toEqual({
        topic: 'Posts from the Telegram bubble "Bub"',
        exclusions: '',
      });
    });
  });
});
