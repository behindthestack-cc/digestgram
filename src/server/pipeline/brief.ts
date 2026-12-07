import type { ProjectBrief } from '../../shared/types.js';
import { briefFilterRules, cleaned } from '../../shared/brief.js';

/** The brief's fields and the helpers every stage builds its own input from (ADR 0002). */

/** The brief fields the stages route between themselves (ADR 0002); each consumer builds its own input from them. */
export interface BriefFields {
  topicStatement: string;
  /** Ranked, most important first; empty when the brief has none. */
  coverage: string[];
  sections: string[];
  filterRules: string[];
  sourceNote: string;
}

/** The brief fields the filters read: Jev and the filter model. */
export type FilterBrief = Pick<BriefFields, 'topicStatement' | 'coverage' | 'filterRules'>;

/** The project's brief fields. Filter rules fall back to the legacy exclusions; nothing is rewritten. */
export function topicForProject(project: {
  name: string;
  brief: Pick<ProjectBrief, 'description' | 'topicStatement' | 'coverage' | 'sections' | 'filterRules' | 'exclusions' | 'sourceNote'>;
}): BriefFields {
  const b = project.brief;
  return {
    topicStatement:
      b.topicStatement?.trim() || b.description?.trim() || `Posts from the Telegram bubble "${project.name}"`,
    coverage: cleaned(b.coverage),
    sections: cleaned(b.sections),
    filterRules: (briefFilterRules(b)).filter(Boolean),
    sourceNote: b.sourceNote?.trim() ?? '',
  };
}

/** The coverage line, `Covers: a; b`, in rank order. Empty when there is none. */
export function coverageLine(fields: Pick<BriefFields, 'coverage'>): string {
  return fields.coverage.length ? `Covers: ${fields.coverage.join('; ')}` : '';
}

/** The coverage as the filter model, the writer and the sample read it: ranked. Empty when there is none. */
export function rankedCoverageLine(fields: Pick<BriefFields, 'coverage'>): string {
  return fields.coverage.length
    ? `Coverage, most important first: ${fields.coverage.map((c, i) => `${i + 1}. ${c}`).join('; ')}`
    : '';
}

export function filterRulesText(fields: Pick<BriefFields, 'filterRules'>): string {
  return fields.filterRules.join('; ');
}
