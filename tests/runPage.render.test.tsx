import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PhaseStrip } from '../src/client/runs/PhaseStrip.js';
import { RunPosts } from '../src/client/runs/RunPosts.js';
import { RunLog } from '../src/client/runs/RunLog.js';
import { AfterRun } from '../src/client/runs/AfterRun.js';
import type { PostRecord, RunEvent } from '../src/shared/types.js';
import type { SelectionDetail } from '../src/shared/collections.js';

/** The page of a walk's run: which steps it got through, its posts and what it says afterwards (#93). */

const reached = (phase: string): RunEvent => ({ type: 'phase', data: { phase } }) as unknown as RunEvent;
const strip = (status: 'done' | 'failed' | 'running', phases: string[]) =>
  renderToStaticMarkup(<PhaseStrip status={status} phase={status === 'running' ? (phases.at(-1) as never) : (status as never)} events={phases.map(reached)} />);
const states = (html: string) => [...html.matchAll(/data-state="(\w+)"/g)].map((m) => m[1]);

describe('the steps of a run', () => {
  it('shows all of a finished run as done', () => {
    expect(states(strip('done', ['resolve_seeds', 'crawl']))).toEqual(Array(7).fill('done'));
  });

  it('shows where a failed run stopped, and nothing after it as done', () => {
    expect(states(strip('failed', ['resolve_seeds', 'crawl']))).toEqual(['done', 'stopped', 'todo', 'todo', 'todo', 'todo', 'todo']);
    expect(strip('failed', ['resolve_seeds', 'crawl'])).toContain('(stopped here)');
    expect(states(strip('failed', []))).toEqual(Array(7).fill('todo'));
  });

  it('shows the step a running run is in', () => {
    expect(states(strip('running', ['resolve_seeds', 'crawl', 'jev']))).toEqual(['done', 'done', 'active', 'todo', 'todo', 'todo', 'todo']);
  });
});

const post = (n: number): PostRecord =>
  ({ id: n, channelTgId: '-1001', channelTitle: 'Rock pool diary', msgId: n, date: 1_772_000_000, text: `Crab ${n}`, views: 0, forwards: 0, isForward: false,
    hasMedia: false, links: [], comments: 'unknown', reactions: 'unknown', url: `https://t.me/invented/${n}`, prefilter: 'keep', prefilterReason: null, jev: null, llm: null }) as unknown as PostRecord;

describe('the posts of a run', () => {
  const render = (n: number) =>
    renderToStaticMarkup(<RunPosts posts={Array.from({ length: n }, (_, i) => post(i))} stage="all" onStage={() => {}} selectionId="sel_1" />);

  it('lead to all of them when only the first 200 are shown', () => {
    expect(render(201)).toContain('The first 200 of 201 posts');
    expect(render(201)).toContain('href="#/selection/sel_1"');
    expect(render(200)).not.toContain('first 200');
  });

  it('say once, above the list, that an old collection has no comments and reactions', () => {
    const html = render(3);
    expect(html).toContain('read before comments and reactions were stored');
    expect(html).not.toContain('comments and reactions unknown');
  });
});

describe('the time of an event', () => {
  it('is written the same way whatever the machine’s locale', () => {
    const event = { id: 1, ts: new Date(2026, 11, 7, 15, 4, 5).toISOString(), type: 'log', level: 'info', message: 'Reading' } as unknown as RunEvent;
    expect(renderToStaticMarkup(<RunLog events={[event]} />)).toContain('3:04:05 PM');
  });
});

describe('after a run', () => {
  const selection = { id: 'sel_1', projectId: 'prj_1', status: 'finished', brokeOff: false, snapshot: null, collection: { status: 'incomplete' },
    stages: { read: 100, droppedByPrefilter: 0, withoutAnswer: 0, droppedByJev: 99, kept: 1 } } as unknown as SelectionDetail;

  it('says the warnings of the selection it made', () => {
    const html = renderToStaticMarkup(<AfterRun selection={selection} />);
    expect(html).toContain('Almost nothing is kept');
    expect(html).toContain('The collection is incomplete');
    expect(html).toContain('href="#/selection/sel_1/new/looser"');
    expect(html).toContain('href="#/project/prj_1"');
  });
});
