import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { commentsApp } from '../helpers/commentsApp.js';
import { seedSelection } from '../helpers/commentedSelection.js';
import { appOf } from '../helpers/appOf.js';

/** Deleting comment sets, and what takes them along (#119). */

let t: Awaited<ReturnType<typeof commentsApp>>;
beforeAll(async () => {
  t = await commentsApp(async () => {
    const { registerProjects } = await import('../../src/server/api/projects.js');
    const { registerRuns } = await import('../../src/server/api/runs.js');
    const { registerDeletion } = await import('../../src/server/api/deletion.js');
    const { registerComments } = await import('../../src/server/comments/routes.js');
    return appOf(registerProjects, registerRuns, registerDeletion, registerComments);
  });
});
afterAll(() => t.close());

let next = 0;
async function fetched(comments: { sender?: 'person'; who?: number; text?: string }[]) {
  const n = ++next;
  const made = await seedSelection(t.fake, [{ username: `pier${n}`, tgId: `${200 + n}`, posts: [{ msgId: 1, comments: comments.length, thread: { comments } }] }]);
  const { setId } = await t.fetchComments(made.selectionId);
  return { ...made, setId, n };
}
const count = async (sql: string, ...params: string[]) => {
  const db = await import('../../src/server/db.js');
  return Number(db.getDb().prepare(sql).get(...params)!.n);
};
const onDisk = () =>
  ['db.sqlite', 'db.sqlite-wal']
    .filter((f) => fs.existsSync(path.join(t.tmp, f)))
    .map((f) => fs.readFileSync(path.join(t.tmp, f)).toString('utf8'))
    .join('');
const remove = async (url: string) => {
  const { body } = await t.json('GET', `${url}/deletion`);
  return t.json('DELETE', url, { token: body.token });
};
const commenters = (collectionId: string) => count('SELECT count(*) AS n FROM commenters WHERE collection_id = ?', collectionId);
const numbersOf = async (setId: string, postId: number): Promise<number[]> =>
  (await t.json('GET', `/api/comments/${setId}/posts/${postId}`)).body.comments.map((c: { who: { number: number } }) => c.who.number).reverse();

describe('deleting a comment set', () => {
  it('names it, removes its comments and the commenters nobody needs, and never gives a number twice', async () => {
    const texts = (word: string) => [0, 1, 2].map((who) => ({ sender: 'person' as const, who, text: `${word} number ${who} about the pier`, replyTo: null }));
    const one = await fetched(texts('Zzyzx'));
    // A second set of the same post, of its two newest comments only.
    const two = await t.fetchComments(one.selectionId, { choose: 'newest', perPost: 2 });
    expect(await commenters(one.collectionId)).toBe(3);

    const listed = await t.json('GET', `/api/comments/${one.setId}/deletion`);
    expect(listed.body.list).toMatchObject({ kind: 'comment_set', commentSets: [{ id: one.setId, comments: 3 }] });
    expect((await remove(`/api/comments/${one.setId}`)).status).toBe(200);

    expect((await t.json('GET', `/api/comments/${one.setId}`)).status).toBe(404);
    expect((await t.json('GET', `/api/comments/${two.setId}`)).status).toBe(200);
    // The account of the oldest comment wrote nothing that is left.
    expect(await commenters(one.collectionId)).toBe(2);
    expect(onDisk()).not.toContain('Zzyzx number 0');
    const run = (await t.json('GET', `/api/runs/${one.runId}`)).body.run;
    expect(run).toBeTruthy();

    const before = await numbersOf(two.setId, one.postId(`pier${one.n}/1`));
    const three = await t.fetchComments(one.selectionId);
    const after = await numbersOf(three.setId, one.postId(`pier${one.n}/1`));
    // The account that comes back gets a number that was never used; the others keep theirs.
    expect(after[0]).toBeGreaterThan(3);
    expect(after.slice(1)).toEqual(before);
  });

  it('says in the run what it made was deleted', async () => {
    const one = await fetched([{}]);
    const fetchRun = (await t.json('GET', `/api/comments/${one.setId}`)).body.set.run.id;
    await remove(`/api/comments/${one.setId}`);
    expect((await t.json('GET', `/api/runs/${fetchRun}`)).body.run.deleted).toEqual(['comment_set']);
  });

  it('is refused while the fetch runs, which also keeps the selection and the collection', async () => {
    const made = await seedSelection(t.fake, [{ username: 'quayside', tgId: '999', posts: [{ msgId: 1, comments: 2, thread: { size: 2 } }] }]);
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    t.fake.beforeRequest(async (_n, request) => {
      if (request.msgId === 1) await held;
    });
    const started = await t.json('POST', `/api/selections/${made.selectionId}/comments`, {});
    for (const url of [`/api/comments/${started.body.commentSetId}`, `/api/selections/${made.selectionId}`, `/api/collections/${made.collectionId}`]) {
      const res = await remove(url);
      expect(res.status, url).toBe(409);
      expect(res.body.error).toMatch(/A job that fetches or judges comments is using it/);
    }
    release();
    await t.ended(started.body.runId);
  });
});

describe('deleting what comment sets belong to', () => {
  it.each(['selection', 'collection', 'project'] as const)('names the comment sets of a %s, and takes them and the key with it', async (kind) => {
    const word = `Qwyjibo ${kind}`;
    const one = await fetched([{ sender: 'person', who: 1, text: `${word} at the harbour` }]);
    const id = { selection: one.selectionId, collection: one.collectionId, project: one.projectId }[kind];
    const url = `/api/${kind}s/${id}`;
    const listed = await t.json('GET', `${url}/deletion`);
    expect(listed.body.list.commentSets).toEqual([{ id: one.setId, createdAt: expect.any(String), comments: 1 }]);
    expect((await t.json('DELETE', url, { token: listed.body.token })).status).toBe(200);
    expect(await count('SELECT count(*) AS n FROM comment_sets WHERE id = ?', one.setId)).toBe(0);
    expect(await commenters(one.collectionId)).toBe(0);
    expect(await count('SELECT count(*) AS n FROM collection_keys WHERE collection_id = ?', one.collectionId)).toBe(kind === 'selection' ? 1 : 0);
    expect(onDisk()).not.toContain(word);
  });
});
