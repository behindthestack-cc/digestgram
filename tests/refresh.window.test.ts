import './fixtures/bubble.js';
import { describe, expect, it } from 'vitest';
import { getConfig } from '../src/server/config.js';
import { planRun, snapshotsOf } from '../src/server/pipeline/runPlan.js';
import { planWalk, type OldWalk } from '../src/server/refresh/walkPlan.js';
import { recorded } from '../src/server/snapshot.js';
import type { Project } from '../src/shared/types.js';

/** The plan of a refresh's walk: its window and its limits (#161). */

const HOUR = 3600_000;
const now = Date.parse('2026-11-20T12:00:00.400Z');
const project: Project = {
  id: 'prj_1',
  name: 'Port news',
  brief: { description: '', answers: [], keywords: [], topicStatement: 'harbour life', coverage: ['the quay'], sections: [], sourceNote: '', filterRules: [] },
  seeds: [{ tgId: '11', username: 'alpha', title: 'Alpha', participants: 5000 }],
  settings: { depth: 2, lookbackHours: 48, postsPerChannel: 70, maxChannelsTotal: 9, maxSimilarPerChannel: 5, language: 'en' },
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-11-01T00:00:00.000Z',
} as unknown as Project;
/** What a walk of the project recorded, that began so many hours ago. */
function walked(hoursAgo: number): OldWalk {
  const { collection, selection } = snapshotsOf(planRun(project, 48, getConfig(), now - hoursAgo * HOUR));
  return { snapshot: collection, walkSelection: selection, criteriaSelection: null, startedMs: now - hoursAgo * HOUR };
}
const windowOf = (old: OldWalk, window: 'same' | 'since') => planWalk(old, project, window, now).plan.walk.sinceUnix;

describe('the window of a refresh', () => {
  it('is as long as the old one and ends now, whatever the project says today', () => {
    const old = walked(100);
    const { plan, assumed, hours } = planWalk(old, { ...project, settings: { ...project.settings, lookbackHours: 5, depth: 0, postsPerChannel: 3 } }, 'same', now);
    expect(hours).toBe(48);
    // Whole seconds, rounded down: a post of the very second of the edge is read.
    expect(plan.walk.sinceUnix).toBe(Math.floor((now - 48 * HOUR) / 1000));
    expect(plan.walk).toMatchObject({ depth: 2, postsPerChannel: 70 });
    expect(assumed).toEqual([]);
  });

  it('or begins with the second in which the old reading began', () => {
    expect(windowOf(walked(3), 'since')).toBe(Math.floor((now - 3 * HOUR) / 1000));
    expect(windowOf(walked(500), 'since')).toBe(Math.floor((now - 500 * HOUR) / 1000));
  });

  it('is empty and not turned round where the clock was set back', () => {
    const { plan } = planWalk(walked(-5), project, 'since', now);
    expect(plan.walk.sinceUnix).toBe(Math.floor(now / 1000));
    expect(plan.lookbackHours).toBe(1);
  });
});

describe('the limits of a refresh', () => {
  it('are those of then, but no more joins than the account may make today, which is said', () => {
    const allowed = getConfig().telegram.maxJoinsPerRun;
    const old = walked(1);
    old.snapshot!.joinCap = recorded(allowed + 3);
    const { plan, assumed } = planWalk(old, project, 'same', now);
    expect(plan.walk.maxJoinsPerRun).toBe(allowed);
    expect(assumed).toEqual([{ what: 'Join cap', used: String(allowed), from: `the config file as it is now, which allows fewer than the ${allowed + 3} of then` }]);
    old.snapshot!.joinCap = recorded(0);
    expect(planWalk(old, project, 'same', now)).toMatchObject({ plan: { walk: { maxJoinsPerRun: 0 } }, assumed: [] });
  });

  it('come from today, and are named, where a collection says nothing at all', () => {
    const { plan, assumed } = planWalk({ snapshot: null, walkSelection: null, criteriaSelection: null, startedMs: now - HOUR }, project, 'same', now);
    expect(plan.walk).toMatchObject({ depth: 2, postsPerChannel: 70 });
    expect(plan.brief.topicStatement).toBe('harbour life');
    const what = assumed.map((a) => a.what);
    expect(what).toEqual(expect.arrayContaining(['Window length in hours', 'Depth', 'Seed channels', 'Topic', 'Relevance threshold']));
    expect(new Set(what).size, 'each is named once').toBe(what.length);
  });
});
