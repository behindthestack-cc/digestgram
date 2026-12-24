import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { WriteDigest } from '../src/client/digests/WriteDigest.js';
import { digestSettings } from '../src/client/digests/digestSettings.js';
import { MadeFromCard } from '../src/client/digests/MadeFromCard.js';
import { DigestRun } from '../src/client/runs/DigestRun.js';
import { SelectionView } from '../src/client/pages/Selection.js';
import { emptyStats } from '../src/server/db/runs.js';
import { analysisV2, digestV3, recorded, unknown, type AnalysisSnapshot, type SelectionSnapshot } from '../src/server/snapshot.js';
import type { SelectionDetail } from '../src/shared/collections.js';
import type { RunPhase, RunSummary } from '../src/shared/types.js';

/** Writing a digest from a selection: the button and its warnings, the page of the job, and what the digest's page says it came from (#89). */

const criteria = (known: boolean) => ({
  topicStatement: known ? recorded('Rock pools') : unknown,
  coverage: known ? recorded(['crabs']) : unknown,
  filterRules: known ? recorded<string[]>([]) : unknown,
});

const selection = (kept: number, known = true, status: SelectionDetail['status'] = 'finished'): SelectionDetail => ({
  id: 'sel_1', name: 'Crabs only', status, createdAt: '2026-03-01T10:00:00.000Z', runId: null, costUsd: null, digests: [], madeFromDeleted: false,
  stages: { read: 100, droppedByPrefilter: 10, withoutAnswer: 0, droppedByJev: 90 - kept, kept },
  projectId: 'prj_1', projectName: 'Shore', collection: { id: 'col_1', name: null, status: 'finished', createdAt: '2026-03-01T10:00:00.000Z', window: null },
  snapshot: { criteria: criteria(known), thresholds: { relevanceThreshold: unknown, minSignal: unknown }, jev: { model: unknown }, startedFrom: recorded(null), prefilter: {}, dropKinds: recorded([]), wording: recorded(1) } as unknown as SelectionSnapshot,
});

const offer = (s: SelectionDetail) => renderToStaticMarkup(<WriteDigest selection={s} />);

describe('writing a digest from a selection', () => {
  it('is offered with a word on what it costs', () => {
    const html = offer(selection(12));
    expect(html).toContain('Write digest');
    expect(html).toContain('costs money');
    expect(html).not.toContain('kept no post');
    expect(html).not.toContain('come from the project');
  });

  it('says beforehand that a selection that kept nothing ends without a digest, and stays offered', () => {
    const html = offer(selection(0));
    expect(html).toContain('No posts survived filtering');
    expect(html).not.toContain('disabled=""');
    expect(html).toContain('no model is asked');
    expect(html).not.toContain('The models read');
  });

  it('says that topic and coverage come from the project where the criteria are unknown', () => {
    expect(offer(selection(12, false))).toContain('come from the project');
  });

  it('is part of the page of a selection, but not while it is being made', () => {
    const view = (status?: SelectionDetail['status']) =>
      renderToStaticMarkup(<SelectionView selection={{ ...selection(12, true, status), snapshot: null }} />);
    expect(view()).toContain('Write digest');
    expect(view('being_made')).not.toContain('Write digest');
  });
});

const run = (phase: RunPhase, status: RunSummary['status'] = 'running'): RunSummary => ({
  id: 'run_1', projectId: 'prj_1', projectName: 'Shore', status, phase, stats: emptyStats(), error: null, digestId: status === 'done' ? 'dig_1' : null,
  createdAt: '2026-03-01T10:00:00.000Z', collectionId: 'col_1', selectionId: 'sel_1', analysisId: null, kind: 'digest',
});
const page = (r: RunSummary) => renderToStaticMarkup(<DigestRun run={r} events={[]} cancelling={false} onCancel={() => {}} />);

describe('the page of a job that writes a digest', () => {
  it('can be cancelled before the writer starts', () => {
    const html = page(run('llm_filter'));
    expect(html).toContain('Cancel');
    expect(html).toContain('until the writer starts');
  });

  it('says that it is too late once the writer works', () => {
    const html = page(run('write'));
    expect(html).not.toContain('>Cancel<');
    expect(html).toContain('too late to cancel');
  });

  it('links to the digest and the selection when done', () => {
    const html = page(run('done', 'done'));
    expect(html).toContain('#/selection/sel_1');
    expect(html).toContain('Open digest');
  });
});

const LIMITS = Object.keys(analysisV2.shape.limits.shape);
const known = <T,>(v: T) => recorded(v);
const snapshot = (fromProject: string[]): AnalysisSnapshot =>
  ({
    version: 2,
    topicStatement: known('Rock pools'), coverage: known(['crabs']), filterRules: unknown, sections: known(['Tides']),
    sourceNote: known(''), language: known('en'), criteriaFromProject: known(fromProject), reasoningEffort: known(null), proofreading: known(true), wording: known(1),
    window: { sinceUnix: known(1_764_547_200), untilUnix: { origin: 'reconstructed', reconstructed: 1_764_633_600, from: 'its first event' } },
    models: { writer: known('a/writer'), filter: known('a/filter'), proofread: known('a/filter'), jev: known(null) },
    limits: { ...Object.fromEntries(LIMITS.map((key) => [key, unknown])), writerMaxInputChars: known(60_000) },
  }) as unknown as AnalysisSnapshot;
const made = (s: AnalysisSnapshot | null) =>
  renderToStaticMarkup(
    <MadeFromCard madeFrom={{ selection: { id: 'sel_1', name: 'Crabs only', runId: null, status: 'finished', createdAt: '2026-03-01T10:00:00.000Z', collectionId: 'col_1' }, snapshot: s }} />,
  );

describe('what a digest’s page says it was made from', () => {
  it('names the selection and its criteria', () => {
    const html = made(snapshot([]));
    expect(html).toContain('#/selection/sel_1');
    expect(html).toContain('Crabs only');
    // A made name can read as part of the sentence, "from Relevance from 0.40", so it stands in quotes.
    expect(html.replace(/<[^>]*>/g, '')).toContain('Made from the selection “Crabs only”.');
    expect(html).toContain('crabs');
    expect(html).toContain('unknown');
    expect(html).toContain('Rock pools');
    expect(html).toContain('English');
    expect(html).not.toContain('from the project');
  });

  it('has every other value that shaped it one click away, with where it came from', () => {
    const html = made(snapshot([]));
    expect(html).toContain('2025-12-02 00:00 UTC <span class="text-[12px] text-warn">(reconstructed from its first event)');
    expect(html).toContain('60,000');
    expect(html).toContain('Jev was off');
    const s = snapshot([]);
    const groups = [s.limits, s.models, s.window, { effort: s.reasoningEffort, proofreading: s.proofreading, wording: s.wording }];
    expect(digestSettings(s)).toHaveLength(groups.flatMap((g) => Object.keys(g)).length);
  });

  it('says when topic or coverage came from the project', () => {
    expect(made(snapshot(['topicStatement']))).toContain('from the project');
  });

  it('shows of a digest written with readers their settings and no filter stage', () => {
    const limits = Object.keys(digestV3.shape.limits.shape);
    const s = {
      ...snapshot([]),
      version: 3,
      readerReasoningEffort: known('low'),
      models: { writer: known('a/writer'), reader: known('a/reader'), proofread: known('a/filter'), jev: known(null) },
      limits: { ...Object.fromEntries(limits.map((key) => [key, unknown])), fullShare: known(0.75), writerMaxInputChars: known(60_000) },
    } as unknown as AnalysisSnapshot;
    const html = made(s);
    expect(html).toContain('Reader model');
    expect(html.replaceAll('\u200b', '')).toContain('a/reader');
    expect(html).toContain('75%');
    expect(html).not.toMatch(/filter model|Filter temperature/i);
    const groups = [limits, Object.keys((s as { models: object }).models), Object.keys(s.window), ['effort', 'readerEffort', 'proofreading', 'wording']];
    expect(digestSettings(s)).toHaveLength(groups.flat().length);
  });

  it('says so when the selection is unknown', () => {
    expect(renderToStaticMarkup(<MadeFromCard madeFrom={null} />)).toContain('unknown');
  });
});
