// Comments of two selections of a comparison (#163): nothing is compared comment by comment; each set
// says how it was chosen, when, and how many of how many it fetched.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { commentsApp } from './helpers/commentsApp.js';
import { seedSelection } from './helpers/commentedSelection.js';
import type { SelectionChanges } from '../src/shared/changes.js';
import { appOf } from './helpers/appOf.js';

let t: Awaited<ReturnType<typeof commentsApp>>;
beforeAll(async () => {
  t = await commentsApp(async () => {
    const { registerRuns } = await import('../src/server/api/runs.js');
    const { registerChanges } = await import('../src/server/changes/routes.js');
    const { registerComments } = await import('../src/server/comments/routes.js');
    return appOf(registerRuns, registerChanges, registerComments);
  });
});
afterAll(() => t.close());

describe('comments of two selections', () => {
  it('shows both sets with how they were chosen and how many of how many, and compares none', async () => {
    const posts = [{ msgId: 3, comments: 30, thread: { size: 30 } }];
    const first = await seedSelection(t.fake, [{ username: 'quayside', tgId: '900', posts }]);
    const second = await seedSelection(t.fake, [{ username: 'pierhead', tgId: '901', posts }]);
    const { setRefreshOf } = await import('../src/server/db/refreshLine.js');
    setRefreshOf('collection', second.collectionId, { id: first.collectionId, name: null, createdAt: new Date().toISOString() });
    await t.fetchComments(first.selectionId, { total: 10, perPost: 10 });
    await t.fetchComments(second.selectionId);

    const { status, body } = await t.json<{ selections: SelectionChanges }>(
      'GET',
      `/api/changes/${first.collectionId}/${second.collectionId}/selections?first=${first.selectionId}&second=${second.selectionId}`,
    );

    expect(status, JSON.stringify(body)).toBe(200);
    const [a, b] = body.selections.comments;
    expect(a).toMatchObject({ fetched: 10, exist: 30, sets: 1, judged: 0 });
    expect(a!.asked).toContain('at most 10 per post');
    expect(b!.fetched).toBe(30);
    // A seeded selection records no question, so nothing is said to be new among what was kept.
    expect(body.selections.sameQuestion).toBe(false);
    expect(body.selections.groups).toBeNull();
  });
});
