// The analysis as it may stand over a table of findings that was fetched after it.

import type { AnalysisView, FindingView } from '../../shared/questions';

/** Without its answer where the table has other findings than it counts: a part was stored meanwhile (#109). */
export const analysisOverTable = (analysis: AnalysisView, findings: FindingView[]): AnalysisView =>
  findings.length === analysis.findings ? analysis : { ...analysis, answer: null };
