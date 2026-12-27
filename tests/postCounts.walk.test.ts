import { beforeAll, describe, expect, it } from 'vitest';
import type { PostRecord } from '../src/shared/types.js';
import { good, loadPipeline, setWorld, defaultWorld, waitForRun, type Pipeline } from './fixtures/bubble.js';
import { appOf } from './helpers/appOf.js';

/** A walk stores each post's numbers, and the list of posts shows them (#84). */

describe('the numbers of the posts of a walk', () => {
  let posts: PostRecord[];
  let pipeline: Pipeline;
  let events = '';

  beforeAll(async () => {
    pipeline = await loadPipeline();
    const { db, startRun } = pipeline;
    setWorld({
      ...defaultWorld,
      similar: { alpha: [] },
      posts: {
        alpha: [
          { text: good(1, 'rates'), views: 9, comments: 41, reactions: [{ kind: 'emoji', emoji: '🔥', count: 12 }, { kind: 'paid', count: 2 }] },
          { text: good(2, 'liquidity'), views: 8, comments: 0, reactions: [] },
          { text: good(3, 'bond auctions'), views: 7, comments: 'none', reactions: [{ kind: 'custom', id: '77', count: 1 }] },
          { text: good(4, 'payments'), views: 6 },
        ],
      },
    });
    const project = db.createProject({
      name: 'Counted',
      brief: { description: '', answers: [], keywords: [], topicStatement: 'Central bank policy', exclusions: [] },
      seeds: [{ tgId: '1', username: 'alpha', title: 'Alpha', participants: 1 }],
      settings: { depth: 0, lookbackHours: 720, postsPerChannel: 50, maxChannelsTotal: 5, maxSimilarPerChannel: 5, language: 'en' },
    });
    const { runId } = await startRun(project.id);
    await waitForRun(db, runId);
    events = JSON.stringify(db.listEvents(runId));
    // Imported here, after the fakes are registered.
    const { registerRuns } = await import('../src/server/api/runs.js');
    const app = appOf(registerRuns);
    await app.ready();
    const res = await app.inject({ method: 'GET', url: `/api/runs/${runId}/posts` });
    posts = res.json().posts.sort((a: PostRecord, b: PostRecord) => a.msgId - b.msgId);
    await app.close();
  });

  it('are the numbers Telegram gave when the post was read', () => {
    expect(posts.map((p) => [p.comments, p.reactions])).toEqual([
      [41, [{ kind: 'emoji', emoji: '🔥', count: 12 }, { kind: 'paid', count: 2 }]],
      [0, []],
      ['none', [{ kind: 'custom', id: '77', count: 1 }]],
      ['unknown', 'unknown'],
    ]);
  });

  it('are not put into the events of the run', () => {
    expect(events).not.toContain('🔥');
  });
});
