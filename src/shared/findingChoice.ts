// Which posts a choice of findings means. The page shows the numbers with it and the server makes the
// selection with it, so that the two can't differ.

import type { UnifiedName } from './answers.js';
import { filterFindings, type FindingFilter } from './findingFilter.js';
import type { Column, FindingView } from './questions.js';

export interface Choice {
  findings: FindingView[];
  /** Each post once. */
  postIds: number[];
  /** Findings that were asked for but name no post. */
  withoutPost: number;
  excludedLeftOut: number;
}

function choiceOf(asked: FindingView[], excludedLeftOut: number): Choice {
  const findings = asked.filter((f) => f.postId !== null);
  return {
    findings,
    postIds: [...new Set(findings.map((f) => f.postId!))],
    withoutPost: asked.length - findings.length,
    excludedLeftOut,
  };
}

/** The marked ones, excluded or not: excluding and marking are two things. */
export const markedChoice = (findings: FindingView[], ids: ReadonlySet<number>): Choice => choiceOf(findings.filter((f) => ids.has(f.id)), 0);

/** All under the filter. Excluded ones are left out, unless the filter asks for them. */
export function filteredChoice(findings: FindingView[], filter: FindingFilter, columns: Column[], names: UnifiedName[] = []): Choice {
  const shown = filterFindings(findings, filter, columns, names);
  if (filter.excluded === true) return choiceOf(shown, 0);
  const kept = shown.filter((f) => !f.excluded);
  return choiceOf(kept, shown.length - kept.length);
}
