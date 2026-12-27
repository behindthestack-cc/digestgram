/**
 * Selections made straight in the database over the collections of `mergeWorld`, each from plain sets
 * of post keys, and the calls of combining them (#160). `combineWorld(build)` takes what `mergeWorld`
 * takes. `preview`, `start` and `combine` ask the routes of combine, and `selectionPosts` and `keptKeys`
 * those of selections, so a test names those of the functions it uses too.
 */
import type { FastifyInstance } from 'fastify';
import { key, mergeWorld, type SeedPost } from './mergeWorld.js';

/** What a selection says of the posts of its collection: by key. A post in none of the sets was left out by Jev. */
export interface Said {
  kept?: Iterable<string>;
  /** Jev gave no answer. */
  unanswered?: Iterable<string>;
  /** The prefilter dropped it. */
  dropped?: Iterable<string>;
  /** The prefilter dropped it as the same text as another post. */
  repeats?: Iterable<string>;
  /** Never judged, as after a cancel: the selection is incomplete. */
  unjudged?: Iterable<string>;
}

export const rec = <T>(recorded: T) => ({ origin: 'recorded' as const, recorded });
const unknown = { origin: 'unknown' as const };

export function snapshotAbout(topic: string, coverage: string[] = [], filterRules: string[] = [], relevance = 0.5, signal = 0.4) {
  return {
    version: 2 as const,
    criteria: { topicStatement: rec(topic), coverage: rec(coverage), filterRules: rec(filterRules) },
    thresholds: { relevanceThreshold: rec(relevance), minSignal: rec(signal) },
    dropKinds: unknown,
    wording: unknown,
    startedFrom: rec(null),
    prefilter: Object.fromEntries(
      ['minTextLength', 'minViews', 'dropForwards', 'dropLinkOnly', 'dropAdPatterns', 'adPatterns', 'nearDuplicateThreshold', 'languages',
        'linkOnlyMinLetters', 'scriptMinLetters', 'scriptMinShare', 'simhashBits', 'shingles', 'languageScripts'].map((k) => [k, unknown]),
    ),
    jev: { enabled: rec(true), model: rec('typedef/jev'), maxCharsPerPost: unknown, maxPostsPerRequest: unknown, maxCharsPerRequest: unknown, askKind: unknown },
  };
}

export async function combineWorld(build: () => Promise<FastifyInstance>) {
  const w = await mergeWorld(build);
  const selections = await import('../../src/server/db/selections.js');
  const parts = await import('../../src/server/db/parts.js');

  const postsIn = (collectionId: string) =>
    (w.db.getDb().prepare('SELECT id, channel_tg_id, msg_id FROM collection_posts WHERE collection_id = ? ORDER BY id').all(collectionId) as {
      id: number; channel_tg_id: string; msg_id: number;
    }[]).map((p) => ({ id: Number(p.id), channel: p.channel_tg_id, msgId: Number(p.msg_id) }));

  /** A selection of the collection that says of its posts what `said` says. */
  function select(collectionId: string, name: string, said: Said, snapshot: object = snapshotAbout(`Posts about ${name}.`)): string {
    const sets = Object.fromEntries(Object.entries(said).map(([k, v]) => [k, new Set(v as Iterable<string>)])) as Record<keyof Said, Set<string> | undefined>;
    const id = selections.createSelection(collectionId, snapshot as never, name);
    const rows = postsIn(collectionId).flatMap((p) => {
      const k = key(p);
      if (sets.unjudged?.has(k)) return [];
      const repeat = sets.repeats?.has(k);
      const dropped = repeat || sets.dropped?.has(k);
      const kept = sets.kept?.has(k) ?? false;
      const unanswered = sets.unanswered?.has(k);
      return [{
        postId: p.id,
        channelTgId: p.channel,
        prefilter: dropped ? ('drop' as const) : ('keep' as const),
        prefilterReason: repeat ? 'duplicate' : dropped ? 'too_short' : null,
        jev: null,
        verdict: dropped
          ? null
          : unanswered
            ? { relevance: 0, signal: 0, kind: null, keep: false, reason: 'jev_error' }
            : { relevance: kept ? 0.9 : 0.1, signal: kept ? 0.8 : 0.1, kind: null, keep: kept, reason: kept ? null : 'jev_off_topic' },
      }];
    });
    selections.insertSelectionPosts(id, rows);
    parts.close('selection', id, sets.unjudged?.size ? 'incomplete' : 'finished');
    return id;
  }

  const preview = async (first: string, second: string) => (await w.call('POST', '/api/combine/preview', { first, second })).body;

  const start = (first: string, second: string, operation: string, extra: object = {}) =>
    w.call<{ runId: string; error?: string }>('POST', '/api/combine', { first, second, operation, names: ['A', 'B'], ...extra });

  /** Combines through the API and waits; the new selection's id and the collection it is in. */
  async function combine(first: string, second: string, operation: string, extra: object = {}) {
    const started = await start(first, second, operation, extra);
    if (started.status !== 202) throw new Error(started.body.error);
    const run = await w.waitRun(started.body.runId);
    if (run.status !== 'done') throw new Error(run.error ?? run.status);
    return { id: run.selectionId!, collectionId: run.collectionId!, runId: run.id };
  }

  /** Every post of a selection as its page lists it, at a stage or all. */
  async function selectionPosts(id: string, stage?: string) {
    const out: any[] = [];
    let after: string | null = null;
    do {
      const res: any = (await w.call('GET', `/api/selections/${id}/posts?limit=200${stage ? `&stage=${stage}` : ''}${after ? `&after=${after}` : ''}`)).body;
      out.push(...res.posts);
      after = res.next;
    } while (after);
    return out;
  }

  const keptKeys = async (id: string) => (await selectionPosts(id, 'kept')).map((p) => keyOfPost(p)).sort();

  return { ...w, select, postsIn, preview, start, combine, selectionPosts, keptKeys };
}

export const keyOfPost = (p: { channelTgId: string; msgId: number }) => `${p.channelTgId}:${p.msgId}`;
export type CombineWorld = Awaited<ReturnType<typeof combineWorld>>;
export type { SeedPost };
