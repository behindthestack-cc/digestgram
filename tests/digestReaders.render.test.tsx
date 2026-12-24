import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { digestRows } from '../src/client/runs/digestRows.js';
import { PhaseStrip } from '../src/client/runs/PhaseStrip.js';
import { DigestRun } from '../src/client/runs/DigestRun.js';
import { emptyStats } from '../src/server/db/runs.js';
import type { RunEvent, RunPhase, RunStats, RunSummary } from '../src/shared/types.js';

/** What the pages of a run say of a digest written with readers (#105), and of one from before. */

const stats = (over: Partial<RunStats> = {}, funnel: Partial<RunStats['funnel']> = {}): RunStats => ({
  ...emptyStats(),
  ...over,
  funnel: { ...emptyStats().funnel, ...funnel },
});
const reading = { posts: 500, postsRead: 480, parts: 5, partsFailed: 1, findings: 0, note: '20 posts weren’t read.' };
const labelled = (s: RunStats) => digestRows(s).map((r) => `${r.label}: ${r.value}`);

describe('the last rows of a run’s funnel', () => {
  it('say what the readers read and what the writer got, in full and as gists', () => {
    expect(labelled(stats({ reading }, { postsAfterLlm: 500, postsInDigest: 210, postsInFull: 90, postsAsGist: 120 }))).toEqual([
      'Read by the readers: 480',
      'Given to the writer in full: 90',
      'Given to the writer as a gist: 120',
    ]);
  });
  it('count nothing before the reading has begun', () => {
    expect(labelled(stats())).toEqual(['Read by the readers: 0', 'Given to the writer in full: 0', 'Given to the writer as a gist: 0']);
  });
  it('stay as they were for a run from before', () => {
    expect(labelled(stats({ llmFilterUsed: true }, { postsAfterLlm: 40, postsInDigest: 12 }))).toEqual(['After filter model: 40', 'Handed to the writer: 12']);
    expect(labelled(stats({}, { postsAfterLlm: 9, postsInDigest: 9 }))).toEqual(['Filter model skipped (small corpus): 9', 'Handed to the writer: 9']);
  });
});

const event = (phase: RunPhase): RunEvent => ({ id: 1, ts: 0, type: 'phase', level: 'info', message: phase, data: { phase } });
const strip = (phase: RunPhase, ...phases: RunPhase[]) => renderToStaticMarkup(<PhaseStrip status="running" phase={phase} events={phases.map(event)} />);

describe('the steps of a run', () => {
  it('call the step before the writer “Read”, and mark it while the readers work', () => {
    const html = strip('read', 'jev', 'read');
    expect(html).toMatch(/data-state="active"[^>]*>(<span[^>]*><\/span>)?Read</);
    expect(html).not.toContain('>Filter<');
  });
  it('keep calling it “Filter” for a run that had a filter model or wrote without one', () => {
    expect(strip('write', 'jev', 'llm_filter', 'write')).toContain('>Filter<');
    expect(strip('write', 'jev', 'write')).toContain('>Filter<');
  });
});

const run = (phase: RunPhase, over: RunStats, status: RunSummary['status'] = 'running'): RunSummary => ({
  id: 'run_1', projectId: 'prj_1', projectName: 'Shore', status, phase, stats: over, error: null, digestId: status === 'done' ? 'dig_1' : null,
  createdAt: '2026-03-01T10:00:00.000Z', collectionId: 'col_1', selectionId: 'sel_1', analysisId: null, kind: 'digest',
});
const page = (r: RunSummary) => renderToStaticMarkup(<DigestRun run={r} events={[]} cancelling={false} onCancel={() => {}} />);

describe('the page of a job that writes a digest with readers', () => {
  it('says that readers go through the posts, and that it can still be cancelled', () => {
    const html = page(run('read', stats({ reading })));
    expect(html).toContain('Readers go through every post.');
    expect(html).toContain('until the writer starts');
  });
  it('counts what the writer got, and says once that not every post was read', () => {
    const html = page(run('done', stats({ reading }, { postsAfterJev: 500, postsInDigest: 210, postsInFull: 90, postsAsGist: 120 }), 'done'));
    for (const label of ['Read by the readers', 'Given to the writer in full', 'Given to the writer as a gist']) expect(html).toContain(label);
    expect(html.split('20 posts weren’t read.')).toHaveLength(2);
  });
  it('keeps the numbers of a job from before', () => {
    const html = page(run('done', stats({ llmFilterUsed: true }, { postsAfterJev: 40, postsInDigest: 12 }), 'done'));
    expect(html).toContain('Read by the writer');
    expect(html).not.toContain('gist');
  });
});
