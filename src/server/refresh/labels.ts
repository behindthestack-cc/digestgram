// The names of a refresh's steps, and of what can be ticked: no two of them alike (#165).

import type { PlanAnalysis } from '../../shared/refresh.js';

/** Each of these, with its number where another reads the same; `read` is what is read, where that is more than the label. */
export function numbered(labels: string[], read = labels): string[] {
  return labels.map((label, i) => {
    const same = read.flatMap((r, at) => (r === read[i] ? [at] : []));
    return same.length > 1 ? `${label} (${same.indexOf(i) + 1} of ${same.length})` : label;
  });
}

/** What can be ticked below one selection: a question and a digest may share a name, their kind stands before it. */
export function ticksOf(analyses: PlanAnalysis[]): PlanAnalysis[] {
  const labels = numbered(analyses.map((a) => a.label), analyses.map((a) => `${a.kind} ${a.label}`));
  return analyses.map((a, i) => ({ ...a, label: labels[i]! }));
}

/** The steps of the questions and digests of these selections: one that another selection has too says of which it is. */
export function analysisSteps(selections: { label: string; analyses: PlanAnalysis[] }[]): Map<string, string> {
  const own = (a: PlanAnalysis) => `${a.kind === 'question' ? 'Question' : 'Digest'} “${a.label}”`;
  const all = selections.flatMap((selection) => selection.analyses.map((a) => ({ id: a.id, selection, label: own(a) })));
  const labels = numbered(
    all.map(({ label, selection }) => (all.some((other) => other.label === label && other.selection !== selection) ? `${label} on “${selection.label}”` : label)),
  );
  return new Map(all.map(({ id }, i) => [id, labels[i]!]));
}
