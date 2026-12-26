import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ExportButton } from '../src/client/export/ExportButton.js';
import { AnalysisBody } from '../src/client/questions/AnalysisBody.js';
import { Findings } from '../src/client/questions/Findings.js';
import type { AnalysisView } from '../src/shared/questions.js';

/** One button on every digest and analysis, also incomplete ones, that says it takes all findings (#115). */

const analysis: AnalysisView = {
  id: 'ana_1', selectionId: 'sel_1', runId: null, createdAt: '2026-01-02T10:00:00.000Z', status: 'incomplete',
  question: 'Who?', posts: 2, postsRead: 1, findings: 0, unverified: 0, corrected: 0, postsWithFindings: 0, madeFrom: null, origins: undefined,
  excluded: 0, excludedSince: 0, projectId: 'p', projectName: 'P', collectionId: 'c', selectionName: null, columns: [],
  language: 'English', reader: 'r', parts: [], reconciler: 'x', answer: null, costUsd: 0, reading: null,
};

describe('the export button', () => {
  it('is on an incomplete analysis too, and says that it takes all findings', () => {
    const html = renderToStaticMarkup(<AnalysisBody analysis={analysis} findings={[]} />);
    expect(html).toContain('href="/api/analyses/ana_1/export"');
    expect(html).toContain('Export all findings (ZIP)');
  });

  it('downloads a digest', () => {
    const html = renderToStaticMarkup(<ExportButton of="digests" id="dig_1" />);
    expect(html).toContain('href="/api/digests/dig_1/export"');
    expect(html).toContain('download');
    expect(html).toContain('Export (ZIP)');
  });

  it('isn’t with the findings of a trial, which show no page of their own', () => {
    expect(renderToStaticMarkup(<Findings columns={[]} findings={[]} />)).not.toContain('export');
  });
});
