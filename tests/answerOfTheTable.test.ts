import { describe, expect, it } from 'vitest';
import { analysisOverTable } from '../src/client/questions/overTable.js';
import type { AnalysisView, FindingView } from '../src/shared/questions.js';

/** The page fetches the analysis and its findings one after the other, and a part can be stored between them (#109). */

const answer = { sections: [], groups: [], names: [], model: 'm', writtenAt: '2026-01-01T00:00:00.000Z', costUsd: 0 };
const analysis = { findings: 2, answer } as unknown as AnalysisView;
const rows = (n: number) => Array.from({ length: n }, () => ({}) as FindingView);

describe('the answer over the table', () => {
  it('stays where the table is the one it counts', () => {
    expect(analysisOverTable(analysis, rows(2))).toBe(analysis);
  });

  it('is left out for a table that has grown meanwhile: its numbers are no longer those', () => {
    expect(analysisOverTable(analysis, rows(3)).answer).toBeNull();
  });
});
