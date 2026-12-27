import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mergeWorld, random, type MergeWorld, type SeedPost } from './helpers/mergeWorld.js';
import { appOf } from './helpers/appOf.js';

/**
 * The prefilter goes through the channels in the order in which their posts are stored and drops a
 * repost that it has seen. A merged collection stores them so that neither side loses its reposts
 * to the other (#159).
 */

let w: MergeWorld;
beforeAll(async () => {
  w = await mergeWorld(async () => {
    const { registerMerge } = await import('../src/server/combine/routes.js');
    return appOf(registerMerge);
  });
});
afterAll(() => w.close());

const WORDS = 'harbour ledger timber orchard rail budget signal tariff glacier archive vessel council quarry meadow lantern bridge cotton ferry pension copper herring anchor crane pilot fog tide buoy wharf'.split(' ');
const next = random(11);
let n = 0;
const text = () => `${++n} ${Array.from({ length: 16 }, () => WORDS[next(WORDS.length)]).join(' ')}`;

/** Channels of one side, each with the given texts. */
const side = (prefix: string, byChannel: string[][]): SeedPost[] =>
  byChannel.flatMap((texts, c) => texts.map((t, m) => ({ channel: `${prefix}${String(c).padStart(2, '0')}`, msgId: m + 1, text: t, views: 100 })));

async function lost(a: SeedPost[], b: SeedPost[]): Promise<[number, number]> {
  const project = w.project();
  const ids = [w.collection(project, { posts: a }), w.collection(project, { posts: b })];
  const merged = await w.merge(project, [[ids[0]!, 'a'], [ids[1]!, 'b']]);
  const { prefilterStored, appliedRules } = await import('../src/server/selections/prefiltering.js');
  const { getConfig } = await import('../src/server/config.js');
  const verdicts = prefilterStored(merged, appliedRules(null, getConfig().prefilter).rules);
  const posts = w.db.postsInReadingOrder(merged);
  const share = (prefix: string) => {
    const own = posts.filter((p) => p.channelTgId.startsWith(prefix));
    return own.filter((p) => !verdicts.get(p.id)!.keep).length / own.length;
  };
  return [share('1'), share('2')];
}

const blocks = (count: number, size: number) => Array.from({ length: count }, () => Array.from({ length: size }, text));

describe('two mirrored sides of reposts', () => {
  it('lose about half each, not one side everything', async () => {
    const shared = blocks(10, 4);
    for (const loss of await lost(side('1', shared), side('2', shared))) {
      expect(loss).toBeGreaterThanOrEqual(0.3);
      expect(loss).toBeLessThanOrEqual(0.6);
    }
  });

  it('lose about half each when the other side’s channels come in the opposite order', async () => {
    const shared = blocks(10, 4);
    for (const loss of await lost(side('1', shared), side('2', [...shared].reverse()))) expect(loss).toBeLessThanOrEqual(0.6);
  });

  it('stores the channels by their place within their part, the parts in proportion to their size', async () => {
    const project = w.project();
    const a = w.collection(project, { posts: side('1', blocks(4, 2)) });
    const b = w.collection(project, { posts: side('2', blocks(2, 2)) });
    const merged = await w.merge(project, [[a, 'a'], [b, 'b']]);
    const order = [...new Set(w.db.postsInReadingOrder(merged).map((p) => p.channelTgId))];
    expect(order).toEqual(['100', '200', '101', '102', '201', '103']);
  });
});
