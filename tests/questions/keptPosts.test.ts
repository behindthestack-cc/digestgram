import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { combineWorld, type CombineWorld, type SeedPost } from '../helpers/combineWorld.js';
import { key } from '../helpers/mergeWorld.js';
import { Kept } from '../../src/server/selections/kept.js';
import { appOf } from '../helpers/appOf.js';

/** What two who ask for the price of a question at once share: the posts and the sizes (#170). */

let w: CombineWorld;
let m: typeof import('../../src/server/questions/posts.js') & typeof import('../../src/server/questions/shared.js');
beforeAll(async () => {
  w = await combineWorld(async () => {
    const { registerDeletion } = await import('../../src/server/api/deletion.js');
    return appOf(registerDeletion);
  });
  m = { ...(await import('../../src/server/questions/posts.js')), ...(await import('../../src/server/questions/shared.js')) };
});
afterAll(() => w.close());

/** Work that ends when it is told to. */
function held() {
  let done!: (value: string) => void;
  let fail!: (err: Error) => void;
  const promise = new Promise<string>((resolve, reject) => ((done = resolve), (fail = reject)));
  return { promise, done, fail };
}

describe('work that two ask for at once', () => {
  it('is done once, and each key gets its own answer', async () => {
    const kept = new Kept<Promise<string>>(2);
    const make = vi.fn(async (of: string) => of);
    const ask = (of: string) => m.shared(kept, of, () => make(of));
    expect(await Promise.all([ask('a'), ask('a'), ask('b'), ask('c'), ask('a')])).toEqual(['a', 'a', 'b', 'c', 'a']);
    // 'a' was pushed out by 'b' and 'c', and so is made again.
    expect(make.mock.calls.map(([of]) => of)).toEqual(['a', 'b', 'c', 'a']);
  });

  it('isn’t kept when it fails, and a failure never removes a newer try', async () => {
    const kept = new Kept<Promise<string>>(1);
    const first = held();
    const failed = m.shared(kept, 'a', () => first.promise);
    // Pushed out and asked again while the first try still runs.
    await m.shared(kept, 'b', async () => 'b');
    const second = m.shared(kept, 'a', async () => 'second');
    first.fail(new Error('no'));
    await expect(failed).rejects.toThrow('no');
    expect(m.shared(kept, 'a', async () => 'third')).toBe(second);

    await expect(m.shared(kept, 'd', async () => Promise.reject(new Error('no')))).rejects.toThrow('no');
    expect(await m.shared(kept, 'd', async () => 'afresh')).toBe('afresh');
  });
});

describe('the posts of a selection', () => {
  const posts: SeedPost[] = Array.from({ length: 3 }, (_, i) => ({ channel: '1', msgId: i + 1, text: `Post ${i}` }));
  const selection = () => w.select(w.collection(w.project(), { posts }), 'a', { kept: posts.map(key) });

  it('are read once for two who ask, and again after the selection was deleted', async () => {
    const id = selection();
    const [a, b] = await Promise.all([m.keptPosts(id), m.keptPosts(id)]);
    expect(a).toBe(b);
    expect(a.posts).toHaveLength(3);
    const { token } = (await w.call('GET', `/api/selections/${id}/deletion`)).body;
    expect((await w.call('DELETE', `/api/selections/${id}`, { token })).status).toBe(200);
    expect((await m.keptPosts(id)).posts).toEqual([]);
  });

  it('aren’t kept when it was still being made as they were asked for, also if it is finished while they are read', async () => {
    const id = selection();
    const become = (status: string) => w.db.getDb().prepare('UPDATE selections SET status = ? WHERE id = ?').run(status, id);
    become('being_made');
    const asked = m.keptPosts(id);
    become('finished');
    const early = await asked;
    expect(await m.keptPosts(id)).not.toBe(early);
  });
});
