import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { commentsApp } from './helpers/commentsApp.js';
import { seedSelection } from './helpers/commentedSelection.js';
import { parseCsv } from './helpers/parseCsv.js';
import { unzip } from './helpers/unzip.js';
import { appOf } from './helpers/appOf.js';

/** The table of posts of a comment set of a combined selection says each post's origin (#162). */

let t: Awaited<ReturnType<typeof commentsApp>>;
beforeAll(async () => {
  t = await commentsApp(async () => {
    const { registerRuns } = await import('../src/server/api/runs.js');
    const { registerCombine } = await import('../src/server/combined/routes.js');
    const { registerComments } = await import('../src/server/comments/routes.js');
    const { registerCommentExport } = await import('../src/server/export/commentRoutes.js');
    return appOf(registerRuns, registerCombine, registerComments, registerCommentExport);
  });
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await t.close();
});

it('has the column Origin in posts.csv, several origins one per line', async () => {
  const thread = { size: 2, comments: [{ text: 'one' }, { text: 'two' }] };
  const { selectionId } = await seedSelection(t.fake, [
    { username: 'harbour', tgId: '100', posts: [1, 2, 3].map((msgId) => ({ msgId, comments: 2, thread: thread as never })) },
  ]);
  const db = await import('../src/server/db.js');
  const selections = await import('../src/server/db/selections.js');
  const parts = await import('../src/server/db/parts.js');
  const collectionId = db.selectionRecord(selectionId)!.collectionId;
  const unknown = { origin: 'unknown' };
  const snapshot = {
    version: 2,
    criteria: { topicStatement: unknown, coverage: unknown, filterRules: unknown },
    thresholds: { relevanceThreshold: unknown, minSignal: unknown },
    dropKinds: unknown,
    wording: unknown,
    startedFrom: unknown,
    prefilter: Object.fromEntries(
      ['minTextLength', 'minViews', 'dropForwards', 'dropLinkOnly', 'dropAdPatterns', 'adPatterns', 'nearDuplicateThreshold', 'languages', 'linkOnlyMinLetters', 'scriptMinLetters', 'scriptMinShare', 'simhashBits', 'shingles', 'languageScripts'].map((k) => [k, unknown]),
    ),
    jev: { enabled: unknown, model: unknown, maxCharsPerPost: unknown, maxPostsPerRequest: unknown, maxCharsPerRequest: unknown, askKind: unknown },
  };
  const posts = db.getDb().prepare('SELECT id, msg_id, channel_tg_id FROM collection_posts WHERE collection_id = ?').all(collectionId) as { id: number; msg_id: number; channel_tg_id: string }[];
  const keeping = (name: string, kept: number[]) => {
    const id = selections.createSelection(collectionId, snapshot as never, name);
    selections.insertSelectionPosts(
      id,
      posts.map((p) => ({
        postId: p.id, channelTgId: p.channel_tg_id, prefilter: 'keep' as const, prefilterReason: null, jev: null,
        verdict: { relevance: 0.9, signal: 0.9, kind: null, keep: kept.includes(Number(p.msg_id)), reason: kept.includes(Number(p.msg_id)) ? null : 'jev_off_topic' },
      })),
    );
    parts.close('selection', id, 'finished');
    return id;
  };
  const started = await t.json('POST', '/api/combine', { first: keeping('first', [1, 2]), second: keeping('second', [2, 3]), operation: 'either', names: ['=A', 'B'] });
  expect(started.status, JSON.stringify(started.body)).toBe(202);
  const combined = (await t.ended(started.body.runId)).selectionId as string;
  const { setId } = await t.fetchComments(combined, { perPost: 10, total: 100 });
  const file = unzip((await t.app.inject({ method: 'GET', url: `/api/comments/${setId}/export` })).rawPayload);
  const [head, ...rows] = parseCsv(file['posts.csv']!);
  const origin = head!.indexOf('Origin');
  expect(origin).toBeGreaterThan(-1);
  expect(rows.map((r) => r[origin]).sort()).toEqual(["'=A", "'=A\nB", 'B']);
  expect(file['method.md']!.replace(/\\/g, '')).toContain('one origin per line');
});
