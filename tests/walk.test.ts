import { beforeAll, describe, expect, it } from 'vitest';
import { loadPipeline, type Pipeline } from './fixtures/bubble.js';
import { createMemoryBubble, type MemoryBubble, type MemoryBubbleChannels, type PortCall } from './fixtures/memoryBubble.js';
import type { WalkClassify, WalkSeed, WalkSettings } from '../src/server/pipeline/walk.js';
import { getConfig } from '../src/server/config.js';
import { prefilterRules } from '../src/server/filter/prefilter.js';
import type { JevVerdict } from '../src/shared/types.js';

// The walk on an in-memory bubble: the real run ledger on the fixture's temporary SQLite,
// a stub classify and a recording pause. No module is mocked here.

type LedgerModule = typeof import('../src/server/runs/ledger.js') & typeof import('../src/server/pipeline/walkLedger.js');
type WalkModule = typeof import('../src/server/pipeline/walk.js');

const MODELS = { planner: 'p', filter: 'f', writer: 'w', jev: 'j' };
const SINCE = 1_600_000_000;
const KEEP: JevVerdict = { relevance: 1, signal: 1, kind: null, keep: true, reason: null };
const DROP: JevVerdict = { relevance: 0, signal: 0, kind: null, keep: false, reason: 'off topic' };

/** A post the prefilter keeps (long enough, distinct from every other post). */
const post = (tag: string) =>
  `Analysts of ${tag} described unexpected quarterly figures, citing ${tag.split('').reverse().join('')} shipments and regional demand.`;
/** A post Jev drops (the stub reads the marker). */
const offTopic = (tag: string) => `[off-topic] ${post(tag)}`;

describe('walkBubble on an in-memory bubble', () => {
  let db: Pipeline['db'];
  let ledgerModule: LedgerModule;
  let walkModule: WalkModule;
  let projectId: string;

  beforeAll(async () => {
    ({ db } = await loadPipeline());
    ledgerModule = { ...(await import('../src/server/runs/ledger.js')), ...(await import('../src/server/pipeline/walkLedger.js')) };
    walkModule = await import('../src/server/pipeline/walk.js');
    projectId = db.createProject({
      name: 'Walk',
      brief: { description: 'd', answers: [], keywords: [], topicStatement: 't', exclusions: [] },
      seeds: [],
      settings: { depth: 1, lookbackHours: 24, postsPerChannel: 10, maxChannelsTotal: 10, maxSimilarPerChannel: 5, language: 'en' },
    }).id;
  });

  interface Options {
    seeds?: (string | null)[];
    settings?: Partial<WalkSettings>;
    /** Replace the stub classify. */
    classify?: WalkClassify;
    onCall?: (call: PortCall, ctx: { runId: string }) => void;
  }

  /** Everything seen at the interface: the call log, the pauses and their shared timeline. */
  async function walk(bubbleChannels: MemoryBubbleChannels, opts: Options = {}) {
    const runId = ledgerModule.createRun(projectId, MODELS);
    const ledger = ledgerModule.walkLedger(ledgerModule.openRunLedger(runId), runId);
    const bubble: MemoryBubble = createMemoryBubble(bubbleChannels);
    const pauses: number[] = [];
    const timeline: string[] = [];
    const classified: string[][] = [];
    bubble.onCall = (call) => {
      timeline.push(call.call === 'resolveSeed' ? `resolve:${call.username}` : `${call.call}:${call.channel}`);
      opts.onCall?.(call, { runId });
    };
    const classify: WalkClassify =
      opts.classify ??
      (async (inputs) => {
        classified.push(inputs.map((i) => i.key));
        const verdicts = new Map<string, JevVerdict>();
        for (const input of inputs) verdicts.set(input.key, input.text.includes('[off-topic]') ? DROP : KEEP);
        return { verdicts, usage: { inputTokens: 0, outputTokens: 0, costUsd: 0 }, calls: 1 };
      });
    const seeds: WalkSeed[] = (opts.seeds ?? [Object.keys(bubbleChannels)[0] as string]).map((u) => ({ title: `seed ${u}`, username: u }));
    const settings: WalkSettings = {
      sinceUnix: SINCE,
      depth: 1,
      postsPerChannel: 10,
      maxSimilarPerChannel: 5,
      maxChannelsTotal: 100,
      maxJoinsPerRun: 100,
      gate: { expandMinKeptPosts: 1, expandMinChannelScore: 0.1, gateSamplePosts: 10 },
      prefilter: prefilterRules(getConfig()),
      ...opts.settings,
    };
    let error: Error | null = null;
    let result: Awaited<ReturnType<WalkModule['walkBubble']>> | null = null;
    try {
      result = await walkModule.walkBubble(seeds, settings, {
        telegram: bubble,
        classify,
        pause: async (ms) => {
          pauses.push(ms);
          timeline.push(`pause:${ms}`);
        },
        ledger,
        runId,
      });
    } catch (err) {
      error = err as Error;
    }
    const channels = new Map(db.listChannels(db.collectionOfRun(runId)).map((c) => [c.tgId, c]));
    return {
      runId,
      discovered: ledger.stats.funnel.channelsDiscovered,
      result,
      error,
      bubble,
      pauses,
      timeline,
      classified,
      channels,
      status: (id: string) => channels.get(id)?.status,
      reads: () => bubble.calls.filter((c) => c.call === 'readPosts').map((c) => (c as { channel: string }).channel),
      expansions: () => bubble.calls.filter((c) => c.call === 'similarChannels').map((c) => (c as { channel: string }).channel),
      edges: () => db.listEdges(db.collectionOfRun(runId)).map((e) => `${e.from}>${e.to}`).sort(),
      posts: () => db.listPosts(db.selectionOfRun(runId)),
    };
  }

  const lively = (key: string, similar: string[] = []) => ({ posts: [post(key), post(`${key}x`)], similar });

  it('1. reads every level in full before the next level starts', async () => {
    const w = await walk(
      { a: lively('a', ['b', 'c']), b: lively('b', ['d']), c: lively('c'), d: lively('d') },
      { settings: { depth: 2 } },
    );
    expect(w.result).toEqual({ outcome: 'ended' });
    expect(w.timeline.filter((t) => !t.startsWith('pause'))).toEqual([
      'resolve:a',
      'readPosts:a',
      'similarChannels:a',
      'readPosts:b',
      'readPosts:c',
      'similarChannels:b',
      'similarChannels:c',
      'readPosts:d',
    ]);
  });

  it('2. queues a diamond channel once, reads it once and writes both edges', async () => {
    const w = await walk(
      { a: lively('a', ['b', 'c']), b: lively('b', ['d']), c: lively('c', ['d']), d: lively('d') },
      { settings: { depth: 2 } },
    );
    expect(w.reads().filter((c) => c === 'd')).toHaveLength(1);
    expect(w.reads()).toEqual(['a', 'b', 'c', 'd']);
    expect(w.edges()).toEqual(['a>b', 'a>c', 'b>d', 'c>d']);
    expect(w.channels.get('d')?.discoveredVia).toBe('b');
    expect(w.discovered).toBe(4);
  });

  it('3. ends on a cycle and never reads a channel twice', async () => {
    const w = await walk({ a: lively('a', ['b']), b: lively('b', ['a']) }, { settings: { depth: 3 } });
    expect(w.error).toBeNull();
    expect(w.result).toEqual({ outcome: 'ended' });
    expect(w.reads()).toEqual(['a', 'b']);
    expect(w.edges()).toEqual(['a>b', 'b>a']);
  });

  it('4. at depth 0 reads the seeds and never requests similar channels', async () => {
    const w = await walk({ a: lively('a', ['b']), b: lively('b') }, { seeds: ['a', 'b'], settings: { depth: 0 } });
    expect(w.reads()).toEqual(['a', 'b']);
    expect(w.expansions()).toEqual([]);
    expect(w.edges()).toEqual([]);
  });

  it('5. judges the last level but does not expand it', async () => {
    const w = await walk({ a: lively('a', ['b']), b: lively('b', ['c']), c: lively('c') }, { settings: { depth: 1 } });
    expect(w.reads()).toEqual(['a', 'b']);
    expect(w.expansions()).toEqual(['a']);
    expect(w.channels.get('b')?.score).toBeGreaterThan(0);
    expect(w.status('b')).not.toBe('expanded');
    expect(w.status('b')).not.toBe('queued');
    expect(w.channels.has('c')).toBe(false);
  });

  it('6. does not expand a channel whose posts classify drops', async () => {
    const w = await walk(
      {
        a: { posts: [offTopic('a'), offTopic('ax')], similar: ['c'] },
        b: lively('b', ['d']),
        c: lively('c'),
        d: lively('d'),
      },
      { seeds: ['a', 'b'] },
    );
    expect(w.expansions()).toEqual(['b']);
    expect(w.status('a')).toBe('gated_out');
    expect(w.channels.has('c')).toBe(false);
    expect(w.status('b')).toBe('expanded');
  });

  describe('7. expansion refused', () => {
    const joinLines = (runId: string) =>
      db
        .listEvents(runId)
        .filter((e) => e.message.includes('join') || e.message.includes('Join'))
        .filter((e) => !e.message.startsWith('No similar channels'))
        .map((e) => [e.level, e.message]);

    it('for each of the three reasons in one level, and the walk carries on', async () => {
      const joining = (key: string) => ({ ...lively(key, ['z']), needsJoin: 'joined' as const });
      const w = await walk(
        {
          s: lively('s', ['n', 'j', 'k', 'l', 'm']),
          n: { ...lively('n', ['z']), username: null },
          j: joining('j'),
          k: { ...lively('k', ['z']), similarFails: true },
          l: joining('l'),
          m: joining('m'),
          z: lively('z'),
        },
        { settings: { depth: 2, maxJoinsPerRun: 2 } },
      );
      // Level 1 is n, j, k, l, m. j and l use the two joins; k's request throws and counts none; m is refused.
      expect(w.channels.get('n')?.reason).toBe('no public username');
      expect(w.status('j')).toBe('expanded');
      expect(w.channels.get('k')?.reason).toContain('Cannot list similar channels of k');
      expect(w.status('l')).toBe('expanded');
      expect(w.channels.get('m')?.reason).toBe('join cap reached');
      expect(w.expansions()).toEqual(['s', 'j', 'k', 'l', 'm']);
      expect(w.reads()).toContain('z');
    });

    it('for the join cap, counting joins only, and the walk goes on', async () => {
      const w = await walk(
        {
          s: lively('s', ['p', 'q', 'r']),
          p: { ...lively('p', ['z']), needsJoin: 'joined' },
          q: { ...lively('q', ['z']), needsJoin: 'joined' },
          r: lively('r', ['y']),
          y: lively('y'),
          z: lively('z'),
        },
        { settings: { depth: 2, maxJoinsPerRun: 1 } },
      );
      expect(w.status('p')).toBe('expanded');
      expect(w.channels.get('q')?.reason).toBe('join cap reached');
      expect(w.status('r')).toBe('expanded');
      expect(w.reads()).toEqual(['s', 'p', 'q', 'r', 'z', 'y']);
    });

    it('for no channel that needs no join, however many are expanded', async () => {
      const w = await walk(
        { s: lively('s', ['p', 'q', 'r']), p: lively('p'), q: lively('q'), r: lively('r') },
        { settings: { depth: 2, maxJoinsPerRun: 1 } },
      );
      expect(['s', 'p', 'q', 'r'].map(w.status)).toEqual(Array(4).fill('expanded'));
      expect(joinLines(w.runId)).toEqual([]);
    });

    it('for every channel that needs a join, with a limit of 0', async () => {
      const w = await walk(
        { s: lively('s', ['p', 'q']), p: { ...lively('p'), needsJoin: 'joined' }, q: lively('q') },
        { settings: { depth: 2, maxJoinsPerRun: 0 } },
      );
      expect(w.status('s')).toBe('expanded');
      expect(w.channels.get('p')?.reason).toBe('join cap reached');
      expect(w.status('q')).toBe('expanded');
      expect(joinLines(w.runId)).toEqual([]);
    });

    it('for the join cap after a join whose second request failed, and after every other join that counts', async () => {
      const needing = (key: string, needsJoin: 'failsAfter' | 'asked' | 'unknown' | 'joined') => ({ ...lively(key), needsJoin });
      const w = await walk(
        {
          s: lively('s', ['p', 'q', 'r', 't']),
          p: needing('p', 'failsAfter'),
          q: needing('q', 'asked'),
          r: needing('r', 'unknown'),
          t: needing('t', 'joined'),
        },
        { settings: { depth: 2, maxJoinsPerRun: 3 } },
      );
      expect(w.channels.get('t')?.reason).toBe('join cap reached');
      expect(joinLines(w.runId)).toEqual([
        ['info', 'Joined @p to get its similar channels.'],
        ['info', 'Asked to join @q. Its admins have to approve it.'],
        ['warn', "May have joined @r: Telegram didn't answer the request."],
      ]);
    });

    it('for a throwing similar-channels request, and the walk carries on', async () => {
      const w = await walk(
        { a: { ...lively('a', ['x']), similarFails: true }, b: lively('b', ['y']), x: lively('x'), y: lively('y') },
        { seeds: ['a', 'b'] },
      );
      expect(w.channels.get('a')?.reason).toBe('Cannot list similar channels of a');
      expect(w.status('b')).toBe('expanded');
      expect(w.reads()).toEqual(['a', 'b', 'y']);
    });
  });

  it('8. does not queue candidates beyond the channel cap but still writes their edges', async () => {
    const w = await walk(
      { a: lively('a', ['b', 'c', 'd', 'e']), b: lively('b'), c: lively('c'), d: lively('d'), e: lively('e') },
      { settings: { maxChannelsTotal: 3 } },
    );
    expect(w.reads()).toEqual(['a', 'b', 'c']);
    expect([...w.channels.keys()].sort()).toEqual(['a', 'b', 'c']);
    expect(w.edges()).toEqual(['a>b', 'a>c', 'a>d', 'a>e']);
  });

  describe('9. seeds', () => {
    it('skips a seed without a username, only warns for an unresolvable one, and walks the rest', async () => {
      const w = await walk({ a: lively('a') }, { seeds: [null, 'ghost', 'a'] });
      expect(w.error).toBeNull();
      expect(w.bubble.calls.filter((c) => c.call === 'resolveSeed')).toEqual([
        { call: 'resolveSeed', username: 'ghost' },
        { call: 'resolveSeed', username: 'a' },
      ]);
      expect(w.reads()).toEqual(['a']);
      expect(w.result).toEqual({ outcome: 'ended' });
    });

    it('reads a seed given twice once', async () => {
      const w = await walk({ a: lively('a') }, { seeds: ['a', 'a'], settings: { depth: 0 } });
      expect(w.reads()).toEqual(['a']);
      expect(w.pauses).toEqual([250]);
    });

    it('throws when no seed resolves', async () => {
      const w = await walk({ a: lively('a') }, { seeds: [null, 'ghost'] });
      expect(w.error?.message).toBe('None of the seed channels could be resolved.');
      expect(w.result).toBeNull();
      expect(w.reads()).toEqual([]);
    });
  });

  it('10. marks a channel failed when its read throws, pauses not after it, and reads the next channel', async () => {
    const w = await walk({ a: { ...lively('a'), readFails: true }, b: lively('b') }, { seeds: ['a', 'b'] });
    expect(w.status('a')).toBe('failed');
    expect(w.channels.get('a')?.reason).toBe('Cannot read a');
    expect(w.status('b')).not.toBe('failed');
    expect(w.timeline).toEqual(['resolve:a', 'resolve:b', 'readPosts:a', 'readPosts:b', 'pause:250', 'similarChannels:b']);
    expect(w.result).toEqual({ outcome: 'ended' });
  });

  it('11. pauses exactly 250 ms after each successful read and at no other time', async () => {
    const w = await walk(
      { a: lively('a', ['b', 'c']), b: { ...lively('b'), readFails: true }, c: lively('c') },
      { settings: { depth: 2 } },
    );
    expect(w.pauses).toEqual([250, 250]);
    expect(w.timeline).toEqual([
      'resolve:a',
      'readPosts:a',
      'pause:250',
      'similarChannels:a',
      'readPosts:b',
      'readPosts:c',
      'pause:250',
      'similarChannels:c',
    ]);
  });

  it('12. hands classify only the posts the prefilter kept and stores their verdicts', async () => {
    const kept = post('a');
    const w = await walk({ a: { posts: [kept, '', 'too short', offTopic('ax')] } }, { settings: { depth: 0 } });
    expect(w.classified).toEqual([['a:1', 'a:4']]);
    const stored = new Map(w.posts().map((p) => [p.msgId, p]));
    expect(stored.get(1)).toMatchObject({ prefilter: 'keep', jev: KEEP });
    expect(stored.get(4)).toMatchObject({ prefilter: 'keep', jev: DROP });
    expect(stored.get(2)).toMatchObject({ prefilter: 'drop', jev: null });
    expect(stored.get(3)).toMatchObject({ prefilter: 'drop', jev: null });
  });

  describe('13. cancel', () => {
    it('requested during a read stops the walk before the next read', async () => {
      const w = await walk(
        { a: lively('a', ['c']), b: lively('b'), c: lively('c') },
        {
          seeds: ['a', 'b'],
          onCall: (call, { runId }) => {
            if (call.call === 'readPosts' && call.channel === 'a') ledgerModule.cancelRun(runId);
          },
        },
      );
      expect(w.result).toEqual({ outcome: 'cancelled' });
      expect(w.reads()).toEqual(['a']);
      expect(w.expansions()).toEqual([]);
    });

    it("requested during the last expansion still returns 'cancelled'", async () => {
      const w = await walk(
        { a: lively('a') },
        {
          onCall: (call, { runId }) => {
            if (call.call === 'similarChannels') ledgerModule.cancelRun(runId);
          },
        },
      );
      expect(w.expansions()).toEqual(['a']);
      expect(w.reads()).toEqual(['a']);
      expect(w.result).toEqual({ outcome: 'cancelled' });
    });
  });
});
