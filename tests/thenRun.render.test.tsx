import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { RunNow, choiceToStart } from '../src/client/RunNow.js';
import { ProjectCollectionsView } from '../src/client/collections/ProjectCollections.js';
import { AfterSelection, AskedQuestion } from '../src/client/runs/AfterSelection.js';
import { PhaseStrip } from '../src/client/runs/PhaseStrip.js';
import { followCost } from '../src/shared/followCost.js';
import { withSwitch } from './helpers/claudeModels.js';
import { emptyStats } from '../src/server/db/runs.js';
import { recorded } from '../src/server/snapshot.js';
import type { SelectionDetail } from '../src/shared/collections.js';
import type { RunStats, RunSummary } from '../src/shared/types.js';
import type { ListedPrompt } from '../src/shared/prompts.js';

/** What “Run now” runs on its selection, on the pages (#114). */

const reading = { posts: 4, postsRead: 4, parts: 1, partsFailed: 0, findings: 0 };
const run = (kind: RunSummary['kind'], cost: number, more: Partial<RunSummary> = {}, stats: Partial<RunStats> = {}): RunSummary => {
  const s = { ...emptyStats(), ...stats };
  s.cost = { ...s.cost, chatCalls: cost > 0 ? 2 : 0, chatCostUsd: cost, totalUsd: cost + 0.01 };
  return { id: `run_${kind}_${cost}`, projectId: 'prj_1', projectName: 'Quay', status: 'done', phase: 'done', stats: s, error: null, digestId: null,
    createdAt: '2026-12-01T10:00:00Z', kind, collectionId: 'col_1', selectionId: 'sel_1', analysisId: null, deleted: [], ...more };
};

describe('what follows the selection may cost', () => {
  it('goes by the project’s earlier digests, walks and digest jobs alike', () => {
    const runs = [run('walk', 0.03, {}, { reading }), run('digest', 0.08, {}, { reading }), run('walk', 0.5, { status: 'failed' }, { reading }), run('walk', 0, {}, { thenRun: { choice: 'nothing' } })];
    expect(followCost(runs, 'digest')).toEqual({ min: 0.03, max: 0.09, runs: 2 });
  });

  it('doesn’t go by a digest that went on from a stopped one and paid only for the rest', () => {
    const runs = [run('digest', 0.01, {}, { reading, continues: { runId: 'run_a', costUsd: 0.07 } }), run('digest', 0.08, {}, { reading })];
    expect(followCost(runs, 'digest')).toEqual({ min: 0.09, max: 0.09, runs: 1 });
  });

  it('doesn’t go by a run on the Claude subscription, whose dollars are Jev’s alone', () => {
    const onClaude = run('question', 0.02, {}, { promptId: 'positions' });
    onClaude.stats.cost = { ...onClaude.stats.cost, chatCostUsd: 0, totalUsd: 0.001, subscriptionTokens: 4000 };
    expect(followCost([onClaude], 'positions')).toBeNull();
  });

  it('on the Claude subscription goes by its runs, in their tokens, and not by OpenRouter’s', () => {
    const onClaude = run('question', 0, {}, { promptId: 'positions' });
    onClaude.stats.cost = { ...onClaude.stats.cost, totalUsd: 0, subscriptionTokens: 4000 };
    const runs = [onClaude, run('question', 0.02, {}, { promptId: 'positions' })];
    expect(followCost(runs, 'positions', 'medium', true)).toEqual({ min: 0, max: 0, runs: 1, tokens: { min: 4000, max: 4000 } });
    const page = renderToStaticMarkup(withSwitch(true, <RunNow lookbackHours={168} onStart={() => {}} prompts={prompts} runs={runs} thenRun="positions" />));
    expect(page).toContain('This prompt took about 4,000 tokens on your Claude subscription in the last run');
    expect(page).not.toContain('$');
  });

  it('doesn’t go by digests from before the readers, which left most posts unread', () => {
    expect(followCost([run('walk', 0.03), run('digest', 0.02)], 'digest')).toBeNull();
    expect(followCost([run('walk', 0.09, {}, { reading }), run('walk', 0.03)], 'digest')).toEqual({ min: 0.09, max: 0.09, runs: 1 });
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

  it('starts what the user picked, although the prompts aren’t there, and else leaves it to the project', () => {
    expect(choiceToStart({ picked: 'nothing', shown: 'nothing', loaded: false })).toBe('nothing');
    expect(choiceToStart({ picked: null, shown: 'prm_1', loaded: false })).toBeUndefined();
    expect(choiceToStart({ picked: null, shown: 'nothing', loaded: true })).toBe('nothing');
  });

  it('gives a range from earlier runs, or says that it can’t be known, and nothing for “nothing”', () => {
    expect(form({ runs: [run('walk', 0.03, {}, { reading }), run('walk', 0.09, {}, { reading })] })).toContain('$0.03 to $0.09');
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
    expect(html).toContain('“<bdi>Who holds which position</bdi>” was asked');
    expect(html).toContain('href="#/analysis/ana_1"');
    expect(html).not.toContain('Write digest');
  });

  const asked = (more: Partial<RunSummary>) =>
    renderToStaticMarkup(
      <AskedQuestion then={{ choice: 'positions', name: 'Dates', runId: 'run_q', analysisId: 'ana_1' }} run={run('question', 0.03, more, { reading: { ...reading, posts: 40, postsRead: 12 } })} cancelling={false} onCancel={() => {}} />,
    );

  it('says how the question stands and what it cost beside the walk, and lets it be cancelled while it runs', () => {
    const going = asked({ status: 'running', phase: 'read' });
    for (const words of ['12 of 40 posts read', '$0.04 so far', 'Cancel']) expect(going).toContain(words);
    const done = asked({});
    expect(done).toContain('$0.04');
    expect(done).not.toContain('so far');
    expect(done).not.toContain('Cancel');
  });

  it('says why the question failed', () => {
    expect(asked({ status: 'failed', error: 'The reader refused <b>.' })).toContain('The reader refused &lt;b&gt;.');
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

describe('the list of runs', () => {
  const rows = (r: RunSummary) => renderToStaticMarkup(<ProjectCollectionsView runs={[r]} data={{ collections: [], digestsWithoutSelection: [] }} />);
  const funnel = { ...emptyStats().funnel, channelsFetched: 2, postsFetched: 10, postsAfterJev: 4, postsInDigest: 3 };

  it('says what a run without a digest kept, not that nothing is in its digest', () => {
    expect(rows(run('walk', 0, {}, { funnel, thenRun: { choice: 'nothing' } }))).toMatch(/10 posts read → 4 kept/);
    expect(rows(run('walk', 0, {}, { funnel }))).toMatch(/10 posts read → 3 in digest/);
  });

  it('counts for a fetch of comments the posts it has comments of, as the set does', () => {
    const comments = { posts: 8, done: 8, read: 45, postsWithComments: 7 };
    expect(rows(run('comments', 0, {}, { comments }))).toContain('45 comments under 7 posts');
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
