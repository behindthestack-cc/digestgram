import type { ProjectBrief } from './types.js';

/** A brief's filter rules: the filter rules when present, otherwise the legacy exclusions. Never rewrites the brief. */
export function briefFilterRules(brief: Pick<ProjectBrief, 'filterRules' | 'exclusions'>): string[] {
  return brief.filterRules ?? brief.exclusions ?? [];
}
