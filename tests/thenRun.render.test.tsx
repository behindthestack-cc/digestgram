import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { RunNow } from '../src/client/RunNow.js';
import { AfterSelection } from '../src/client/runs/AfterSelection.js';
import { PhaseStrip } from '../src/client/runs/PhaseStrip.js';
import { followCost } from '../src/shared/followCost.js';
import { emptyStats } from '../src/server/db/runs.js';
import { recorded } from '../src/server/snapshot.js';
import type { SelectionDetail } from '../src/shared/collections.js';
import type { RunStats, RunSummary } from '../src/shared/types.js';
import type { ListedPrompt } from '../src/shared/prompts.js';

/** What “Run now” runs on its selection, on the pages (#114). */

const run = (kind: RunSummary['kind'], cost: number, more: Partial<RunSummary> = {}, stats: Partial<RunStats> = {}): RunSummary => {
  const s = { ...emptyStats(), ...stats };
  s.cost = { ...s.cost, chatCalls: cost > 0 ? 2 : 0, chatCostUsd: cost, totalUsd: cost + 0.01 };
  return { id: `run_${kind}_${cost}`, projectId: 'prj_1', projectName: 'Quay', status: 'done', phase: 'done', stats: s, error: null, digestId: null,
    createdAt: '2026-12-01T10:00:00Z', kind, collectionId: 'col_1', selectionId: 'sel_1', analysisId: null, deleted: [], ...more };
};

describe('what follows the selection may cost', () => {
  it('goes by the project’s earlier digests, walks and digest jobs alike', () => {
    const runs = [run('walk', 0.03), run('digest', 0.08), run('walk', 0.5, { status: 'failed' }), run('walk', 0, {}, { thenRun: { choice: 'nothing' } })];
    expect(followCost(runs, 'digest')).toEqual({ min: 0.03, max: 0.09, runs: 2 });
  });

  it('goes by earlier questions of the same prompt', () => {
    const runs = [run('question', 0.02, {}, { promptId: 'positions' }), run('question', 0.4, {}, { promptId: 'timeline' }), run('trial', 0.001, {}, { promptId: 'positions' })];
    expect(followCost(runs, 'positions')).toEqual({ min: 0.03, max: 0.03, runs: 1 });
  });

  it('is unknown without an earlier run, and there is none for “nothing”', () => {
    expect(followCost([], 'digest')).toBeNull();
    expect(followCost([run('walk', 0.03)], 'positions')).toBeNull();
  });
});

const prompts = [
  { id: 'positions', kind: 'supplied', name: 'Who holds which position' },
  { id: 'prm_1', kind: 'saved', name: 'سؤال درباره بندر' },
] as ListedPrompt[];

const form = (props: Partial<Parameters<typeof RunNow>[0]> = {}) =>
  renderToStaticMarkup(<RunNow lookbackHours={168} onStart={() => {}} prompts={prompts} runs={[]} {...props} />);
const selected = (html: string) => [...html.matchAll(/<option value="([^"]*)" selected="">/g)].map((m) => m[1]);

describe('the choice “then run” of the form', () => {
  it('offers nothing, the digest and every prompt, and starts with the digest where nothing is remembered', () => {
    const html = form();
    for (const words of ['then run', '>Nothing</option>', '>The digest</option>', 'Who holds which position', 'سؤال درباره بندر']) expect(html).toContain(words);
    expect(selected(html)).toContain('digest');
  });

  it('starts with the last choice', () => {
    expect(selected(form({ thenRun: 'prm_1' }))).toContain('prm_1');
  });

  it('asks for a new choice when the remembered prompt was deleted, and still lets the run start', () => {
    const html = form({ thenRun: 'prm_gone' });
    expect(html).toContain('was deleted');
    expect(selected(html)).toContain('nothing');
    expect(html).not.toContain('disabled=""');
  });

  it('gives a range from earlier runs, or says that it can’t be known, and nothing for “nothing”', () => {
    expect(form({ runs: [run('walk', 0.03), run('walk', 0.09)] })).toContain('$0.03 to $0.09');
    expect(form()).toContain('can’t be known before the walk');
    const none = form({ thenRun: 'nothing' });
    expect(none).not.toContain('can’t be known');
    expect(none).not.toContain('$');
  });
});

const selection = {
  id: 'sel_1', projectId: 'prj_1', name: null, status: 'finished', digests: [], snapshot: { criteria: { topicStatement: recorded('t'), coverage: recorded([]) } },
  stages: { read: 10, droppedByPrefilter: 0, kept: 4, withoutAnswer: 0 }, collection: { id: 'col_1', status: 'finished' },
} as unknown as SelectionDetail;

const after = (more: Partial<RunSummary>, stats: Partial<RunStats> = {}, made: SelectionDetail = selection) =>
  renderToStaticMarkup(<AfterSelection run={run('walk', 0, more, stats)} selection={made} />);

describe('the page of a run, after the selection', () => {
  it('offers what to run next where nothing was chosen', () => {
    const html = after({}, { thenRun: { choice: 'nothing' } });
    expect(html).toContain('Write digest');
    expect(html).toContain('href="#/selection/sel_1/ask"');
  });

  it('leads to the question that was started', () => {
    const html = after({}, { thenRun: { choice: 'positions', name: 'Who holds which position', runId: 'run_q', analysisId: 'ana_1' } });
    expect(html).toContain('Who holds which position');
    expect(html).toContain('href="#/run/run_q"');
    expect(html).not.toContain('Write digest');
  });

  it('says which stage failed and offers it again from the selection', () => {
    const digest = after({ status: 'failed', error: 'x' });
    expect(digest).toContain('Writing the digest failed');
    expect(digest).toContain('Write digest');
    expect(after({ status: 'cancelled' })).toContain('Writing the digest was cancelled');
    const prompt = after({ status: 'failed', error: 'x' }, { thenRun: { choice: 'positions', name: 'Who holds which position' } });
    expect(prompt).toContain('Asking failed');
    expect(prompt).toContain('href="#/selection/sel_1/ask"');
    // Its error says that the walk and the selection are kept; the card doesn't say it again.
    expect(prompt).not.toContain('finished and kept');
    expect(digest).toContain('finished and kept');
  });

  it('says nothing when the walk or the selection didn’t finish, or the digest is there', () => {
    expect(after({ status: 'failed' }, {}, { ...selection, status: 'incomplete' })).toBe('');
    expect(after({ status: 'done', digestId: 'dig_1' })).toBe('');
    expect(after({ status: 'running' })).toBe('');
  });
});

describe('the steps of a run that writes no digest', () => {
  it('shows Jev’s as done when the selection is, although the run failed after it', () => {
    const html = renderToStaticMarkup(<PhaseStrip status="failed" phase="failed" events={[]} digest={false} selected />);
    expect(html).not.toContain('stopped here');
    expect(html.match(/data-state="done"/g)).toHaveLength(3);
  });

  it('leaves out reading, writing, proofreading and rendering', () => {
    const html = renderToStaticMarkup(<PhaseStrip status="done" phase="done" events={[]} digest={false} />);
    expect(html).toContain('Jev');
    for (const step of ['Read', 'Write', 'Proofread', 'Render']) expect(html).not.toContain(step);
  });
});
